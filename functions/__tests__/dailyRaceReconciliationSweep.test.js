/**
 * PR-L L1 + L3 — daily race-reconciliation sweep, pure-decision tests.
 *
 * The Cloud Function combines two server-authoritative writes that
 * previously lived as client `useEffect`s in `useProgram.ts`:
 *
 *   L1: race_no_show transition when the race date + 3-day grace
 *       has elapsed and no real race-templated saved run claimed
 *       the slot.
 *   L3: recovery-phase clear when today >= recoveryEndDate + 7-day
 *       grace.
 *
 * The Firestore-backed wrapper (`_runDailyRaceReconciliationForUser`)
 * is emulator-tested separately — these tests pin the pure decision
 * function (`_decideReconciliationActions`) + the helpers it composes
 * (`_hasStrictRaceMatch`, `_needsRaceNoShowEvaluation`).
 *
 * Tests cover the lock pins:
 *   - Q1 P4: race-day strict (templateId === "race" + ≥95% distance)
 *   - Q3 P23: bounded saved-run query — only the race-date bucket
 *   - PR-D grace: race date must be > 3 days past
 *   - PR-E grace: recovery must be > 7 days past recoveryEndDate
 *   - Idempotency: a second call with the post-write state writes nothing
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
  _hasStrictRaceMatch,
  _decideReconciliationActions,
  _needsRaceNoShowEvaluation,
  _recoveryEndDateForRace,
  _utcDateString,
} = require("../index");

// ── Fixture helpers ──────────────────────────────────────────────

/** Anchor "today" at a deterministic point so date math is stable
 *  across CI environments. Picked far enough from a real test
 *  fixture so all the race-date scenarios fall comfortably in past
 *  or future as needed. */
const FIXED_NOW_MS = new Date("2026-06-01T12:00:00Z").getTime();
const DAY_MS = 24 * 60 * 60 * 1000;

function nDaysAgo(n) {
  const d = new Date(FIXED_NOW_MS - n * DAY_MS);
  return _utcDateString(d);
}

function profile(overrides = {}) {
  return {
    uid: "u1",
    runMode: "race_prep",
    raceGoal: { distance: "10k", targetDate: nDaysAgo(5) },
    ...overrides,
  };
}

function runDay(overrides = {}) {
  return {
    id: "runday_race_default",
    dayIndex: 6,
    templateId: "race",
    type: "race",
    status: "planned",
    date: nDaysAgo(5),
    ...overrides,
  };
}

function programState(overrides = {}) {
  return {
    runDays: [runDay()],
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance: "10k", targetDate: nDaysAgo(5) },
    },
    ...overrides,
  };
}

// ── _hasStrictRaceMatch ─────────────────────────────────────────

describe("_hasStrictRaceMatch", () => {
  it("returns false for an empty saved-runs list", () => {
    expect(_hasStrictRaceMatch([], 10000)).toBe(false);
  });

  it("returns TRUE for a full-distance run whatever template it carries", () => {
    /* Changed 2026-08-12, and the change is the point of the sweep: the
       tag used to be required, but `actualTemplateId` is only written
       when the run was launched from the scheduled slot. A user who
       tapped Start Run on the start line therefore had their race read
       as a no-show, and lost the race goal 14 days later. Distance on
       the race date is the evidence that survives. */
    expect(
      _hasStrictRaceMatch(
        [{ actualTemplateId: "tempo_20", distance: 10000 }],
        10000
      )
    ).toBe(true);
    expect(
      _hasStrictRaceMatch([{ actualTemplateId: null, distance: 10000 }], 10000)
    ).toBe(true);
  });

  it("returns false for an untemplated run that is short of the bar", () => {
    // Keeps the test above from meaning "untemplated ⇒ raced".
    expect(
      _hasStrictRaceMatch([{ actualTemplateId: null, distance: 9000 }], 10000)
    ).toBe(false);
  });

  it("returns false when a race-templated run is sub-95% of planned", () => {
    // 9 km on a 10K (90%) — DNF, sits as a Q5 extra rather than
    // claiming the slot.
    expect(
      _hasStrictRaceMatch(
        [{ actualTemplateId: "10k_race", distance: 9000 }],
        10000
      )
    ).toBe(false);
  });

  it("returns true at exactly 95% of planned (≥ boundary)", () => {
    expect(
      _hasStrictRaceMatch(
        [{ actualTemplateId: "10k_race", distance: 9500 }],
        10000
      )
    ).toBe(true);
  });

  it("returns true above 95%", () => {
    expect(
      _hasStrictRaceMatch(
        [{ actualTemplateId: "10k_race", distance: 10200 }],
        10000
      )
    ).toBe(true);
  });

  it("returns true when planned distance is missing (Q1 P29 fallback)", () => {
    // Without a plannedDistance we can't gate on the ratio; the
    // race-templated run is accepted as a match to preserve the
    // client's lenient behavior in this edge.
    expect(
      _hasStrictRaceMatch([{ actualTemplateId: "10k_race", distance: 5000 }], 0)
    ).toBe(true);
  });

  it("returns false when the race-templated run lacks a distance field", () => {
    expect(_hasStrictRaceMatch([{ actualTemplateId: "10k_race" }], 10000)).toBe(
      false
    );
  });

  it("returns false for an isInvalid race-templated run (junk save)", () => {
    // "Save anyway" on a borked GPS trace must not satisfy the
    // strict-race gate. The user explicitly flagged the save as
    // invalid — race_no_show should still trigger after the grace.
    expect(
      _hasStrictRaceMatch(
        [
          {
            actualTemplateId: "10k_race",
            distance: 10500,
            isInvalid: true,
            savedAnyway: true,
          },
        ],
        10000
      )
    ).toBe(false);
  });
});

