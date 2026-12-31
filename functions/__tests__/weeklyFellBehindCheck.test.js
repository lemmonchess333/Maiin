/**
 * PR-L L4 — weekly fell-behind detection, pure-decision tests.
 *
 * Tests pin the lock pins:
 *   - <50% threshold per the PR-L plan
 *   - Freeform users skipped (no prescription)
 *   - Recovery-phase users skipped (recovery isn't fell-behind)
 *   - Real saved runs only (Q5 P25 — gamification math reads
 *     `realSavedRunMatch && !manualComplete`)
 *   - Idempotent on re-runs (same week → no spurious writes)
 *   - Clear path for users who recover during the same week
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

const admin = require("../lib/adminSdk");
if (!admin.apps.length) {
  admin.initializeApp({
    projectId: process.env.GCLOUD_PROJECT || "tropos-unit-test",
  });
}

const {
  _priorWeekUtcRange,
  _isVolumeEligibleRun,
  _fellBehindRatio,
  _decideFellBehindFlag,
} = require("../index");

// ── Fixture helpers ──────────────────────────────────────────────

const WEEK_KEY = "2026-05-24"; // a Sunday

function profile(overrides = {}) {
  return {
    uid: "u1",
    runMode: "race_prep",
    weeklyRunDaysTarget: 4,
    ...overrides,
  };
}

function programState(overrides = {}) {
  return {
    runDays: [],
    runPlan: { mode: "race_prep" },
    ...overrides,
  };
}

function realRun(overrides = {}) {
  return {
    date: WEEK_KEY,
    distance: 5000,
    duration: 1800,
    isInvalid: false,
    savedAnyway: false,
    ...overrides,
  };
}

// ── _priorWeekUtcRange ──────────────────────────────────────────

describe("_priorWeekUtcRange", () => {
  // Monday-anchored per RunWk2. Every expectation here is a LITERAL
  // date rather than a value recomputed from the function under test:
  // a range helper that agrees with itself proves nothing about which
  // day the week starts on.
  it("on the Monday it fires, grades the Mon..Sun week that just ended", () => {
    // Mon 2026-06-01 → prior week Mon 2026-05-25, Sun 2026-05-31
    const monday = new Date("2026-06-01T05:00:00Z").getTime();
    const range = _priorWeekUtcRange(monday);
    expect(range.weekStart).toBe("2026-05-25");
    expect(range.weekEnd).toBe("2026-05-31");
    expect(range.weekKey).toBe("2026-05-25");
  });

  it("for a Sunday, the prior week is the one that ended the Sunday before", () => {
    // Sun 2026-05-31 is the LAST day of the Mon 25th week, so the
    // prior week is Mon 2026-05-18 .. Sun 2026-05-24. Under the old
    // Sunday anchor this same instant returned the 24th–30th — the
    // off-by-one day this change removes.
    const sunday = new Date("2026-05-31T05:00:00Z").getTime();
    const range = _priorWeekUtcRange(sunday);
    expect(range.weekStart).toBe("2026-05-18");
    expect(range.weekEnd).toBe("2026-05-24");
  });

  it("for a Wednesday, prior week is the Mon..Sun before this one", () => {
    // Wed 2026-06-03 → prior week Mon 2026-05-25, Sun 2026-05-31
    const wednesday = new Date("2026-06-03T05:00:00Z").getTime();
    const range = _priorWeekUtcRange(wednesday);
    expect(range.weekStart).toBe("2026-05-25");
    expect(range.weekEnd).toBe("2026-05-31");
  });

  it("always spans exactly seven days and starts on a Monday", () => {
    // Swept across a full week of firing instants: the shape holds
    // whatever weekday the sweep runs on, which a three-date suite
    // can assert only by accident.
    for (let d = 1; d <= 7; d++) {
      const at = Date.parse(`2026-06-0${d}T05:00:00Z`);
      const range = _priorWeekUtcRange(at);
      expect(new Date(`${range.weekStart}T00:00:00Z`).getUTCDay()).toBe(1);
      expect(new Date(`${range.weekEnd}T00:00:00Z`).getUTCDay()).toBe(0);
      const spanDays =
        (Date.parse(`${range.weekEnd}T00:00:00Z`) -
          Date.parse(`${range.weekStart}T00:00:00Z`)) /
        86400000;
      expect(spanDays).toBe(6);
      expect(range.weekKey).toBe(range.weekStart);
    }
  });
});

// ── _isVolumeEligibleRun ────────────────────────────────────────

describe("_isVolumeEligibleRun", () => {
  it("returns true for a normal saved run", () => {
    expect(_isVolumeEligibleRun(realRun())).toBe(true);
  });

  it("returns false when isInvalid is true", () => {
    expect(_isVolumeEligibleRun(realRun({ isInvalid: true }))).toBe(false);
  });

  it("returns false when savedAnyway is true", () => {
    expect(_isVolumeEligibleRun(realRun({ savedAnyway: true }))).toBe(false);
  });

  it("returns false for sub-50m distance (zombie run)", () => {
    expect(_isVolumeEligibleRun(realRun({ distance: 10 }))).toBe(false);
  });

  it("returns false for sub-30s duration", () => {
    expect(_isVolumeEligibleRun(realRun({ duration: 5 }))).toBe(false);
  });

  it("returns false for missing distance / duration", () => {
    expect(_isVolumeEligibleRun({ date: WEEK_KEY })).toBe(false);
  });

  it("returns false for a null / undefined input (defensive)", () => {
    expect(_isVolumeEligibleRun(null)).toBe(false);
    expect(_isVolumeEligibleRun(undefined)).toBe(false);
  });
});

// ── _fellBehindRatio (shared single source of truth) ────────────

describe("_fellBehindRatio", () => {
  it("returns null when the user has no prescriptive target", () => {
    expect(
      _fellBehindRatio(profile({ runMode: "freeform" }), programState(), [])
    ).toBeNull();
    expect(
      _fellBehindRatio(profile({ runMode: undefined }), programState(), [])
    ).toBeNull();
    // A plan that is not a race repeats a missed week rather than falling
    // behind one: the starter goal's, and whatever a newer build adds. The
    // retired structured week (App1 Q25) is free running.
    for (const runMode of ["starter", "structured", "next_kind"]) {
      expect(
        _fellBehindRatio(profile({ runMode }), programState(), [])
      ).toBeNull();
    }
    expect(
      _fellBehindRatio(
        profile(),
        programState({ runPlan: { mode: "race_prep", phase: "recovery" } }),
        []
      )
    ).toBeNull();
    expect(
      _fellBehindRatio(
        profile({ weeklyRunDaysTarget: 0, weeklyRunsTarget: 0 }),
        programState(),
        []
      )
    ).toBeNull();
  });

  it("never says behind while something hurts or the person is ill, nor for the weeks it lasted (D2)", () => {
    const paused = (runPlan) =>
      _fellBehindRatio(
        profile(),
        programState({ runPlan: { mode: "race_prep", ...runPlan } }),
        [],
        WEEK_KEY
      );
    for (const kind of ["sore", "stopped", "ill", "cold", "ladder"]) {
      expect(
        paused({ pause: { kind, since: WEEK_KEY, askedWeek: WEEK_KEY } }),
        kind
      ).toBeNull();
    }
    const comingBack = {
      lastRun: "2026-05-10",
      daysOff: 17,
      pausedFrom: "2026-05-11",
    };
    expect(
      paused({ comingBack: { ...comingBack, back: "2026-05-27" } })
    ).toBeNull();
    // A week that began after they were back is graded as any other, and so
    // is a return the runs themselves showed.
    expect(
      paused({ comingBack: { ...comingBack, back: "2026-05-20" } }).fellBehind
    ).toBe(true);
    expect(
      paused({
        comingBack: {
          lastRun: "2026-05-10",
          daysOff: 17,
          back: "2026-05-27",
        },
      }).fellBehind
    ).toBe(true);
  });

  it("computes ratio + fellBehind against the weekly target", () => {
    const s = _fellBehindRatio(
      profile({ weeklyRunDaysTarget: 4 }),
      programState(),
      [realRun()] // 1 of 4
    );
    expect(s).toEqual({
      realRunCount: 1,
      weeklyTarget: 4,
      completedRatio: 0.25,
      fellBehind: true,
    });
  });

  it("is not behind at exactly 50% (strict <) and counts real runs only", () => {
    const onBoundary = _fellBehindRatio(
      profile({ weeklyRunDaysTarget: 4 }),
      programState(),
      [realRun(), realRun()] // 2 of 4 = 50%
    );
    expect(onBoundary.fellBehind).toBe(false);

    const realOnly = _fellBehindRatio(
      profile({ weeklyRunDaysTarget: 4 }),
      programState(),
      [realRun(), realRun({ isInvalid: true }), realRun({ savedAnyway: true })]
    );
    expect(realOnly.realRunCount).toBe(1);
    expect(realOnly.fellBehind).toBe(true);
  });
});

// ── _decideFellBehindFlag ───────────────────────────────────────

describe("_decideFellBehindFlag — skip conditions", () => {
  it("freeform users → noop (no prescription)", () => {
    expect(
      _decideFellBehindFlag(
        profile({ runMode: "freeform" }),
        programState(),
        [],
        WEEK_KEY
      )
    ).toEqual({ action: "noop" });
  });

  it("runMode missing → noop", () => {
    expect(
      _decideFellBehindFlag(
        profile({ runMode: undefined }),
        programState(),
        [],
        WEEK_KEY
      )
    ).toEqual({ action: "noop" });
  });

  it("recovery-phase users → noop (recovery isn't fell-behind territory)", () => {
    expect(
      _decideFellBehindFlag(
        profile(),
        programState({
          runPlan: { mode: "race_prep", phase: "recovery" },
        }),
        [],
        WEEK_KEY
      )
    ).toEqual({ action: "noop" });
  });

  /* F6 (the training-engine simulator): after its race, a race plan holds
     nothing to fall behind on, and race prep waits for the race's own
     ending (the no-show, the recovery exit, the return to free running).
     The Monday check said "fell behind" every week until then. */
  it("a race plan graded on a week after its race → noop", () => {
    expect(
      _decideFellBehindFlag(
        profile({
          runMode: "race_prep",
          raceGoal: { distance: "10k", targetDate: "2026-05-17" },
        }),
        programState({
          runPlan: {
            mode: "race_prep",
            raceGoal: { distance: "10k", targetDate: "2026-05-17" },
          },
        }),
        [],
        WEEK_KEY
      )
    ).toEqual({ action: "noop" });
  });

  it("the week holding the race is still graded", () => {
    const decision = _decideFellBehindFlag(
      profile({
        runMode: "race_prep",
        raceGoal: { distance: "10k", targetDate: WEEK_KEY },
      }),
      programState({
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: WEEK_KEY },
        },
      }),
      [],
      WEEK_KEY
    );
    expect(decision.action).toBe("set");
  });

  it("weeklyTarget is 0 (malformed state) → noop", () => {
    expect(
      _decideFellBehindFlag(
        profile({ weeklyRunDaysTarget: 0, weeklyRunsTarget: 0 }),
        programState(),
        [],
        WEEK_KEY
      )
    ).toEqual({ action: "noop" });
  });
});

