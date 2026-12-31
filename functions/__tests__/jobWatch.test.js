/**
 * The morning check of the scheduled jobs: it says nothing while every job
 * keeps to its schedule, and says which one when one does not.
 */
import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "tropos-unit-test";

const functionsIndex = require("../index");
const { recordJobRun } = require("../lib/jobRuns");
const {
  WATCHED_JOBS,
  GRACE_MS,
  RUN_LIMIT_MS,
  judgeJobs,
  buildJobWatchEmail,
  watchJobs,
} = require("../lib/jobWatch");

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** A Monday, 00:00 UTC. */
const MONDAY = Date.UTC(2026, 10, 2);

/** Each deployed schedule but the watch's own. */
const SCHEDULES = Object.fromEntries(
  Object.entries(functionsIndex)
    .map(([name, fn]) => [name, fn?.__trigger?.schedule?.schedule])
    .filter(([name, schedule]) => schedule && name !== "dailyJobWatch")
);
const WATCH_SCHEDULE = functionsIndex.dailyJobWatch.__trigger.schedule.schedule;

/** One cron field ("*", "12-23", "0,1") as a test of a number. */
function field(spec) {
  if (spec === "*") return () => true;
  const parts = spec.split(",").map((part) => part.split("-").map(Number));
  return (n) => parts.some(([from, to = from]) => n >= from && n <= to);
}

/** Every start of a schedule from `from` up to and including `to`. */
function starts(schedule, from, to) {
  if (schedule === "every 5 minutes") schedule = "*/5 * * * *";
  const [minute, hour, , , weekday] = schedule.split(" ");
  const onMinute = minute === "*/5" ? (n) => n % 5 === 0 : field(minute);
  const onHour = field(hour);
  const onDay = field(weekday);
  const all = [];
  for (let t = from; t <= to; t += MINUTE) {
    const at = new Date(t);
    if (
      onMinute(at.getUTCMinutes()) &&
      onHour(at.getUTCHours()) &&
      onDay(at.getUTCDay())
    )
      all.push(t);
  }
  return all;
}

/** The record a job leaves after a run that started at `at` and took a
 *  minute, or was killed. */
const record = (at, { failed = false, killed = false, before } = {}) => ({
  lastStartedAt: new Date(at),
  ...(killed
    ? {
        running: true,
        ...(before ? { lastFinishedAt: new Date(before + MINUTE) } : {}),
      }
    : {
        running: false,
        lastFinishedAt: new Date(at + MINUTE),
        lastOutcome: failed ? "failed" : "ok",
        ...(failed ? { lastFailedAt: new Date(at + MINUTE) } : {}),
      }),
});

/** Every job's record at `now`, if each kept to its schedule. */
function healthy(now) {
  return Object.fromEntries(
    Object.entries(SCHEDULES).map(([name, schedule]) => {
      // Two minutes back, so nothing is still running at `now`.
      const ran = starts(schedule, now - 8 * DAY, now - 2 * MINUTE);
      return [name, record(ran[ran.length - 1])];
    })
  );
}

const mornings = starts(WATCH_SCHEDULE, MONDAY, MONDAY + 7 * DAY - MINUTE);

describe("the watch's list", () => {
  it("holds every scheduled job, and no name that is gone", () => {
    expect(Object.keys(SCHEDULES).length).toBeGreaterThan(10);
    expect(Object.keys(WATCHED_JOBS).sort()).toEqual(
      Object.keys(SCHEDULES).sort()
    );
  });

  it("gives each job the longest wait its schedule leaves", () => {
    for (const [name, schedule] of Object.entries(SCHEDULES)) {
      const all = starts(schedule, MONDAY, MONDAY + 15 * DAY);
      const longest = Math.max(...all.slice(1).map((at, i) => at - all[i]));
      expect(WATCHED_JOBS[name].gapHours, name).toBe(
        Math.max(1, longest / HOUR)
      );
    }
  });

  it("watches jobs that leave a record", () => {
    const source = ["../index.js", "../trialReminders.js", "../updateEmails.js"]
      .map((path) =>
        readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8")
      )
      .join("\n");
    for (const name of Object.keys(WATCHED_JOBS))
      expect(source, name).toMatch(new RegExp(`recordJobRun\\([^"]*"${name}"`));
  });
});

