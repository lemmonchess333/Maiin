"use strict";

/**
 * Which scheduled jobs need the owner to look, read from the record each
 * one leaves in `jobRuns` (jobRuns.js), and the email that says so.
 *
 * A job that throws writes an error line, which a log alert can catch. A
 * job that never starts, or is killed at its time limit, writes nothing,
 * and until this was added nobody read the record: the reminder before a
 * free trial is charged could have stopped with no sign of it.
 *
 * A failure or a cut-off run is said once, the next morning. A job that has
 * stopped running is said every morning until it runs.
 *
 * The email names jobs and times only. The stored error can name an
 * account, so it stays in Firestore.
 */

const HOUR = 3_600_000;

/** Every scheduled job but the watch: what stops for people without it,
 *  and the longest its schedule leaves between two starts. jobWatch.test.js
 *  holds the names and hours to the deployed schedules. */
const WATCHED_JOBS = {
  resumeAccountDeletions: {
    does: "finishes account deletions that were interrupted",
    gapHours: 1,
  },
  trialReminderSweep: {
    does: "emails people before their free trial is charged",
    gapHours: 1,
  },
  hourlyEmailSweep: {
    does: "sends the weekly review and the emails after a break",
    gapHours: 1,
  },
  hourlyStreakNudge: { does: "sends the streak reminder", gapHours: 1 },
  hourlyChallengeAnnouncements: {
    does: "announces challenges starting and ending",
    gapHours: 1,
  },
  hourlyPropsBundle: { does: "sends the props notifications", gapHours: 1 },
  hourlyMeetupSweep: {
    does: "reminds Circles of a meet-up and repeats the weekly ones",
    gapHours: 1,
  },
  purgeSoftDeletedMeals: {
    does: "deletes meals for good 30 days after someone deletes them",
    gapHours: 1,
  },
  rolloverChallenges: { does: "opens the next challenges", gapHours: 24 },
  dailyPerformanceRefresh: {
    does: "works out everyone's training score",
    gapHours: 24,
  },
  discoveryHiddenSweep: {
    does: "keeps hidden accounts out of suggestions",
    gapHours: 24,
  },
  dailyRaceReconciliationSweep: {
    does: "moves race plans on after race day",
    gapHours: 24,
  },
  dailyRaceCohortRecount: {
    does: "counts who is training for each race",
    gapHours: 24,
  },
  weeklyPerformanceRollup: {
    does: "saves everyone's week of training scores",
    gapHours: 168,
  },
  weeklyFellBehindCheck: {
    does: "checks whose week fell behind the plan",
    gapHours: 121,
  },
  weeklyLeagueTurn: {
    does: "closes the league's week and opens the next",
    gapHours: 157,
  },
};

/** How late a start may be before it counts as stopped. The night's last
 *  daily job starts at 04:30 UTC and the watch at 06:20, so a missed one is
 *  said the same morning. */
const GRACE_MS = HOUR;
/** Every scheduled job is killed at 540 seconds (runtimeCaps.js). */
const RUN_LIMIT_MS = 10 * 60_000;
/** The watch runs once a day, so what it says once is what happened since
 *  it last ran, with an hour to spare for a late start. */
const SAID_ONCE_MS = 25 * HOUR;

/** A Firestore Timestamp, a Date or nothing, as milliseconds or null. */
function toMs(value) {
  if (!value) return null;
  if (typeof value.toMillis === "function") return value.toMillis();
  return value instanceof Date ? value.getTime() : null;
}

/**
 * What needs a look now. `runs` is each job's record by name;
 * `missingSince` is when the watch first saw a job with no record, as
 * milliseconds by name, so a job released this week is not called stopped
 * before it was due.
 *
 * @returns {{problems: {name: string, kind: "failed"|"cut_off"|"stopped", atMs: number|null}[], missingSince: Record<string, number>}}
 */