describe("_decideFellBehindFlag — set / no-set decisions", () => {
  it("sets fell-behind flag when ratio < 0.5 (1/4 prescribed runs)", () => {
    const result = _decideFellBehindFlag(
      profile({ weeklyRunDaysTarget: 4 }),
      programState(),
      [realRun()], // 1 real run
      WEEK_KEY
    );
    expect(result.action).toBe("set");
    expect(result.payload.pendingFellBehindPrompt.weekKey).toBe(WEEK_KEY);
    expect(result.payload.pendingFellBehindPrompt.completedRatio).toBe(0.25);
    expect(result.payload.pendingFellBehindPrompt.realRunCount).toBe(1);
    expect(result.payload.pendingFellBehindPrompt.weeklyTarget).toBe(4);
  });

  it("does NOT set the flag at exactly 50% (the 'fell behind' threshold is strict <)", () => {
    const result = _decideFellBehindFlag(
      profile({ weeklyRunDaysTarget: 4 }),
      programState(),
      [realRun(), realRun()], // 2/4 = 50% exactly
      WEEK_KEY
    );
    expect(result.action).toBe("noop");
  });

  it("does NOT set the flag at 75% (3/4 — solid week)", () => {
    const result = _decideFellBehindFlag(
      profile({ weeklyRunDaysTarget: 4 }),
      programState(),
      [realRun(), realRun(), realRun()],
      WEEK_KEY
    );
    expect(result.action).toBe("noop");
  });

  it("ignores invalid / save-anyway runs in the count (Q5 P25 — real only)", () => {
    // 4 runs but only 1 real → 25% → fell behind.
    const result = _decideFellBehindFlag(
      profile({ weeklyRunDaysTarget: 4 }),
      programState(),
      [
        realRun(),
        realRun({ isInvalid: true }),
        realRun({ savedAnyway: true }),
        realRun({ distance: 0 }),
      ],
      WEEK_KEY
    );
    expect(result.action).toBe("set");
    expect(result.payload.pendingFellBehindPrompt.realRunCount).toBe(1);
  });

  it("works with the legacy weeklyRunsTarget field (back-compat)", () => {
    const result = _decideFellBehindFlag(
      profile({ weeklyRunDaysTarget: undefined, weeklyRunsTarget: 4 }),
      programState(),
      [realRun()],
      WEEK_KEY
    );
    expect(result.action).toBe("set");
    expect(result.payload.pendingFellBehindPrompt.weeklyTarget).toBe(4);
  });

  it("treats explicit weeklyRunDaysTarget=0 as authoritative (no fallback to legacy field)", () => {
    // `??` (not `||`) — an explicit zero on the new field shouldn't
    // fall through to the legacy `weeklyRunsTarget`. Mirrors
    // `getWeeklyRunTarget` in src/lib/scheduleUtils.ts so server +
    // client agree on the resolved target.
    const result = _decideFellBehindFlag(
      profile({ weeklyRunDaysTarget: 0, weeklyRunsTarget: 4 }),
      programState(),
      [],
      WEEK_KEY
    );
    expect(result.action).toBe("noop");
  });
});