// ── _needsRaceNoShowEvaluation ──────────────────────────────────

describe("_needsRaceNoShowEvaluation", () => {
  it("returns false when runMode is not race_prep", () => {
    expect(
      _needsRaceNoShowEvaluation(
        profile({ runMode: "structured" }),
        programState(),
        FIXED_NOW_MS
      )
    ).toBe(false);
  });

  it("returns false when there is no race goal", () => {
    expect(
      _needsRaceNoShowEvaluation(
        profile(),
        programState({ runPlan: { mode: "race_prep" } }),
        FIXED_NOW_MS
      )
    ).toBe(false);
  });

  it("returns false when the race-day runDay is missing entirely", () => {
    expect(
      _needsRaceNoShowEvaluation(
        profile(),
        programState({ runDays: [] }),
        FIXED_NOW_MS
      )
    ).toBe(false);
  });

  it("returns false when the race-day runDay status isn't 'planned' (already terminal)", () => {
    expect(
      _needsRaceNoShowEvaluation(
        profile(),
        programState({ runDays: [runDay({ status: "race_no_show" })] }),
        FIXED_NOW_MS
      )
    ).toBe(false);
  });

  it("returns false when the race date is within the 3-day grace", () => {
    // 3 days exactly — daysPast === 3, NOT > 3 → no evaluation.
    const raceDate = nDaysAgo(3);
    expect(
      _needsRaceNoShowEvaluation(
        profile({ raceGoal: { distance: "10k", targetDate: raceDate } }),
        programState({
          runDays: [runDay({ date: raceDate })],
          runPlan: {
            mode: "race_prep",
            raceGoal: { distance: "10k", targetDate: raceDate },
          },
        }),
        FIXED_NOW_MS
      )
    ).toBe(false);
  });

  it("returns true when the race date is more than 3 days past + slot is still planned", () => {
    expect(
      _needsRaceNoShowEvaluation(profile(), programState(), FIXED_NOW_MS)
    ).toBe(true);
  });
});

// ── _decideReconciliationActions ────────────────────────────────