describe("judgeJobs", () => {
  it("says nothing on any morning of the week when every job ran", () => {
    expect(mornings).toHaveLength(7);
    for (const now of mornings)
      expect(judgeJobs(healthy(now), now), new Date(now).toISOString()).toEqual(
        { problems: [], missingSince: {} }
      );
  });

  it("says a job that has stopped, within a day of the start it missed", () => {
    for (const [name, schedule] of Object.entries(SCHEDULES)) {
      // The start that ends the schedule's longest wait, so a job that runs
      // through one day a week is missed on that day.
      const all = starts(schedule, MONDAY, MONDAY + 15 * DAY);
      const at = all.findIndex(
        (start, i) =>
          i > 0 &&
          start - all[i - 1] ===
            Math.max(...all.slice(1).map((next, k) => next - all[k]))
      );
      const missed = all[at];
      const last = all[at - 1];
      const said = starts(WATCH_SCHEDULE, missed, missed + 3 * DAY).find(
        (now) =>
          judgeJobs({ ...healthy(now), [name]: record(last) }, now).problems
            .length > 0
      );
      expect(said, name).toBeDefined();
      expect(said - missed, name).toBeLessThanOrEqual(DAY + GRACE_MS);
      expect(
        judgeJobs({ ...healthy(said), [name]: record(last) }, said).problems
      ).toEqual([{ name, kind: "stopped", atMs: last + MINUTE }]);
    }
  });

  it("says a failure once, the next morning", () => {
    // Sunday 23:15, then Monday's and Tuesday's checks.
    const failedAt = MONDAY - 45 * MINUTE;
    const runs = (now) => ({
      ...healthy(now),
      weeklyPerformanceRollup: record(failedAt, { failed: true }),
    });
    expect(judgeJobs(runs(mornings[0]), mornings[0]).problems).toEqual([
      {
        name: "weeklyPerformanceRollup",
        kind: "failed",
        atMs: failedAt + MINUTE,
        recovered: false,
      },
    ]);
    expect(judgeJobs(runs(mornings[1]), mornings[1]).problems).toEqual([]);
  });

  it("says a failure the job has got over since, and that it has", () => {
    // An hourly job that failed at one has run five times by the check.
    const now = mornings[2];
    const runs = healthy(now);
    runs.trialReminderSweep.lastFailedAt = new Date(now - 5 * HOUR);
    expect(judgeJobs(runs, now).problems).toEqual([
      {
        name: "trialReminderSweep",
        kind: "failed",
        atMs: now - 5 * HOUR,
        recovered: true,
      },
    ]);
    expect(judgeJobs(runs, now, { sinceMs: now - HOUR }).problems).toEqual([]);
  });

  it("says a run that finished but could not do all of its work", () => {
    const now = mornings[2];
    const runs = healthy(now);
    Object.assign(runs.trialReminderSweep, {
      lastPartFailedAt: new Date(now - 5 * HOUR),
      lastPartFailures: 3,
    });
    expect(judgeJobs(runs, now).problems).toEqual([
      {
        name: "trialReminderSweep",
        kind: "part_failed",
        atMs: now - 5 * HOUR,
        recovered: true,
        failures: 3,
      },
    ]);
  });

  it("says a run that was killed, though the next one was well", () => {
    const now = mornings[2];
    const runs = healthy(now);
    runs.hourlyEmailSweep.lastCutOffAt = new Date(now - 5 * HOUR);
    expect(judgeJobs(runs, now).problems).toEqual([
      {
        name: "hourlyEmailSweep",
        kind: "cut_off",
        atMs: now - 5 * HOUR,
        recovered: true,
      },
    ]);
  });

  it("says a run that was killed before it finished", () => {
    const now = mornings[3];
    const at = now - 4 * HOUR - 10 * MINUTE;
    const runs = {
      ...healthy(now),
      dailyPerformanceRefresh: record(at, { killed: true, before: at - DAY }),
    };
    expect(judgeJobs(runs, now).problems).toEqual([
      {
        name: "dailyPerformanceRefresh",
        kind: "cut_off",
        atMs: at,
        recovered: false,
      },
    ]);
  });

  it("says a killed weekly run once, not each morning until the next", () => {
    const at = MONDAY - 45 * MINUTE;
    const kinds = mornings.map((now) =>
      judgeJobs(
        {
          ...healthy(now),
          weeklyPerformanceRollup: record(at, {
            killed: true,
            before: at - 7 * DAY,
          }),
        },
        now
      ).problems.map((problem) => problem.kind)
    );
    expect(kinds).toEqual([["cut_off"], [], [], [], [], [], []]);
  });

  it("leaves alone a run that is still going", () => {
    const now = mornings[3];
    const runs = {
      ...healthy(now),
      resumeAccountDeletions: record(now, {
        killed: true,
        before: now - 5 * MINUTE,
      }),
    };
    expect(judgeJobs(runs, now).problems).toEqual([]);
  });

  it("says a job that starts every five minutes and never gets to its end", () => {
    const now = mornings[3];
    const finished = now - 6 * HOUR;
    const runs = {
      ...healthy(now),
      resumeAccountDeletions: record(now - MINUTE, {
        killed: true,
        before: finished,
      }),
    };
    // The start before it was killed too, which says less than "stopped".
    runs.resumeAccountDeletions.lastCutOffAt = new Date(now - 11 * MINUTE);
    expect(judgeJobs(runs, now).problems).toEqual([
      {
        name: "resumeAccountDeletions",
        kind: "stopped",
        atMs: finished + MINUTE,
      },
    ]);
  });

  it("waits for a new job's first start before it calls it stopped", () => {
    let missingSince = {};
    const days = [];
    for (const now of starts(WATCH_SCHEDULE, MONDAY, MONDAY + 10 * DAY)) {
      const { weeklyLeagueTurn: _none, ...runs } = healthy(now);
      const answer = judgeJobs(runs, now, { missingSince });
      missingSince = answer.missingSince;
      if (answer.problems.length > 0) days.push(answer.problems);
    }
    // Seven mornings of waiting, then each morning after.
    expect(days).toHaveLength(3);
    expect(days[0]).toEqual([
      { name: "weeklyLeagueTurn", kind: "stopped", atMs: null },
    ]);
  });

  it("reads Firestore's own timestamps", () => {
    const now = mornings[1];
    const stamped = Object.fromEntries(
      Object.entries(healthy(now)).map(([name, run]) => [
        name,
        {
          ...run,
          lastStartedAt: { toMillis: () => run.lastStartedAt.getTime() },
          lastFinishedAt: { toMillis: () => run.lastFinishedAt.getTime() },
        },
      ])
    );
    expect(judgeJobs(stamped, now)).toEqual({ problems: [], missingSince: {} });
  });
});