/* F16b: a plan made partway through a week plans no run before that day
   (Run19), but the Monday check measured that first week against the full
   weekly target, so a Thursday start read as behind on its first Monday. */
describe("_fellBehindRatio — a first week is graded against what it planned", () => {
  const MONDAY = "2026-09-28";
  const THURSDAY = "2026-10-01";
  const SATURDAY = "2026-10-03";
  // Runs Tuesday, Thursday and Saturday.
  const weekSchedule = [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    type: [2, 4, 6].includes(day) ? "run" : "rest",
  }));
  const began = (date) => ({
    toMillis: () => Date.parse(`${date}T09:00:00Z`),
  });
  const runner = (overrides = {}) =>
    profile({
      runMode: "race_prep",
      weeklyRunDaysTarget: 3,
      weekSchedule,
      timezone: "Europe/London",
      createdAt: began(THURSDAY),
      ...overrides,
    });
  const day = (date) => ({ date, weekKey: MONDAY, status: "planned" });
  const oneRun = [realRun({ date: SATURDAY })];

  it("counts the runs the plan still holds for that week, from the day it began", () => {
    // Run19's first week: Thursday and Saturday. One run is half of it.
    const status = _fellBehindRatio(
      runner(),
      programState({ runDays: [day(THURSDAY), day(SATURDAY)] }),
      oneRun,
      MONDAY
    );
    expect(status.weeklyTarget).toBe(2);
    expect(status.fellBehind).toBe(false);
    // A plan that still dated a Tuesday before the account began counts
    // from the day it began too.
    expect(
      _fellBehindRatio(
        runner(),
        programState({
          runDays: [day("2026-09-29"), day(THURSDAY), day(SATURDAY)],
        }),
        oneRun,
        MONDAY
      ).weeklyTarget
    ).toBe(2);
  });

  it("counts the schedule's run days from that day once the plan has moved on", () => {
    const thisWeek = { date: "2026-10-06", weekKey: "2026-10-05" };
    const status = _fellBehindRatio(
      runner(),
      programState({ runDays: [thisWeek] }),
      oneRun,
      MONDAY
    );
    expect(status.weeklyTarget).toBe(2);
    expect(status.fellBehind).toBe(false);
  });

  it("doesn't grade a week begun after its last run day", () => {
    expect(
      _decideFellBehindFlag(
        runner({ createdAt: began("2026-10-04") }),
        programState(),
        [],
        MONDAY
      ).action
    ).toBe("noop");
  });

  it("grades a full week against the weekly target, as before", () => {
    const status = _fellBehindRatio(
      runner({ createdAt: began("2026-08-03") }),
      programState(),
      oneRun,
      MONDAY
    );
    expect(status.weeklyTarget).toBe(3);
    expect(status.fellBehind).toBe(true);
  });
});