function judgeJobs(runs, nowMs, missingSince = {}, jobs = WATCHED_JOBS) {
  const problems = [];
  const stillMissing = {};
  for (const [name, { gapHours }] of Object.entries(jobs)) {
    const run = runs[name] || {};
    const started = toMs(run.lastStartedAt);
    const finished = toMs(run.lastFinishedAt);
    const lateAfter = gapHours * HOUR + GRACE_MS;

    if (started === null) {
      const since = missingSince[name] ?? nowMs;
      stillMissing[name] = since;
      if (nowMs - since > lateAfter)
        problems.push({ name, kind: "stopped", atMs: null });
      continue;
    }
    if (nowMs - started > lateAfter) {
      problems.push({ name, kind: "stopped", atMs: finished ?? started });
      continue;
    }
    if (run.running && nowMs - started > RUN_LIMIT_MS) {
      if (nowMs - started <= SAID_ONCE_MS)
        problems.push({ name, kind: "cut_off", atMs: started });
      continue;
    }
    // It may be running now, but a job that is killed each time and started
    // again minutes later never reaches its end.
    if (run.running && finished !== null && nowMs - finished > lateAfter) {
      problems.push({ name, kind: "stopped", atMs: finished });
      continue;
    }
    if (
      run.lastOutcome === "failed" &&
      finished !== null &&
      nowMs - finished <= SAID_ONCE_MS
    )
      problems.push({ name, kind: "failed", atMs: finished });
  }
  return { problems, missingSince: stillMissing };
}

/** "30 December, 05:00 UTC". */
function when(ms) {
  const date = new Date(ms);
  const day = date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  return `${day}, ${date.toISOString().slice(11, 16)} UTC`;
}

function sentence({ name, kind, atMs }, jobs) {
  const job = `${name}, which ${jobs[name].does},`;
  if (kind === "failed") return `${job} failed on ${when(atMs)}.`;
  if (kind === "cut_off")
    return `${job} started on ${when(atMs)} and was cut off before it finished.`;
  return atMs === null
    ? `${job} has never run.`
    : `${job} has stopped. It last ran on ${when(atMs)}.`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** The email for a list of problems, plain text and HTML. */
function buildJobWatchEmail(problems, jobs = WATCHED_JOBS) {
  const lines = [
    ...problems.map((problem) => sentence(problem, jobs)),
    "Each job's last error is in the Firebase console, Firestore, jobRuns, under its name.",
    "If a release caused it, docs/ops/undo-a-release.md says how to put it back.",
  ];
  const count = problems.length;
  return {
    subject:
      count === 1
        ? `A Tropos server job needs a look: ${problems[0].name}`
        : `${count} Tropos server jobs need a look`,
    text: lines.join("\n\n"),
    html: `<!doctype html><html><body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c1b22;">${lines
      .map((line) => `<p>${escapeHtml(line)}</p>`)
      .join("")}</body></html>`,
  };
}

/**
 * One morning's check. Resolves to the summary jobRuns keeps, which is also
 * where the next run reads `missingSince` from. A failed email rejects, so
 * the watch is itself recorded as failed and writes an error line.
 */
async function watchJobs({ firestore, sendEmail, to, now = new Date() }) {
  const snapshot = await firestore.collection("jobRuns").get();
  const runs = {};
  snapshot.forEach((doc) => {
    runs[doc.id] = doc.data();
  });
  const own = runs.dailyJobWatch || {};
  const { problems, missingSince } = judgeJobs(
    runs,
    now.getTime(),
    (own.lastSummary && own.lastSummary.missingSince) || {}
  );
  if (problems.length > 0)
    await sendEmail({
      to,
      ...buildJobWatchEmail(problems),
      idempotencyKey: `job-watch-${now.toISOString().slice(0, 10)}`,
    });
  return {
    checked: Object.keys(WATCHED_JOBS).length,
    problems: problems.map(({ name, kind }) => `${name}: ${kind}`),
    missingSince,
  };
}

module.exports = {
  WATCHED_JOBS,
  GRACE_MS,
  RUN_LIMIT_MS,
  judgeJobs,
  buildJobWatchEmail,
  watchJobs,
};