describe("the email", () => {
  it("names the job, what it does and when, in plain words", () => {
    const email = buildJobWatchEmail([
      {
        name: "trialReminderSweep",
        kind: "failed",
        atMs: Date.UTC(2026, 8, 4, 5, 0),
      },
    ]);
    expect(email.subject).toBe(
      "A Tropos server job needs a look: trialReminderSweep"
    );
    expect(email.text).toContain(
      "trialReminderSweep, which emails people about their Pro payments and cancellations, failed on 4 September, 05:00 UTC."
    );
    expect(email.html).toContain("trialReminderSweep, which emails people");
  });

  it("counts them when there are more", () => {
    const { subject, text } = buildJobWatchEmail([
      { name: "rolloverChallenges", kind: "stopped", atMs: null },
      { name: "hourlyEmailSweep", kind: "cut_off", atMs: MONDAY },
    ]);
    expect(subject).toBe("2 Tropos server jobs need a look");
    expect(text).toContain("which opens the next challenges, has never run.");
    expect(text).toContain("was cut off before it finished.");
    expect(text).not.toContain("since");
  });

  it("counts what a finished run could not do", () => {
    const line = (problem) =>
      buildJobWatchEmail([
        { name: "trialReminderSweep", atMs: MONDAY, ...problem },
      ]).text.split("\n")[0];
    expect(line({ kind: "part_failed", failures: 1 })).toMatch(
      /, finished on 2 November, 00:00 UTC with 1 failure\.$/
    );
    expect(line({ kind: "part_failed", failures: 3, recovered: true })).toMatch(
      /with 3 failures\. It has finished without any since\.$/
    );
    expect(line({ kind: "failed", recovered: true })).toMatch(
      /failed on 2 November, 00:00 UTC\. It has finished a run since\.$/
    );
  });
});