describe("_decideReconciliationActions — L1 race-no-show", () => {
  it("returns no-op payload when race is within grace", () => {
    const raceDate = nDaysAgo(1);
    const result = _decideReconciliationActions(
      profile({ raceGoal: { distance: "10k", targetDate: raceDate } }),
      programState({
        runDays: [runDay({ date: raceDate })],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: raceDate },
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.payload).toBeNull();
    expect(result.noShowWritten).toBe(false);
  });

  it("writes race_no_show when grace has passed + no matching saved run", () => {
    const result = _decideReconciliationActions(
      profile(),
      programState(),
      [],
      FIXED_NOW_MS
    );
    expect(result.payload).not.toBeNull();
    expect(result.noShowWritten).toBe(true);
    expect(result.payload.runDays).toHaveLength(1);
    expect(result.payload.runDays[0].status).toBe("race_no_show");
  });

  it("does NOT write race_no_show when a real strict race match exists", () => {
    const result = _decideReconciliationActions(
      profile(),
      programState(),
      [{ actualTemplateId: "10k_race", distance: 10500 }],
      FIXED_NOW_MS
    );
    expect(result.payload).toBeNull();
    expect(result.noShowWritten).toBe(false);
  });

  it("does NOT write race_no_show when a sub-95% race run exists (Q1 P4 strict)", () => {
    // 9km on a 10K — DNF, doesn't claim the slot. Slot still flips
    // to race_no_show; the run remains as a Q5 extra.
    const result = _decideReconciliationActions(
      profile(),
      programState(),
      [{ actualTemplateId: "10k_race", distance: 9000 }],
      FIXED_NOW_MS
    );
    expect(result.payload).not.toBeNull();
    expect(result.noShowWritten).toBe(true);
  });

  it("writes race_no_show for a treadmill run started from the race slot", () => {
    /* A treadmill run on race day is not the race (rankings spec, 22
       November 2026). Nothing in the app stores the race day as done (a
       race takes no mark by hand, and the claim map leaves it to a
       treadmill run), so the day is still planned here, and a treadmill
       run of the full distance, tagged from the slot, leaves it as a
       missed race. */
    for (const treadmill of [
      { place: "treadmill", activityType: "race" },
      { activityType: "treadmill" },
    ]) {
      const result = _decideReconciliationActions(
        profile(),
        programState(),
        [{ actualTemplateId: "10k_race", distance: 10500, ...treadmill }],
        FIXED_NOW_MS
      );
      expect(result.noShowWritten, JSON.stringify(treadmill)).toBe(true);
      expect(result.payload.runDays[0].status).toBe("race_no_show");
    }
    // Typed in by someone who raced without their phone, it is the race.
    const manual = _decideReconciliationActions(
      profile(),
      programState(),
      [
        {
          actualTemplateId: "10k_race",
          distance: 10500,
          activityType: "manual",
        },
      ],
      FIXED_NOW_MS
    );
    expect(manual.noShowWritten).toBe(false);
  });

  it("preserves non-race-day runDays unchanged when writing", () => {
    const otherRunDay = runDay({
      id: "runday_thu_easy",
      date: nDaysAgo(7),
      templateId: "easy_30",
      type: "easy",
      status: "completed_exact",
    });
    const result = _decideReconciliationActions(
      profile(),
      programState({ runDays: [otherRunDay, runDay()] }),
      [],
      FIXED_NOW_MS
    );
    expect(result.payload.runDays).toHaveLength(2);
    // Other runDay unchanged.
    expect(result.payload.runDays[0]).toEqual(otherRunDay);
    // Race-day runDay flipped.
    expect(result.payload.runDays[1].status).toBe("race_no_show");
  });
});

describe("_decideReconciliationActions — L3 recovery-exit", () => {
  it("returns no-op when phase is not 'recovery'", () => {
    const result = _decideReconciliationActions(
      profile(),
      programState({
        // Isolate the L3 branch: empty runDays so the L1 no-show pass is
        // short-circuited (a planned type:"race" day with a 20-days-past race
        // date would otherwise correctly no-show — #1128 made the lookup find
        // it by type, not just exact date). Mirrors the grace test below.
        runDays: [],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: nDaysAgo(20) },
          // No phase.
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.payload).toBeNull();
    expect(result.recoveryCleared).toBe(false);
  });

  it("returns no-op when today < recoveryEndDate + 7 days (still in grace)", () => {
    // Recovery ended 3 days ago — still inside the 7-day grace.
    const recoveryEndDate = nDaysAgo(3);
    const result = _decideReconciliationActions(
      profile({ raceGoal: { distance: "10k", targetDate: nDaysAgo(20) } }),
      programState({
        runDays: [], // no runDays so race-day pass is short-circuited
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: nDaysAgo(20) },
          phase: "recovery",
          recoveryEndDate,
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.payload).toBeNull();
    expect(result.recoveryCleared).toBe(false);
  });

  it("clears phase + recoveryEndDate when today >= recoveryEndDate + 7 days", () => {
    const recoveryEndDate = nDaysAgo(8);
    const result = _decideReconciliationActions(
      profile({ raceGoal: { distance: "10k", targetDate: nDaysAgo(35) } }),
      programState({
        runDays: [],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: nDaysAgo(35) },
          phase: "recovery",
          recoveryEndDate,
          totalWeeks: 8,
          currentWeek: 7,
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.payload).not.toBeNull();
    expect(result.recoveryCleared).toBe(true);
    // Explicit null — set(merge: true) doesn't remove fields omitted
    // from a nested map, so we overwrite with null to actually clear.
    expect(result.payload.runPlan.phase).toBeNull();
    expect(result.payload.runPlan.recoveryEndDate).toBeNull();
    // Other runPlan fields preserved.
    expect(result.payload.runPlan.totalWeeks).toBe(8);
    expect(result.payload.runPlan.currentWeek).toBe(7);
    expect(result.payload.runPlan.raceGoal).toBeTruthy();
  });

  it("clears at exactly recoveryEndDate + 7 days (≥ boundary)", () => {
    // Exact-7-day boundary.
    const recoveryEndDate = _utcDateString(new Date(FIXED_NOW_MS - 7 * DAY_MS));
    const result = _decideReconciliationActions(
      profile({ raceGoal: { distance: "10k", targetDate: nDaysAgo(30) } }),
      programState({
        runDays: [],
        runPlan: {
          mode: "race_prep",
          phase: "recovery",
          recoveryEndDate,
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.payload).not.toBeNull();
    expect(result.recoveryCleared).toBe(true);
  });

  // ── Run9 3b — recovery-exit materialization ──────────────────────
  it("materializes to freeform (clears raceGoal + co-writes runMode) when the current goal IS the completed race", () => {
    const raceGoal = { distance: "10k", targetDate: nDaysAgo(25) };
    // Anchored recoveryEndDate = raceDate + 2 weeks (10k) → identifies this as
    // the race recovery was entered for. +7d grace already elapsed by now.
    const recoveryEndDate = _recoveryEndDateForRace(raceGoal);
    const result = _decideReconciliationActions(
      profile({ raceGoal }),
      programState({
        runDays: [],
        runPlan: {
          mode: "race_prep",
          raceGoal,
          phase: "recovery",
          recoveryEndDate,
          totalWeeks: 8,
          currentWeek: 8,
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.recoveryCleared).toBe(true);
    expect(result.payload.runPlan.phase).toBeNull();
    expect(result.payload.runPlan.recoveryEndDate).toBeNull();
    // raceGoal cleared on the plan (server deciders read runPlan.raceGoal)…
    expect(result.payload.runPlan.raceGoal).toBeNull();
    // …and the profile is materialized (invariant: clear co-writes runMode).
    expect(result.profilePayload).toEqual({
      runMode: "freeform",
      raceGoal: null,
    });
    // Unrelated runPlan fields preserved.
    expect(result.payload.runPlan.totalWeeks).toBe(8);
  });

  it("keeps race_prep + preserves raceGoal when a NEWER future race was set during recovery", () => {
    // recoveryEndDate is anchored to an OLD race; the current goal is a newer
    // future race (anchor mismatch) → not the completed race → keep race_prep.
    const oldRace = { distance: "10k", targetDate: nDaysAgo(25) };
    const recoveryEndDate = _recoveryEndDateForRace(oldRace);
    const newRace = { distance: "half", targetDate: nDaysAgo(-40) }; // 40d future
    const result = _decideReconciliationActions(
      profile({ raceGoal: newRace }),
      programState({
        runDays: [],
        runPlan: {
          mode: "race_prep",
          raceGoal: newRace,
          phase: "recovery",
          recoveryEndDate,
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.recoveryCleared).toBe(true);
    expect(result.payload.runPlan.phase).toBeNull();
    // The newer race survives — never deleted by recovery exit.
    expect(result.payload.runPlan.raceGoal).toEqual(newRace);
    // Profile already race_prep → no materialization write needed.
    expect(result.profilePayload).toBeNull();
  });

  it("preserves a newer race even when runPlan.raceGoal is STALE (the completed race) — C-RUN regression", () => {
    // The real bug: the client's in-recovery branch keeps the COMPLETED race on
    // the runPlan while the user's new race lives on the profile. Pre-fix the
    // sweep read currentRaceGoal from runPlan (the completed race), matched the
    // anchor, saw "same race", and DELETED the successor to freeform.
    const completedRace = { distance: "10k", targetDate: nDaysAgo(25) };
    const recoveryEndDate = _recoveryEndDateForRace(completedRace); // anchors to it
    const newRace = { distance: "half", targetDate: nDaysAgo(-40) }; // 40d future
    const result = _decideReconciliationActions(
      profile({ raceGoal: newRace }), // user's CURRENT race = the new Half
      programState({
        runDays: [],
        runPlan: {
          mode: "race_prep",
          raceGoal: completedRace, // STALE — completed race still on the runPlan
          phase: "recovery",
          recoveryEndDate,
          totalWeeks: 8,
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.recoveryCleared).toBe(true);
    expect(result.payload.runPlan.phase).toBeNull();
    // The successor is NOT deleted: no freeform profile clear is written…
    expect(result.profilePayload).toBeNull();
    // …and the stale runPlan is materialized to the successor so the server
    // deciders stop acting on the already-completed race.
    expect(result.payload.runPlan.raceGoal).toEqual(newRace);
  });

  it("recovery-exit materialization is idempotent (post-write state is a no-op)", () => {
    const raceGoal = { distance: "marathon", targetDate: nDaysAgo(40) };
    const recoveryEndDate = _recoveryEndDateForRace(raceGoal);
    const first = _decideReconciliationActions(
      profile({ raceGoal }),
      programState({
        runDays: [],
        runPlan: {
          mode: "race_prep",
          raceGoal,
          phase: "recovery",
          recoveryEndDate,
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(first.recoveryCleared).toBe(true);
    // Feed the materialized state back: phase null + runMode freeform.
    const second = _decideReconciliationActions(
      profile({ runMode: "freeform", raceGoal: null }),
      programState({
        runDays: [],
        runPlan: first.payload.runPlan, // phase: null, raceGoal: null
      }),
      [],
      FIXED_NOW_MS
    );
    expect(second.recoveryCleared).toBe(false);
    expect(second.payload).toBeNull();
    expect(second.profilePayload).toBeNull();
  });
});

describe("_recoveryEndDateForRace", () => {
  it("derives raceDate + recoveryWeeks·7 per distance", () => {
    expect(
      _recoveryEndDateForRace({ distance: "5k", targetDate: "2026-06-01" })
    ).toBe("2026-06-08"); // +1 week
    expect(
      _recoveryEndDateForRace({ distance: "10k", targetDate: "2026-06-01" })
    ).toBe("2026-06-15"); // +2 weeks
    expect(
      _recoveryEndDateForRace({ distance: "half", targetDate: "2026-06-01" })
    ).toBe("2026-06-22"); // +3 weeks
    expect(
      _recoveryEndDateForRace({
        distance: "marathon",
        targetDate: "2026-06-01",
      })
    ).toBe("2026-06-29"); // +4 weeks
  });

  it("returns null for unknown distance or missing date", () => {
    expect(
      _recoveryEndDateForRace({ distance: "ultra", targetDate: "2026-06-01" })
    ).toBeNull();
    expect(_recoveryEndDateForRace(null)).toBeNull();
    expect(_recoveryEndDateForRace({ distance: "10k" })).toBeNull();
  });
});

describe("_decideReconciliationActions — idempotency + combined", () => {
  it("returns no-op when the post-write state is fed back through (idempotent)", () => {
    // First call: race-no-show transition happens.
    const first = _decideReconciliationActions(
      profile(),
      programState(),
      [],
      FIXED_NOW_MS
    );
    expect(first.noShowWritten).toBe(true);

    // Feed the result back as the new programState. Slot is now
    // race_no_show; second invocation must be a no-op.
    const postWriteProgramState = programState({
      runDays: first.payload.runDays,
    });
    const second = _decideReconciliationActions(
      profile(),
      postWriteProgramState,
      [],
      FIXED_NOW_MS
    );
    expect(second.payload).toBeNull();
    expect(second.noShowWritten).toBe(false);
  });

  it("can write BOTH L1 + L3 in a single decision (multi-race scenario)", () => {
    // User finished their previous race (entered recovery 8d ago,
    // grace just expired) AND has a new race-day slot that's past
    // its 3-day grace with no log. Both writes should fold into
    // one payload — single Firestore write.
    const oldRecoveryEnd = nDaysAgo(8);
    const newRaceDate = nDaysAgo(5);
    const result = _decideReconciliationActions(
      profile({ raceGoal: { distance: "10k", targetDate: newRaceDate } }),
      programState({
        runDays: [
          runDay({
            id: "runday_new_race",
            date: newRaceDate,
            templateId: "race",
          }),
        ],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: newRaceDate },
          phase: "recovery",
          recoveryEndDate: oldRecoveryEnd,
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.payload).not.toBeNull();
    expect(result.noShowWritten).toBe(true);
    expect(result.recoveryCleared).toBe(true);
    expect(result.payload.runDays[0].status).toBe("race_no_show");
    // Cleared via explicit null overwrite — set(merge:true) doesn't
    // remove fields omitted from a nested map.
    expect(result.payload.runPlan.phase).toBeNull();
  });
});

describe("_decideReconciliationActions — L4 no-show auto-return (#1109)", () => {
  it("returns the user to freeform when a no-show race is >14d past with no successor", () => {
    const raceDate = nDaysAgo(15);
    const result = _decideReconciliationActions(
      profile({ raceGoal: { distance: "10k", targetDate: raceDate } }),
      programState({
        runDays: [runDay({ status: "race_no_show", date: raceDate })],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: raceDate },
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.noShowCleared).toBe(true);
    expect(result.profilePayload).toEqual({
      runMode: "freeform",
      raceGoal: null,
    });
    expect(result.payload.runPlan.raceGoal).toBeNull();
  });

  it("leaves a run and walk ladder to the app, and ends any other pause", () => {
    const raceDate = nDaysAgo(15);
    const decide = (pause, goal) =>
      _decideReconciliationActions(
        profile({
          raceGoal: goal || { distance: "10k", targetDate: raceDate },
        }),
        programState({
          runDays: [runDay({ status: "race_no_show", date: raceDate })],
          runPlan: {
            mode: "race_prep",
            raceGoal: { distance: "10k", targetDate: raceDate },
            pause,
          },
        }),
        [],
        FIXED_NOW_MS
      );
    for (const pause of [
      { kind: "ladder", stage: 4 },
      { kind: "stopped", bone: true },
    ]) {
      expect(decide(pause)).toMatchObject({
        noShowCleared: false,
        payload: null,
        profilePayload: null,
      });
      // A race set since is trained for, the pause still on it.
      const next = { distance: "half", targetDate: "2099-09-15" };
      expect(decide(pause, next).payload.runPlan).toMatchObject({
        raceGoal: next,
        pause,
      });
    }
    for (const kind of ["stopped", "ill", "cold", "sore"])
      expect(decide({ kind }).payload.runPlan.pause).toBeNull();
  });

  it("writes the days a pause held as it ends, on the person's own day", () => {
    const raceDate = nDaysAgo(15);
    const earlier = { from: "2026-01-01", until: "2026-01-04" };
    const decide = (over, runsOff) =>
      _decideReconciliationActions(
        profile({
          raceGoal: { distance: "10k", targetDate: raceDate },
          ...over,
        }),
        programState({
          runDays: [runDay({ status: "race_no_show", date: raceDate })],
          runPlan: {
            mode: "race_prep",
            raceGoal: { distance: "10k", targetDate: raceDate },
            pause: { kind: "ill", since: nDaysAgo(18) },
          },
          ...(runsOff && { runsOff }),
        }),
        [],
        FIXED_NOW_MS
      ).payload.runsOff;
    const spell = { from: nDaysAgo(18), until: nDaysAgo(0), lifts: true };
    expect(decide({ timezone: "UTC" })).toEqual([spell]);
    // Kept whole: the merge write replaces the array.
    expect(decide({ timezone: "UTC" }, [earlier])).toEqual([earlier, spell]);
    expect([nDaysAgo(1), nDaysAgo(0)]).toContain(
      decide({ timezone: "Pacific/Midway" })[0].until
    );
  });

  it("does NOT exit while the no-show race is still within the 14-day grace", () => {
    const raceDate = nDaysAgo(10); // past the +3d no-show flip, before +14d exit
    const result = _decideReconciliationActions(
      profile({ raceGoal: { distance: "10k", targetDate: raceDate } }),
      programState({
        runDays: [runDay({ status: "race_no_show", date: raceDate })],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: raceDate },
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.noShowCleared).toBe(false);
    expect(result.payload).toBeNull();
  });

  it("keeps race_prep with a successor race declared during the no-show window", () => {
    const oldRace = nDaysAgo(15);
    const newRace = "2099-09-15"; // future successor on the profile
    const result = _decideReconciliationActions(
      profile({ raceGoal: { distance: "half", targetDate: newRace } }),
      programState({
        runDays: [runDay({ status: "race_no_show", date: oldRace })],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "10k", targetDate: oldRace },
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.noShowCleared).toBe(true);
    // Successor preserved — not dropped to freeform.
    expect(result.profilePayload).not.toEqual({
      runMode: "freeform",
      raceGoal: null,
    });
    expect(result.payload.runPlan.raceGoal).toEqual({
      distance: "half",
      targetDate: newRace,
    });
  });
});

describe("_decideReconciliationActions — the orphaned race goal", () => {
  /* A race-prep profile whose plan is gone: the state the client's rollover
     left after every race until it began keeping the plan for the race's
     own ending. L1, L3 and L4 all need the plan, so nothing else ends it. */
  const orphaned = (distance, daysPast) =>
    _decideReconciliationActions(
      profile({ raceGoal: { distance, targetDate: nDaysAgo(daysPast) } }),
      { runDays: [] },
      [],
      FIXED_NOW_MS
    );

  it("returns the profile to freeform once the race is past both exits", () => {
    // The later of the no-show return (more than 14 days) and the end of
    // the distance's recovery plus its 7-day grace.
    for (const [distance, firstDay] of [
      ["5k", 15],
      ["10k", 21],
      ["half", 28],
      ["marathon", 35],
    ]) {
      const before = orphaned(distance, firstDay - 1);
      expect(before.orphanedGoalCleared).toBe(false);
      expect(before.profilePayload).toBeNull();

      const result = orphaned(distance, firstDay);
      expect(result.orphanedGoalCleared).toBe(true);
      expect(result.profilePayload).toEqual({
        runMode: "freeform",
        raceGoal: null,
      });
      // There is no plan to write back.
      expect(result.payload).toBeNull();
    }
  });

  it("waits for the no-show exit alone when the distance has no recovery", () => {
    expect(orphaned("ultra", 14).orphanedGoalCleared).toBe(false);
    expect(orphaned("ultra", 15).orphanedGoalCleared).toBe(true);
  });

  it("keeps a successor race that is still ahead", () => {
    const result = _decideReconciliationActions(
      profile({ raceGoal: { distance: "half", targetDate: "2099-09-15" } }),
      { runDays: [] },
      [],
      FIXED_NOW_MS
    );
    expect(result.orphanedGoalCleared).toBe(false);
    expect(result.profilePayload).toBeNull();
  });

  it("leaves a plan that still exists to L1, L3 and L4", () => {
    // A recovery still inside its grace: nothing to do yet, by any rule.
    const raceDate = nDaysAgo(40);
    const result = _decideReconciliationActions(
      profile({ raceGoal: { distance: "marathon", targetDate: raceDate } }),
      programState({
        runDays: [],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance: "marathon", targetDate: raceDate },
          phase: "recovery",
          recoveryEndDate: nDaysAgo(5),
        },
      }),
      [],
      FIXED_NOW_MS
    );
    expect(result.orphanedGoalCleared).toBe(false);
    expect(result.payload).toBeNull();
    expect(result.profilePayload).toBeNull();
  });

  it("writes nothing a second time", () => {
    const first = orphaned("10k", 30);
    const second = _decideReconciliationActions(
      { ...profile(), ...first.profilePayload },
      { runDays: [] },
      [],
      FIXED_NOW_MS
    );
    expect(second.orphanedGoalCleared).toBe(false);
    expect(second.payload).toBeNull();
    expect(second.profilePayload).toBeNull();
  });
});

describe("_utcDateString", () => {
  it("formats a known instant as YYYY-MM-DD in UTC", () => {
    expect(_utcDateString(new Date("2026-05-19T15:30:00Z"))).toBe("2026-05-19");
  });

  it("zero-pads month + day", () => {
    expect(_utcDateString(new Date("2026-01-05T00:00:00Z"))).toBe("2026-01-05");
  });
});
