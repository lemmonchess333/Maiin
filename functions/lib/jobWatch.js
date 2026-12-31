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
 * A run that failed, finished with failures or was cut off is said once,
 * the next morning, even when a later run was well: an hourly job that
 * failed at five has run again by the check. A job that has stopped running
 * is said every morning until it runs.
 *
 * A quiet morning is not proof. When the email itself cannot be sent, only
 * the error line it leaves says so, which the log alert catches, and
 * nothing watches this check: its own last run is jobRuns/dailyJobWatch.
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
    does: "emails people about their Pro payments and cancellations",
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
  hourlyHeldPostSweep: {
    does: "reads the posts still waiting for the word filter",
    gapHours: 1,
  },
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
/** How far back the first check looks. Each one after looks back to the
 *  last that finished. */
const FIRST_LOOK_MS = 25 * HOUR;

/** A Firestore Timestamp, a Date or nothing, as milliseconds or null. */
function toMs(value) {
  if (!value) return null;
  if (typeof value.toMillis === "function") return value.toMillis();
  return value instanceof Date ? value.getTime() : null;
}

/**
 * What needs a look now: at most one problem a job, the most serious.
 * `runs` is each job's record by name. `sinceMs` is when the last check that
 * finished looked, so nothing is said twice and a morning whose email failed
 * is caught up on the next. `missingSince` is when the watch first saw a job
 * with no record, as milliseconds by name, so a job released this week is
 * not called stopped before it was due.
 *
 * `recovered`: the job has finished a run since. `failures`: how many a
 * finished run counted.
 *
 * @returns {{problems: {name: string, kind: "failed"|"part_failed"|"cut_off"|"stopped", atMs: number|null, recovered?: boolean, failures?: number}[], missingSince: Record<string, number>}}
 */
function judgeJobs(
  runs,
  nowMs,
  { missingSince = {}, sinceMs = nowMs - FIRST_LOOK_MS } = {}
) {
  const problems = [];
  const stillMissing = {};
  const isNew = (ms) => ms !== null && ms > sinceMs && ms <= nowMs;
  for (const [name, { gapHours }] of Object.entries(WATCHED_JOBS)) {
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
    // It may be running now, but a job that is killed each time and started
    // again minutes later never reaches its end.
    const neverEnds =
      run.running &&
      nowMs - started <= RUN_LIMIT_MS &&
      finished !== null &&
      nowMs - finished > lateAfter;
    if (nowMs - started > lateAfter || neverEnds) {
      problems.push({ name, kind: "stopped", atMs: finished ?? started });
      continue;
    }

    const say = (kind, atMs, more) =>
      problems.push({
        name,
        kind,
        atMs,
        recovered: finished !== null && finished > atMs,
        ...more,
      });
    // A run is known to be cut off once its time limit has passed.
    const cutOffAt = [run.running ? started : null, toMs(run.lastCutOffAt)]
      .filter((at) => at !== null && isNew(at + RUN_LIMIT_MS))
      .sort((a, b) => b - a)[0];
    const failedAt = toMs(run.lastFailedAt);
    const partFailedAt = toMs(run.lastPartFailedAt);
    if (cutOffAt !== undefined) say("cut_off", cutOffAt);
    else if (isNew(failedAt)) say("failed", failedAt);
    else if (isNew(partFailedAt))
      say("part_failed", partFailedAt, { failures: run.lastPartFailures });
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

function sentence({ name, kind, atMs, recovered, failures }) {
  const job = `${name}, which ${WATCHED_JOBS[name].does},`;
  if (kind === "stopped")
    return atMs === null
      ? `${job} has never run.`
      : `${job} has stopped. It last ran on ${when(atMs)}.`;
  if (kind === "part_failed")
    return `${job} finished on ${when(atMs)} with ${failures} ${
      failures === 1 ? "failure" : "failures"
    }.${recovered ? " It has finished without any since." : ""}`;
  const what =
    kind === "failed"
      ? `failed on ${when(atMs)}.`
      : `started on ${when(atMs)} and was cut off before it finished.`;
  return `${job} ${what}${recovered ? " It has finished a run since." : ""}`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** The email for a list of problems, plain text and HTML. */
function buildJobWatchEmail(problems) {
  const lines = [
    ...problems.map(sentence),
    "A failed run's error is in the Firebase console, Firestore, jobRuns, under the job's name. Failures inside a finished run are in the logs of its function.",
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
 * where the next run reads `missingSince` and `checkedAtMs` from. A failed
 * email rejects, so the watch is itself recorded as failed, keeps the last
 * summary, and writes an error line.
 */
async function watchJobs({ firestore, sendEmail, to, now = new Date() }) {
  const snapshot = await firestore.collection("jobRuns").get();
  const runs = {};
  snapshot.forEach((doc) => {
    runs[doc.id] = doc.data();
  });
  const last = (runs.dailyJobWatch && runs.dailyJobWatch.lastSummary) || {};
  const { problems, missingSince } = judgeJobs(runs, now.getTime(), {
    missingSince: last.missingSince,
    sinceMs: last.checkedAtMs,
  });
  if (problems.length > 0)
    await sendEmail({
      to,
      ...buildJobWatchEmail(problems),
      idempotencyKey: `job-watch-${now.toISOString().slice(0, 10)}`,
    });
  return {
    checked: Object.keys(WATCHED_JOBS).length,
    checkedAtMs: now.getTime(),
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