/* D (owner, 1 November 2026): a race plan made from a Thursday starts with
   a lead-in, and its weeks count from the Monday after. The lead-in is not
   one of them, and once the app has moved the plan on, the Monday check
   saw no runs planned for it and graded it against the weekly target. */
describe("_fellBehindRatio — a race plan's lead-in isn't one of its weeks", () => {
  const LEAD_IN = "2026-10-26";
  const FIRST = "2026-11-02";
  const runner = profile({
    runMode: "race_prep",
    weeklyRunDaysTarget: 6,
    raceGoal: { distance: "marathon", targetDate: "2027-04-24" },
  });
  // Moved on into its first week: race week is the 25th from the Monday.
  const movedOn = programState({
    runDays: [{ date: "2026-11-03", weekKey: FIRST, status: "planned" }],
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance: "marathon", targetDate: "2027-04-24" },
      totalWeeks: 25,
      currentWeek: 0,
    },
  });

  it("doesn't grade the lead-in week, nor any week before the plan's first", () => {
    expect(_fellBehindRatio(runner, movedOn, [], LEAD_IN)).toBeNull();
    expect(_fellBehindRatio(runner, movedOn, [], "2026-10-19")).toBeNull();
    expect(_decideFellBehindFlag(runner, movedOn, [], LEAD_IN).action).toBe(
      "noop"
    );
  });

  it("grades the plan's first week", () => {
    const status = _fellBehindRatio(runner, movedOn, [], FIRST);
    expect(status.fellBehind).toBe(true);
  });
});