describe("watchJobs", () => {
  const firestoreWith = (runs) => ({
    collection: (name) => {
      expect(name).toBe("jobRuns");
      return {
        get: async () => ({
          forEach: (each) =>
            Object.entries(runs).forEach(([id, data]) =>
              each({ id, data: () => data })
            ),
        }),
      };
    },
  });

  it("sends nothing when every job is well", async () => {
    const sendEmail = vi.fn();
    const now = new Date(mornings[4]);
    const summary = await watchJobs({
      firestore: firestoreWith(healthy(mornings[4])),
      sendEmail,
      to: "owner@example.com",
      now,
    });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(summary).toEqual({
      checked: Object.keys(WATCHED_JOBS).length,
      checkedAtMs: mornings[4],
      problems: [],
      missingSince: {},
    });
  });

  it("sends one email for the morning, without the stored error", async () => {
    const sendEmail = vi.fn(async () => {});
    const now = mornings[4];
    const summary = await watchJobs({
      firestore: firestoreWith({
        ...healthy(now),
        hourlyEmailSweep: {
          ...record(now - 20 * MINUTE, { failed: true }),
          lastError: "users/abc123 is missing",
        },
      }),
      sendEmail,
      to: "owner@example.com",
      now: new Date(now),
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const sent = sendEmail.mock.calls[0][0];
    expect(sent.to).toBe("owner@example.com");
    expect(sent.idempotencyKey).toBe("job-watch-2026-11-06");
    expect(JSON.stringify(sent)).not.toContain("abc123");
    expect(summary.problems).toEqual(["hourlyEmailSweep: failed"]);
  });

  it("carries on waiting from the last morning's record", async () => {
    const sendEmail = vi.fn(async () => {});
    const now = mornings[4];
    const { weeklyLeagueTurn: _none, ...runs } = healthy(now);
    const since = now - 9 * DAY;
    const summary = await watchJobs({
      firestore: firestoreWith({
        ...runs,
        dailyJobWatch: {
          lastSummary: { missingSince: { weeklyLeagueTurn: since } },
        },
      }),
      sendEmail,
      to: "owner@example.com",
      now: new Date(now),
    });
    expect(summary.missingSince).toEqual({ weeklyLeagueTurn: since });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("fails when the email fails, so the log alert hears of it", async () => {
    await expect(
      watchJobs({
        firestore: firestoreWith({}),
        sendEmail: async () => {
          throw new Error("Resend send failed (500)");
        },
        to: "owner@example.com",
        now: new Date(mornings[0]),
      })
    ).resolves.toMatchObject({ problems: [] });
    await expect(
      watchJobs({
        firestore: firestoreWith({
          ...healthy(mornings[0]),
          hourlyStreakNudge: record(mornings[0] - 20 * MINUTE, {
            failed: true,
          }),
        }),
        sendEmail: async () => {
          throw new Error("Resend send failed (500)");
        },
        to: "owner@example.com",
        now: new Date(mornings[0]),
      })
    ).rejects.toThrow("Resend send failed (500)");
  });
});

/* Histories the real recorder writes and the real check reads. Whatever a
   job's runs did and whichever mornings the email failed, a bad run is in
   the next email that goes out, or the one after when it was seconds old,
   and no run is said twice. */
describe("a bad run, over a week of mornings", () => {
  /** mulberry32: the same histories every time. */
  const random = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };

  const memory = () => {
    const docs = {};
    return {
      collection: () => ({
        get: async () => ({
          forEach: (each) =>
            Object.entries(docs).forEach(([id, data]) =>
              each({ id, data: () => ({ ...data }) })
            ),
        }),
        doc: (id) => ({
          get: async () => ({ data: () => docs[id] && { ...docs[id] } }),
          set: async (fields) => {
            docs[id] = { ...docs[id], ...fields };
          },
        }),
      }),
    };
  };

  const settled = () => new Promise((done) => setImmediate(done));

  /** Run `name` at `at`, in one of the ways a run can go. */
  async function runOnce(firestore, name, at, how) {
    const times = [at, at + MINUTE].map((ms) => new Date(ms));
    const run = recordJobRun(
      firestore,
      name,
      () =>
        how === "cut_off"
          ? new Promise(() => {})
          : how === "failed"
            ? Promise.reject(new Error("unavailable"))
            : Promise.resolve({
                sent: 5,
                failed: how === "part_failed" ? 2 : 0,
              }),
      { now: () => times.shift() }
    );
    if (how === "cut_off") return settled();
    await run.catch(() => {});
  }

  it.each([
    ["hourlyEmailSweep", 12],
    ["dailyPerformanceRefresh", 30],
    ["weeklyPerformanceRollup", 30],
    ["resumeAccountDeletions", 2],
  ])("is said once: %s", async (name, histories) => {
    for (let seed = 1; seed <= histories; seed++) {
      const chance = random(seed * 7919);
      const firestore = memory();
      const from = MONDAY - 3 * DAY;
      const all = [
        ...starts(SCHEDULES[name], from, from + 10 * DAY).map((at) => ({ at })),
        ...starts(WATCH_SCHEDULE, from, from + 10 * DAY).map((at) => ({
          at: at + 30_000,
          watch: true,
        })),
      ].sort((a, b) => a.at - b.at);

      const bad = [];
      const checks = [];
      for (const { at, watch } of all) {
        if (!watch) {
          const how =
            chance() < 0.75
              ? "ok"
              : ["failed", "part_failed", "cut_off"][Math.floor(chance() * 3)];
          await runOnce(firestore, name, at, how);
          if (how === "cut_off")
            bad.push({ kind: how, atMs: at, knownMs: at + RUN_LIMIT_MS });
          else if (how !== "ok")
            bad.push({ kind: how, atMs: at + MINUTE, knownMs: at + MINUTE });
          continue;
        }
        const emailFails = chance() < 0.2;
        const summary = await recordJobRun(
          firestore,
          "dailyJobWatch",
          () =>
            watchJobs({
              firestore,
              now: new Date(at),
              to: "owner@example.com",
              sendEmail: async () => {
                if (emailFails) throw new Error("Resend send failed (500)");
              },
            }),
          { now: () => new Date(at) }
        ).catch(() => null);
        if (!summary) continue;
        checks.push({
          at,
          problems: summary.problems.filter((line) => line.startsWith(name)),
        });
      }

      const label = (at) =>
        `${name}, seed ${seed}, ${new Date(at).toISOString()}`;
      for (const event of bad) {
        const after = checks.filter((check) => check.at > event.atMs);
        if (after.length < 2) continue;
        expect(
          after.slice(0, 2).some((check) => check.problems.length > 0),
          label(event.atMs)
        ).toBe(true);
      }
      checks.forEach((check, i) => {
        const since = i === 0 ? check.at - 25 * HOUR : checks[i - 1].at;
        const news = bad.some(
          (event) => event.knownMs > since && event.knownMs <= check.at
        );
        const stopped = check.problems.some((line) => line.endsWith("stopped"));
        expect(check.problems.length > 0 && !stopped, label(check.at)).toBe(
          news && !stopped
        );
      });
    }
  });
});