describe("_decideFellBehindFlag — idempotency + clear path", () => {
  it("re-firing on the same week with the same ratio → noop", () => {
    const programWithFlag = programState({
      pendingFellBehindPrompt: {
        weekKey: WEEK_KEY,
        completedRatio: 0.25,
        realRunCount: 1,
        weeklyTarget: 4,
      },
    });
    const result = _decideFellBehindFlag(
      profile({ weeklyRunDaysTarget: 4 }),
      programWithFlag,
      [realRun()],
      WEEK_KEY
    );
    expect(result.action).toBe("noop");
  });

  it("re-firing on the same week with a different ratio → set (update flag)", () => {
    // User back-filled one more run between sweeps. Ratio changes
    // 0.25 → 0.50 — still below the strict threshold? No, 0.50 is
    // the exact boundary so the flag clears. Try 0.5/4 = 0.125
    // initially, then 0.25 after a backfill.
    const programWithFlag = programState({
      pendingFellBehindPrompt: {
        weekKey: WEEK_KEY,
        completedRatio: 0.125,
        realRunCount: 0,
        weeklyTarget: 4,
      },
    });
    // Backfill brings count to 1 / target 4 = 0.25 → still
    // fell-behind, but the ratio's different → set updates.
    const result = _decideFellBehindFlag(
      profile({ weeklyRunDaysTarget: 4 }),
      programWithFlag,
      [realRun()],
      WEEK_KEY
    );
    expect(result.action).toBe("set");
    expect(result.payload.pendingFellBehindPrompt.completedRatio).toBe(0.25);
  });

  it("user recovered to ≥50% on the SAME week → clear the stale flag", () => {
    const programWithFlag = programState({
      pendingFellBehindPrompt: {
        weekKey: WEEK_KEY,
        completedRatio: 0.25,
        realRunCount: 1,
        weeklyTarget: 4,
      },
    });
    const result = _decideFellBehindFlag(
      profile({ weeklyRunDaysTarget: 4 }),
      programWithFlag,
      [realRun(), realRun()], // 2/4 = 50% → no fell-behind
      WEEK_KEY
    );
    expect(result.action).toBe("clear");
  });

  /* D3 (a deliberate change): the flag for a week two weeks gone used to be
     left for the app to clear, and it showed until someone chose. */
  const oldFlag = {
    weekKey: "2026-05-11",
    completedRatio: 0.25,
    realRunCount: 1,
    weeklyTarget: 4,
  };

  it("a flag for an older week is cleared once the week after it is done", () => {
    const result = _decideFellBehindFlag(
      profile({ weeklyRunDaysTarget: 4 }),
      programState({ pendingFellBehindPrompt: oldFlag }),
      [realRun(), realRun(), realRun()], // 3 of 4: not behind
      WEEK_KEY
    );
    expect(result.action).toBe("clear");
  });

  it("a flag for an older week is cleared when there is nothing to grade", () => {
    const state = programState({
      pendingFellBehindPrompt: oldFlag,
      runPlan: { mode: "race_prep", phase: "recovery" },
    });
    expect(
      _decideFellBehindFlag(
        profile({ weeklyRunDaysTarget: 4 }),
        state,
        [],
        WEEK_KEY
      ).action
    ).toBe("clear");
  });

  it("a flag for a later week than the one graded stands", () => {
    // A timezone changed between two checks.
    const state = programState({
      pendingFellBehindPrompt: { ...oldFlag, weekKey: "2026-12-28" },
    });
    expect(
      _decideFellBehindFlag(
        profile({ weeklyRunDaysTarget: 4 }),
        state,
        [realRun(), realRun(), realRun()],
        WEEK_KEY
      ).action
    ).toBe("noop");
  });
});

/* D1: a run taken out of a crowded week is not one the week planned. */
describe("_fellBehindRatio: a crowded week", () => {
  const MONDAY = "2026-09-28";
  const DATES = [
    "2026-09-28",
    "2026-09-29",
    "2026-10-01",
    "2026-10-02",
    "2026-10-04",
  ];
  const runner = profile({
    runMode: "race_prep",
    weeklyRunDaysTarget: 5,
    timezone: "Europe/London",
  });
  /** Five runs, all but the last two out of the week. */
  const cut = (skipReason) =>
    DATES.map((date, i) => ({
      id: `run-${i}`,
      date,
      weekKey: MONDAY,
      ...(i < 3
        ? { status: "skipped", ...(skipReason ? { skipReason } : {}) }
        : { status: "planned" }),
    }));
  const done = (...at) => at.map((i) => realRun({ date: DATES[i] }));
  const ratio = (state, runs) =>
    _fellBehindRatio(runner, programState(state), runs, MONDAY);

  it("kept in full raises no flag", () => {
    const status = ratio({ runDays: cut("crowded") }, done(3, 4));
    expect(status).toMatchObject({ weeklyTarget: 2, fellBehind: false });
  });

  it("is read from the week the rollover kept once the app has moved on", () => {
    const state = {
      runDays: [{ id: "next", date: "2026-10-06", weekKey: "2026-10-05" }],
      runWeekHistory: [{ weekKey: MONDAY, runDays: cut("crowded") }],
    };
    expect(ratio(state, done(3, 4))).toMatchObject({
      weeklyTarget: 2,
      fellBehind: false,
    });
  });

  /* D4: Sunday's long run put on Monday is this week's, still to do. */
  it("without the long run it put on Monday, on either side of the rollover", () => {
    const week = cut(null).map((rd) => ({ ...rd, status: "planned" }));
    const carried = {
      ...week[4],
      date: "2026-10-05",
      carried: { from: "2026-10-04" },
    };
    const before = { runDays: [...week.slice(0, 4), carried] };
    expect(ratio(before, done(0, 1))).toMatchObject({
      weeklyTarget: 4,
      fellBehind: false,
    });
    const after = {
      runDays: [{ ...carried, weekKey: "2026-10-05" }],
      runWeekHistory: [{ weekKey: MONDAY, runDays: week.slice(0, 4) }],
    };
    expect(ratio(after, done(0, 1))).toMatchObject({ weeklyTarget: 4 });
    // The week's only run: nothing left to be behind on.
    expect(ratio({ runDays: [carried] }, [])).toBeNull();
    expect(
      ratio(
        { ...after, runWeekHistory: [{ weekKey: MONDAY, runDays: [] }] },
        []
      )
    ).toBeNull();
  });

  it("not run at all is still behind", () => {
    expect(ratio({ runDays: cut("crowded") }, []).fellBehind).toBe(true);
  });

  /* D3 (a deliberate change): it counted as planned, and missed, before. */
  it("a run skipped on the day is not one missed", () => {
    expect(ratio({ runDays: cut(null) }, done(3, 4))).toMatchObject({
      weeklyTarget: 2,
      fellBehind: false,
    });
  });

  it("a week whose every run was skipped is not graded", () => {
    const runDays = DATES.map((date, i) => ({
      id: `run-${i}`,
      date,
      status: "skipped",
      skipReason: null,
    }));
    expect(ratio({ runDays }, [])).toBeNull();
    // Read from the week as the rollover kept it, too.
    expect(
      ratio({ runDays: [], runWeekHistory: [{ weekKey: MONDAY, runDays }] }, [])
    ).toBeNull();
  });
});
