import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  assertClientProgramCommand,
  assertCommandId,
  applyProgramCommand,
  makeCommandReceipt,
  workoutDaySignature,
  isProgramCommandError,
  ProgramCommandError,
  PROGRAM_COMMAND_RECEIPT_RETENTION_MS,
  CLIENT_COMMAND_KINDS,
  RESTORE_WINDOW_MS,
} = require("../lib/programCommands");

// A valid 16..128 char opaque id.
const CMD_ID = "cmd_abcdef0123456789";
// The calendar week a week command is planned against, which every one of
// them carries (Compat1). The base states store no week key, so the server
// holds them to the week number and any week passes.
const WEEK_KEY = "2026-03-02";
const COMPLETION_ID = "sess_abcdef01";

const PRECONDITION = {
  dayIndex: 2,
  expectedWeekNumber: 5,
  expectedDaySignature: "Push|inst-a|inst-b",
};

function expectRejected(command) {
  let thrown;
  try {
    assertClientProgramCommand(command);
  } catch (error) {
    thrown = error;
  }
  expect(thrown, "expected the command to be rejected").toBeDefined();
  expect(isProgramCommandError(thrown)).toBe(true);
  return thrown;
}

describe("assertCommandId", () => {
  it("accepts a bounded opaque id", () => {
    expect(assertCommandId(CMD_ID)).toBe(CMD_ID);
  });

  it.each([
    ["too short", "short"],
    ["too long", "x".repeat(129)],
    ["illegal char", "cmd with spaces 123456"],
    ["dot char", "cmd.abcdef0123456789"],
    ["non-string", 123456789012345],
    ["null", null],
  ])("rejects %s", (_label, value) => {
    expect(() => assertCommandId(value)).toThrow(ProgramCommandError);
  });
});

describe("assertClientProgramCommand — envelope", () => {
  it("rejects a non-object", () => {
    expectRejected(null);
    expectRejected("completeWorkoutDay");
    expectRejected([]);
  });

  it("rejects a missing / unknown kind", () => {
    expectRejected({ commandId: CMD_ID });
    expectRejected({ kind: "doSomething", commandId: CMD_ID });
  });

  it("rejects the private server transition replaceProgramme", () => {
    const error = expectRejected({
      kind: "replaceProgramme",
      commandId: CMD_ID,
      programState: { workouts: [] },
    });
    expect(error.message).toMatch(/not a client command/i);
  });

  it("rejects a missing / invalid commandId on a known kind", () => {
    expectRejected({ kind: "skipWorkoutDay", ...PRECONDITION });
    expectRejected({
      kind: "skipWorkoutDay",
      commandId: "short",
      ...PRECONDITION,
    });
  });

  it("rejects a prototype-polluting payload", () => {
    const malicious = JSON.parse(
      '{"kind":"skipWorkoutDay","commandId":"cmd_abcdef0123456789","dayIndex":2,"expectedWeekNumber":5,"expectedDaySignature":"x","__proto__":{"polluted":true}}'
    );
    // __proto__ from JSON.parse is an own enumerable key → unexpected field.
    expectRejected(malicious);
  });

  it("returns a fresh minimal object (strips nothing modelled, copies not references)", () => {
    const command = {
      kind: "skipWorkoutDay",
      commandId: CMD_ID,
      ...PRECONDITION,
    };
    const out = assertClientProgramCommand(command);
    expect(out).not.toBe(command);
    expect(out).toEqual({
      kind: "skipWorkoutDay",
      commandId: CMD_ID,
      ...PRECONDITION,
    });
  });
});

describe("WorkoutDayPrecondition validation", () => {
  const base = { kind: "skipWorkoutDay", commandId: CMD_ID };

  it("accepts a valid precondition", () => {
    expect(
      assertClientProgramCommand({ ...base, ...PRECONDITION })
    ).toMatchObject(PRECONDITION);
  });

  it("rejects a negative / out-of-range / non-integer dayIndex", () => {
    expectRejected({ ...base, ...PRECONDITION, dayIndex: -1 });
    expectRejected({ ...base, ...PRECONDITION, dayIndex: 99 });
    expectRejected({ ...base, ...PRECONDITION, dayIndex: 1.5 });
  });

  it("rejects a zero / huge expectedWeekNumber", () => {
    expectRejected({ ...base, ...PRECONDITION, expectedWeekNumber: 0 });
    expectRejected({ ...base, ...PRECONDITION, expectedWeekNumber: 100000 });
  });

  it("rejects a non-string / empty / oversized signature", () => {
    expectRejected({ ...base, ...PRECONDITION, expectedDaySignature: 42 });
    expectRejected({ ...base, ...PRECONDITION, expectedDaySignature: "" });
    expectRejected({
      ...base,
      ...PRECONDITION,
      expectedDaySignature: "x".repeat(5000),
    });
  });

  it("rejects an extra field on a precondition command", () => {
    expectRejected({ ...base, ...PRECONDITION, sneaky: true });
  });

  it("rejects a missing precondition field", () => {
    expectRejected({ ...base, dayIndex: 2, expectedWeekNumber: 5 });
  });
});

describe("completeWorkoutDay", () => {
  const valid = {
    kind: "completeWorkoutDay",
    commandId: CMD_ID,
    ...PRECONDITION,
    completion: {
      completionId: COMPLETION_ID,
      durationMinutes: 47,
      setLogs: [
        [
          { weight: 100, reps: 8, completed: true },
          { weight: 100, reps: 6, completed: true },
        ],
        [],
      ],
    },
  };

  it("accepts a valid completion (with optional sessionVariant)", () => {
    expect(assertClientProgramCommand(valid)).toMatchObject({
      kind: "completeWorkoutDay",
      completion: { completionId: COMPLETION_ID, durationMinutes: 47 },
    });
    const withVariant = {
      ...valid,
      completion: { ...valid.completion, sessionVariant: "express30" },
    };
    expect(
      assertClientProgramCommand(withVariant).completion.sessionVariant
    ).toBe("express30");
  });

  it("rejects a bad completionId (too short / illegal char)", () => {
    expectRejected({
      ...valid,
      completion: { ...valid.completion, completionId: "short" },
    });
    expectRejected({
      ...valid,
      completion: { ...valid.completion, completionId: "bad id with spaces" },
    });
  });

  it("rejects an out-of-range duration", () => {
    expectRejected({
      ...valid,
      completion: { ...valid.completion, durationMinutes: -1 },
    });
    expectRejected({
      ...valid,
      completion: { ...valid.completion, durationMinutes: 99999 },
    });
  });

  it("rejects a bad sessionVariant", () => {
    expectRejected({
      ...valid,
      completion: { ...valid.completion, sessionVariant: "express90" },
    });
  });

  it("rejects a non-array / malformed setLogs entry", () => {
    expectRejected({
      ...valid,
      completion: { ...valid.completion, setLogs: "nope" },
    });
    expectRejected({
      ...valid,
      completion: { ...valid.completion, setLogs: [[{ weight: 1, reps: 1 }]] },
    });
    expectRejected({
      ...valid,
      completion: {
        ...valid.completion,
        setLogs: [[{ weight: 1, reps: 1, completed: true, extra: 1 }]],
      },
    });
  });

  it("rejects an extra field inside completion", () => {
    expectRejected({
      ...valid,
      completion: { ...valid.completion, notes: "hi" },
    });
  });
});

describe("exercise mutation commands", () => {
  it("removeExercise validates an instance id", () => {
    expect(
      assertClientProgramCommand({
        kind: "removeExercise",
        commandId: CMD_ID,
        ...PRECONDITION,
        exerciseInstanceId: "inst-a",
      })
    ).toMatchObject({ kind: "removeExercise", exerciseInstanceId: "inst-a" });
    expectRejected({
      kind: "removeExercise",
      commandId: CMD_ID,
      ...PRECONDITION,
      exerciseInstanceId: "",
    });
  });

  it("addExercises validates a bounded ExerciseInput list; rejects patch injection", () => {
    const out = assertClientProgramCommand({
      kind: "addExercises",
      commandId: CMD_ID,
      ...PRECONDITION,
      exercises: [
        { exerciseId: "bench", sets: 3, reps: 8 },
        { exerciseId: "row" },
      ],
      insertAt: 1,
    });
    expect(out.exercises).toHaveLength(2);
    expect(out.insertAt).toBe(1);

    // empty list
    expectRejected({
      kind: "addExercises",
      commandId: CMD_ID,
      ...PRECONDITION,
      exercises: [],
    });
    // a client-supplied exercise OBJECT with unmodelled fields (arbitrary patch)
    expectRejected({
      kind: "addExercises",
      commandId: CMD_ID,
      ...PRECONDITION,
      exercises: [
        { exerciseId: "bench", name: "Injected", muscles: ["chest"] },
      ],
    });
    // out-of-range insertAt
    expectRejected({
      kind: "addExercises",
      commandId: CMD_ID,
      ...PRECONDITION,
      exercises: [{ exerciseId: "bench" }],
      insertAt: 9999,
    });
  });

  it("replaceExercise validates both ids", () => {
    expect(
      assertClientProgramCommand({
        kind: "replaceExercise",
        commandId: CMD_ID,
        ...PRECONDITION,
        oldInstanceId: "inst-a",
        replacementExerciseId: "incline_press",
      })
    ).toMatchObject({
      oldInstanceId: "inst-a",
      replacementExerciseId: "incline_press",
    });
    expectRejected({
      kind: "replaceExercise",
      commandId: CMD_ID,
      ...PRECONDITION,
      oldInstanceId: "inst-a",
    });
  });

  it("updateExercise requires a bounded, non-empty patch (no generic object)", () => {
    expect(
      assertClientProgramCommand({
        kind: "updateExercise",
        commandId: CMD_ID,
        ...PRECONDITION,
        exerciseInstanceId: "inst-a",
        patch: { weight: 70 },
      })
    ).toMatchObject({ patch: { weight: 70 } });

    // empty patch — nothing to do
    expectRejected({
      kind: "updateExercise",
      commandId: CMD_ID,
      ...PRECONDITION,
      exerciseInstanceId: "inst-a",
      patch: {},
    });
    // arbitrary field in patch
    expectRejected({
      kind: "updateExercise",
      commandId: CMD_ID,
      ...PRECONDITION,
      exerciseInstanceId: "inst-a",
      patch: { restSeconds: 90 },
    });
  });

  it("reorderExercises requires a unique, bounded id set", () => {
    expect(
      assertClientProgramCommand({
        kind: "reorderExercises",
        commandId: CMD_ID,
        ...PRECONDITION,
        orderedInstanceIds: ["inst-a", "inst-b", "inst-c"],
      }).orderedInstanceIds
    ).toEqual(["inst-a", "inst-b", "inst-c"]);

    // duplicate id
    expectRejected({
      kind: "reorderExercises",
      commandId: CMD_ID,
      ...PRECONDITION,
      orderedInstanceIds: ["inst-a", "inst-a"],
    });
    // empty
    expectRejected({
      kind: "reorderExercises",
      commandId: CMD_ID,
      ...PRECONDITION,
      orderedInstanceIds: [],
    });
    // non-string element
    expectRejected({
      kind: "reorderExercises",
      commandId: CMD_ID,
      ...PRECONDITION,
      orderedInstanceIds: ["inst-a", 3],
    });
  });
});

describe("preconditionless commands", () => {
  it("setProgramSettings takes auto-progression, small plates and the unit, nothing else", () => {
    expect(
      assertClientProgramCommand({
        kind: "setProgramSettings",
        commandId: CMD_ID,
        settings: { autoProgression: true, smallPlates: true, loadUnit: "kg" },
      })
    ).toMatchObject({
      settings: { autoProgression: true, smallPlates: true, loadUnit: "kg" },
    });
    expectRejected({
      kind: "setProgramSettings",
      commandId: CMD_ID,
      settings: { smallPlates: true, loadUnit: "kg" },
    });
    expectRejected({
      kind: "setProgramSettings",
      commandId: CMD_ID,
      settings: { autoProgression: true, smallPlates: "yes", loadUnit: "kg" },
    });
    expectRejected({
      kind: "setProgramSettings",
      commandId: CMD_ID,
      settings: {
        autoProgression: true,
        smallPlates: false,
        loadUnit: "kg",
        extra: 1,
      },
    });
    // preconditions are NOT part of this command
    expectRejected({
      kind: "setProgramSettings",
      commandId: CMD_ID,
      settings: { autoProgression: true, smallPlates: false, loadUnit: "kg" },
      dayIndex: 1,
    });
  });

  it("setProgramSettings takes the plan's kit, kg or lb (Lift18)", () => {
    expect(
      assertClientProgramCommand({
        kind: "setProgramSettings",
        commandId: CMD_ID,
        settings: {
          autoProgression: true,
          smallPlates: false,
          loadUnit: "lbs",
        },
      })
    ).toMatchObject({
      settings: { autoProgression: true, smallPlates: false, loadUnit: "lbs" },
    });
    for (const loadUnit of ["lb", "st", 2, null])
      expectRejected({
        kind: "setProgramSettings",
        commandId: CMD_ID,
        settings: { autoProgression: true, smallPlates: false, loadUnit },
      });
  });

  // What only an app from before Lift18 or Lift4 (6) sent (Compat1).
  it("setProgramSettings refuses settings without small plates or the unit, and microloading", () => {
    for (const settings of [
      { autoProgression: true, smallPlates: false },
      { autoProgression: true, loadUnit: "kg" },
      { autoProgression: false, microloading: true },
      {
        autoProgression: false,
        smallPlates: false,
        loadUnit: "kg",
        microloading: true,
      },
    ])
      expectRejected({
        kind: "setProgramSettings",
        commandId: CMD_ID,
        settings,
      });
  });

  it("the four week commands require the calendar week as their cursor (H19, M31c, Compat1)", () => {
    for (const kind of [
      "applyDeloadWeek",
      "revertDeloadWeek",
      "applyEaseWeek",
      "revertEaseWeek",
    ]) {
      const base = {
        kind,
        commandId: CMD_ID,
        expectedWeekNumber: 5,
        ...(kind === "applyEaseWeek"
          ? { runSwaps: [{ runDayId: "run-1", templateId: "easy_30" }] }
          : {}),
      };
      expect(
        assertClientProgramCommand({ ...base, expectedWeekKey: "2026-11-30" })
      ).toMatchObject({ kind, expectedWeekKey: "2026-11-30" });
      // The number alone, which only an app from before the week sent.
      expectRejected(base);
      expectRejected({ ...base, expectedWeekKey: null });
      expectRejected({ ...base, expectedWeekKey: "30/11/2026" });
      expectRejected({ ...base, expectedWeekKey: 20261130 });
    }
  });

  it("applyDeloadWeek / revertDeloadWeek take only the week cursor (PROGRAM-DELOAD-01)", () => {
    const expectedWeekKey = "2026-11-30";
    for (const kind of ["applyDeloadWeek", "revertDeloadWeek"]) {
      expect(
        assertClientProgramCommand({
          kind,
          commandId: CMD_ID,
          expectedWeekNumber: 5,
          expectedWeekKey,
        })
      ).toMatchObject({ kind, expectedWeekNumber: 5 });
      // week cursor is required + bounded
      expectRejected({ kind, commandId: CMD_ID, expectedWeekKey });
      expectRejected({
        kind,
        commandId: CMD_ID,
        expectedWeekNumber: 0,
        expectedWeekKey,
      });
      expectRejected({
        kind,
        commandId: CMD_ID,
        expectedWeekNumber: 5.5,
        expectedWeekKey,
      });
      // no day precondition, no extra fields
      expectRejected({
        kind,
        commandId: CMD_ID,
        expectedWeekNumber: 5,
        expectedWeekKey,
        dayIndex: 0,
      });
      expectRejected({
        kind,
        commandId: CMD_ID,
        expectedWeekNumber: 5,
        expectedWeekKey,
        workouts: [],
      });
    }
  });

  it("setProgramGoalMirror accepts only the allowed goal enum", () => {
    expect(
      assertClientProgramCommand({
        kind: "setProgramGoalMirror",
        commandId: CMD_ID,
        goal: "recomp",
      }).goal
    ).toBe("recomp");
    expectRejected({
      kind: "setProgramGoalMirror",
      commandId: CMD_ID,
      goal: "bulk",
    });
  });

  it("setManualRunCompletion validates runDayId + boolean", () => {
    expect(
      assertClientProgramCommand({
        kind: "setManualRunCompletion",
        commandId: CMD_ID,
        runDayId: "run-2026-07-13",
        completed: true,
      })
    ).toMatchObject({ runDayId: "run-2026-07-13", completed: true });
    expectRejected({
      kind: "setManualRunCompletion",
      commandId: CMD_ID,
      runDayId: "run-1",
      completed: "yes",
    });
  });

  it("setManualRunCompletion takes the run a mark is paired with, only with a mark (Eng2 call 2)", () => {
    expect(
      assertClientProgramCommand({
        kind: "setManualRunCompletion",
        commandId: CMD_ID,
        runDayId: "run-1",
        completed: true,
        savedRunId: "saved-run-1",
      })
    ).toMatchObject({ savedRunId: "saved-run-1" });
    expectRejected({
      kind: "setManualRunCompletion",
      commandId: CMD_ID,
      runDayId: "run-1",
      completed: false,
      savedRunId: "saved-run-1",
    });
    expectRejected({
      kind: "setManualRunCompletion",
      commandId: CMD_ID,
      runDayId: "run-1",
      completed: true,
      savedRunId: 7,
    });
  });

  it('setManualRunCompletion takes "Did you run all of it?" with a mark of its own', () => {
    const mark = {
      kind: "setManualRunCompletion",
      commandId: CMD_ID,
      runDayId: "run-1",
      completed: true,
    };
    for (const ranAll of ["all", "some", "short"])
      expect(assertClientProgramCommand({ ...mark, ranAll })).toMatchObject({
        ranAll,
      });
    expectRejected({ ...mark, ranAll: "yes" });
    expectRejected({ ...mark, ranAll: "all", completed: false });
    expectRejected({ ...mark, ranAll: "all", savedRunId: "saved-run-1" });
  });

  // Widened from skipped-only when `restoreRunDay` migrated to the boundary
  // (SESSION-RESTORE-01). These are the two USER-initiated transitions; the
  // completed_* states stay engine-only, which is what this still pins.
  it("transitionRunDay permits skipped and planned, nothing else", () => {
    for (const to of ["skipped", "planned"]) {
      expect(
        assertClientProgramCommand({
          kind: "transitionRunDay",
          commandId: CMD_ID,
          runDayId: "run-1",
          to,
        }).to
      ).toBe(to);
    }
    for (const to of [
      "completed_exact",
      "completed_modified",
      "completed_late",
      "race_no_show",
    ]) {
      expectRejected({
        kind: "transitionRunDay",
        commandId: CMD_ID,
        runDayId: "run-1",
        to,
      });
    }
  });

  it("overrideRunDay validates runDayId + templateId", () => {
    expect(
      assertClientProgramCommand({
        kind: "overrideRunDay",
        commandId: CMD_ID,
        runDayId: "run-1",
        templateId: "tempo_20",
      })
    ).toMatchObject({ runDayId: "run-1", templateId: "tempo_20" });
    expectRejected({
      kind: "overrideRunDay",
      commandId: CMD_ID,
      runDayId: "run-1",
    });
  });
});

describe("every declared client kind round-trips", () => {
  it("CLIENT_COMMAND_KINDS matches the validated set (no orphan kind)", () => {
    expect(new Set(CLIENT_COMMAND_KINDS)).toEqual(
      new Set([
        "completeWorkoutDay",
        "skipWorkoutDay",
        "setNextWorkout",
        "removeExercise",
        "addExercises",
        "replaceExercise",
        "updateExercise",
        "reorderExercises",
        "setProgramSettings",
        "setProgramGoalMirror",
        "setManualRunCompletion",
        "transitionRunDay",
        "overrideRunDay",
        "applyDeloadWeek",
        "revertDeloadWeek",
        // P6: the soft-delete undo. Added deliberately — this list is frozen
        // precisely so a new kind cannot arrive unnoticed, and it caught this
        // one on the first run.
        "restoreExercise",
        "clearNextWorkout",
        // P6: the lift-side restore, paired with skipWorkoutDay so set and
        // reset share one write path, and the fell-behind dismissal.
        "restoreWorkoutDay",
        "dismissFellBehindPrompt",
        "endTrainingBlockKeepingFocus",
        "skipRecoveryEarly",
        "moveRunDay",
        "startTrainingBlock",
        "releaseTrainingBlock",
        // RUN-EASE-01: the easier week, moved off N per-day overrideRunDay
        // calls onto one atomic command that snapshots what it replaced.
        "applyEaseWeek",
        "revertEaseWeek",
        // D1: "My week is crowded" takes runs out of the week, one command
        // each way.
        "applyCrowdedWeek",
        "revertCrowdedWeek",
        // D4: Sunday's long run on the Monday after, and back.
        "carryRunToMonday",
        "undoCarriedRun",
      ])
    );
  });
});

describe("makeCommandReceipt", () => {
  it("holds only kind + timestamps with 31-day retention", () => {
    const now = 1_700_000_000_000;
    const receipt = makeCommandReceipt({
      command: { kind: "skipWorkoutDay" },
      now,
    });
    expect(receipt).toEqual({
      kind: "skipWorkoutDay",
      appliedAt: now,
      cleanupAfter: now + PROGRAM_COMMAND_RECEIPT_RETENTION_MS,
    });
    expect(PROGRAM_COMMAND_RECEIPT_RETENTION_MS).toBe(31 * 24 * 60 * 60 * 1000);
  });

  it("never leaks the command payload into the receipt", () => {
    const receipt = makeCommandReceipt({
      command: { kind: "updateExercise", patch: { weight: 999 } },
      now: 1,
    });
    expect(Object.keys(receipt).sort()).toEqual([
      "appliedAt",
      "cleanupAfter",
      "kind",
    ]);
  });

  it("rejects a missing kind or non-finite timestamp", () => {
    expect(() => makeCommandReceipt({ command: {}, now: 1 })).toThrow(
      ProgramCommandError
    );
    expect(() =>
      makeCommandReceipt({ command: { kind: "skipWorkoutDay" }, now: NaN })
    ).toThrow(ProgramCommandError);
  });
});

// ===========================================================================
// Reducer (applyProgramCommand) — packet 18, PR2
// ===========================================================================

const NOW = 2_000_000;

function baseState() {
  return {
    goal: "recomp",
    currentPhase: "progression",
    weekNumber: 5,
    splitType: "upper_lower",
    updatedAt: 1000,
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    workouts: [
      {
        dayName: "Push",
        dayType: "push",
        completed: false,
        skipped: false,
        exercises: [
          {
            name: "Bench",
            exerciseId: "bench",
            instanceId: "inst-a",
            sets: 3,
            reps: 8,
            weight: 100,
          },
          {
            name: "Row",
            exerciseId: "row",
            instanceId: "inst-b",
            sets: 3,
            reps: 10,
            weight: 60,
          },
        ],
      },
      {
        dayName: "Legs",
        dayType: "legs",
        completed: false,
        skipped: false,
        exercises: [
          {
            name: "Squat",
            exerciseId: "squat",
            instanceId: "inst-c",
            sets: 3,
            reps: 5,
            weight: 140,
          },
        ],
      },
    ],
    runDays: [
      {
        id: "run-1",
        dayIndex: 2,
        templateId: "easy_30",
        type: "easy",
        status: "planned",
        completed: false,
      },
      {
        id: "run-2",
        dayIndex: 4,
        templateId: "tempo_20",
        type: "tempo",
        status: "skipped",
        completed: false,
      },
    ],
    manualCompletions: {},
  };
}

const PUSH_SIG = "Push|inst-a|inst-b";
const CMD = "cmd_reducer0123456789";

function dayPre(overrides) {
  return {
    dayIndex: 0,
    expectedWeekNumber: 5,
    expectedDaySignature: PUSH_SIG,
    ...overrides,
  };
}

// `profile` gained a parameter with skipRecoveryEarly, the first reducer whose
// OUTCOME depends on the user document (it resolves the recovery exit from the
// transaction-current raceGoal). Defaults to {} so every existing call is
// unchanged.
/** Paths in `value` that hold `undefined`, which the Admin SDK refuses. */
function undefinedPaths(value, path = "") {
  if (value === undefined) return [path];
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, child]) =>
    undefinedPaths(child, path ? `${path}.${key}` : key)
  );
}

function apply(command, state, profile, now = NOW) {
  return applyProgramCommand({
    state: state || baseState(),
    profile: profile || {},
    command,
    now,
  });
}

// Apply the represcribe transform directly, for the block round-trip test.
function represcribed(state, goal) {
  const { represcribeWorkouts } = require("../lib/represcribe");
  return represcribeWorkouts(state.workouts, goal, "advanced");
}

function expectHttps(fn, httpsCode) {
  let thrown;
  try {
    fn();
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeDefined();
  expect(isProgramCommandError(thrown)).toBe(true);
  expect(thrown.httpsCode).toBe(httpsCode);
  return thrown;
}

describe("workoutDaySignature", () => {
  it("is dayName joined with exercise instanceIds by |", () => {
    expect(workoutDaySignature(baseState().workouts[0])).toBe(PUSH_SIG);
    expect(workoutDaySignature(baseState().workouts[1])).toBe("Legs|inst-c");
  });
});

describe("updateExercise — a weight the person sets", () => {
  const lighter = () => {
    const state = baseState();
    Object.assign(state.workouts[0].exercises[0], {
      preDeloadWeight: 90,
      lowered: { exerciseId: "bench", from: 100, unit: "kg", rested: "race" },
    });
    return state;
  };
  const patched = (patch) =>
    apply(
      {
        kind: "updateExercise",
        commandId: CMD,
        ...dayPre(),
        exerciseInstanceId: "inst-a",
        patch,
      },
      lighter()
    ).state.workouts[0].exercises[0];

  it("replaces the one it would have gone or climbed back to", () => {
    const own = patched({ weight: 60 });
    expect(own.weight).toBe(60);
    expect(own).not.toHaveProperty("preDeloadWeight");
    expect(own).not.toHaveProperty("lowered");
  });

  it("keeps both when only the sets or reps change", () => {
    expect(patched({ sets: 2 })).toMatchObject({
      sets: 2,
      weight: 100,
      preDeloadWeight: 90,
      lowered: { from: 100 },
    });
  });
});

describe("applyProgramCommand — envelope", () => {
  it("rejects a non-finite now with invalid-argument", () => {
    expectHttps(
      () =>
        applyProgramCommand({
          state: baseState(),
          command: { kind: "skipWorkoutDay", commandId: CMD, ...dayPre() },
          now: NaN,
        }),
      "invalid-argument"
    );
  });

  it("stamps updatedAt = now and returns empty effects", () => {
    const { state, effects } = apply({
      kind: "skipWorkoutDay",
      commandId: CMD,
      ...dayPre(),
    });
    expect(state.updatedAt).toBe(NOW);
    expect(effects).toEqual({});
  });

  it("does not mutate the input state (immutability)", () => {
    const input = baseState();
    apply({ kind: "skipWorkoutDay", commandId: CMD, ...dayPre() }, input);
    expect(input.workouts[0].skipped).toBe(false);
  });
});

describe("WorkoutDayPrecondition enforcement", () => {
  it("rejects a stale week number with failed-precondition", () => {
    expectHttps(
      () =>
        apply({
          kind: "skipWorkoutDay",
          commandId: CMD,
          ...dayPre({ expectedWeekNumber: 4 }),
        }),
      "failed-precondition"
    );
  });

  it("rejects a stale day signature with failed-precondition", () => {
    expectHttps(
      () =>
        apply({
          kind: "skipWorkoutDay",
          commandId: CMD,
          ...dayPre({ expectedDaySignature: "Push|inst-a" }),
        }),
      "failed-precondition"
    );
  });

  it("rejects an out-of-range day index with failed-precondition", () => {
    expectHttps(
      () =>
        apply({
          kind: "skipWorkoutDay",
          commandId: CMD,
          ...dayPre({ dayIndex: 9 }),
        }),
      "failed-precondition"
    );
  });
});

describe("workout-day commands", () => {
  it("skipWorkoutDay sets skipped on only the target day", () => {
    const { state } = apply({
      kind: "skipWorkoutDay",
      commandId: CMD,
      ...dayPre(),
    });
    expect(state.workouts[0].skipped).toBe(true);
    expect(state.workouts[0].completed).toBe(false);
    expect(state.workouts[1].skipped).toBe(false);
  });

  it("setNextWorkout sets nextWorkoutOverride", () => {
    const { state } = apply({
      kind: "setNextWorkout",
      commandId: CMD,
      ...dayPre(),
    });
    expect(state.nextWorkoutOverride).toBe(0);
  });

  it("removeExercise drops the targeted instance, preserving the other", () => {
    const { state } = apply({
      kind: "removeExercise",
      commandId: CMD,
      ...dayPre(),
      exerciseInstanceId: "inst-a",
    });
    expect(state.workouts[0].exercises.map((e) => e.instanceId)).toEqual([
      "inst-b",
    ]);
  });

  it("removeExercise rejects an unknown instance id", () => {
    expectHttps(
      () =>
        apply({
          kind: "removeExercise",
          commandId: CMD,
          ...dayPre(),
          exerciseInstanceId: "inst-x",
        }),
      "failed-precondition"
    );
  });

  it("updateExercise merges only the bounded patch", () => {
    const { state } = apply({
      kind: "updateExercise",
      commandId: CMD,
      ...dayPre(),
      exerciseInstanceId: "inst-b",
      patch: { weight: 65 },
    });
    const row = state.workouts[0].exercises.find(
      (e) => e.instanceId === "inst-b"
    );
    expect(row.weight).toBe(65);
    expect(row.reps).toBe(10); // untouched
    expect(row.name).toBe("Row");
  });

  it("reorderExercises rearranges to the requested order", () => {
    const { state } = apply({
      kind: "reorderExercises",
      commandId: CMD,
      ...dayPre(),
      orderedInstanceIds: ["inst-b", "inst-a"],
    });
    expect(state.workouts[0].exercises.map((e) => e.instanceId)).toEqual([
      "inst-b",
      "inst-a",
    ]);
  });

  it("reorderExercises rejects a set that isn't the day's exact instances", () => {
    expectHttps(
      () =>
        apply({
          kind: "reorderExercises",
          commandId: CMD,
          ...dayPre(),
          orderedInstanceIds: ["inst-a", "inst-x"],
        }),
      "failed-precondition"
    );
  });
});

describe("preconditionless field commands", () => {
  it("setProgramSettings replaces settings", () => {
    const { state } = apply({
      kind: "setProgramSettings",
      commandId: CMD,
      settings: { autoProgression: false, smallPlates: true, loadUnit: "lbs" },
    });
    expect(state.settings).toEqual({
      autoProgression: false,
      smallPlates: true,
      loadUnit: "lbs",
    });
  });

  describe("small plates put away (engine audit, S13)", () => {
    const LB = 2.20462;
    const lb = (pounds) => pounds / LB;
    function onSmallPlates(exercises, loadUnit) {
      const state = baseState();
      state.settings = {
        autoProgression: true,
        smallPlates: true,
        ...(loadUnit ? { loadUnit } : {}),
      };
      state.workouts[0].exercises = exercises.map((ex, i) => ({
        name: ex.exerciseId,
        instanceId: `inst-${i}`,
        sets: 3,
        reps: 8,
        ...ex,
      }));
      return state;
    }
    const turnOff = (state, smallPlates = false) =>
      apply(
        {
          kind: "setProgramSettings",
          commandId: CMD,
          settings: {
            autoProgression: true,
            smallPlates,
            loadUnit: state.settings.loadUnit ?? "kg",
          },
        },
        state
      ).state.workouts[0].exercises;

    it("moves a barbell and a belt down to the plates, and leaves the rack", () => {
      const [bench, pullUps, press] = turnOff(
        onSmallPlates([
          { exerciseId: "bench-press", weight: 61.25, preDeloadWeight: 63.75 },
          { exerciseId: "pull-ups", weight: 3.75 },
          { exerciseId: "arnold-press", weight: 7 },
        ])
      );
      expect(bench.weight).toBe(60);
      expect(bench.preDeloadWeight).toBe(62.5);
      expect(pullUps.weight).toBe(2.5);
      expect(press.weight).toBe(7);
    });

    it("keeps a barbell on the bar, and a belt can come down to the body alone", () => {
      const [bench, pullUps] = turnOff(
        onSmallPlates([
          { exerciseId: "bench-press", weight: 21.25 },
          { exerciseId: "pull-ups", weight: 1.25 },
        ])
      );
      expect(bench.weight).toBe(20);
      expect(pullUps.weight).toBe(0);
    });

    it("goes to the lb plates on an lb plan", () => {
      const [bench] = turnOff(
        onSmallPlates([{ exerciseId: "bench-press", weight: lb(137.5) }], "lbs")
      );
      expect(bench.weight * LB).toBeCloseTo(135, 6);
    });

    it("brings a lowered lift's way back onto the plates, and a session's baseline", () => {
      const [bench] = turnOff(
        onSmallPlates([
          {
            exerciseId: "bench-press",
            weight: 56.25,
            lowered: {
              exerciseId: "bench-press",
              from: 61.25,
              unit: "kg",
              target: 8,
            },
            sessionProgression: {
              id: "sess-1",
              baseline: {
                exerciseId: "bench-press",
                weight: 61.25,
                sets: 3,
                reps: 8,
              },
            },
          },
        ])
      );
      expect(bench.weight).toBe(55);
      expect(bench.lowered.from).toBe(60);
      expect(bench.sessionProgression.baseline.weight).toBe(60);
    });

    it("drops a stretched line that names the small-plate step", () => {
      const [pullUps] = turnOff(
        onSmallPlates([
          {
            exerciseId: "pull-ups",
            weight: 5,
            stretched: {
              exerciseId: "pull-ups",
              weight: 5,
              next: 6.25,
              ceiling: 12,
            },
          },
        ])
      );
      expect(pullUps.weight).toBe(5);
      expect(pullUps.stretched).toBeUndefined();
    });

    it("moves nothing while small plates stay", () => {
      const state = onSmallPlates([
        { exerciseId: "bench-press", weight: 61.25 },
      ]);
      expect(turnOff(state, true)[0].weight).toBe(61.25);
      state.settings.smallPlates = false;
      expect(turnOff(state, true)[0].weight).toBe(61.25);
    });
  });

  it("setProgramGoalMirror updates goal", () => {
    const { state } = apply({
      kind: "setProgramGoalMirror",
      commandId: CMD,
      goal: "cut",
    });
    expect(state.goal).toBe("cut");
  });
});

describe("training block start/release (Blk2)", () => {
  const START = {
    kind: "startTrainingBlock",
    commandId: CMD,
    focus: "strength",
    pace: "full",
    durationWeeks: 8,
    startDate: "2026-03-02",
  };
  const RELEASE = { kind: "releaseTrainingBlock", commandId: CMD };

  it("starts a block, represcribes the week, and moves primaryGoal", () => {
    const seeded = baseState();
    seeded.primaryGoal = "hypertrophy";
    const { state } = apply(START, seeded, { experience: "advanced" });

    expect(state.primaryGoal).toBe("strength");
    expect(state.trainingBlock.focus).toBe("strength");
    expect(state.trainingBlock.owned).toBe(true);
    // goalBefore is captured from SERVER state, not sent.
    expect(state.trainingBlock.goalBefore).toBe("hypertrophy");
    expect(state.trainingBlock.id).toBe(`2026-03-02-${NOW}`);
    expect(state.trainingBlock.createdAt).toBe(NOW);
    expect(state.trainingBlock.weeklyLiftTarget).toBe(
      baseState().workouts.length
    );
    // The prescription actually moved — strength mains are 5 reps before
    // undulation, so an advanced lifter's first (heavy) day lands at 3.
    expect(state.workouts[0].exercises[0].reps).toBeLessThan(8);
    expect(state.workouts[0].exercises[0].baseReps).toBe(
      state.workouts[0].exercises[0].reps
    );
  });

  it("writes no amnesty counter, whatever the focus or pace (App1 Q24)", () => {
    // Nothing read it: the adjustment rule it held back is retired.
    for (const [command, goal] of [
      [START, "hypertrophy"],
      [START, "strength"],
      [{ ...START, pace: "easing" }, "strength"],
    ]) {
      const seeded = baseState();
      seeded.primaryGoal = goal;
      const { state } = apply(command, seeded, { primaryGoal: goal });
      expect("amnestyWeeksLeft" in state.trainingBlock).toBe(false);
    }
  });

  it("a client cannot set the retired counter or a fake goalBefore", () => {
    // Neither field is on the command surface at all — the validator rejects
    // them, which is what keeps the reducer's derivation authoritative.
    expectRejected({ ...START, commandId: CMD_ID, amnestyWeeksLeft: 99 });
    expectRejected({ ...START, commandId: CMD_ID, goalBefore: "fat_loss" });
    expectRejected({ ...START, commandId: CMD_ID, owned: false });
  });

  it("refuses a second block", () => {
    const seeded = baseState();
    seeded.trainingBlock = { id: "blk1", owned: true, goalBefore: "general" };
    expectHttps(() => apply(START, seeded), "failed-precondition");
  });

  it("refuses a block for a run-only athlete (no lift week to own)", () => {
    const seeded = baseState();
    seeded.workouts = [];
    expectHttps(() => apply(START, seeded), "failed-precondition");
  });

  it("caps anchorExerciseIds at 3 and bounds the enums", () => {
    expectRejected({
      ...START,
      commandId: CMD_ID,
      anchorExerciseIds: ["a", "b", "c", "d"],
    });
    expectRejected({ ...START, commandId: CMD_ID, durationWeeks: 6 });
    expectRejected({ ...START, commandId: CMD_ID, pace: "brutal" });
    expectRejected({ ...START, commandId: CMD_ID, focus: "not_a_goal" });
    expectRejected({ ...START, commandId: CMD_ID, startDate: "03/02/2026" });
  });

  it("accepts an EMPTY why (the field is optional in the UI)", () => {
    expect(
      assertClientProgramCommand({ ...START, commandId: CMD_ID, why: "" }).why
    ).toBe("");
  });

  // ── release ──────────────────────────────────────────────────────────

  it("release restores goalBefore and re-derives the week from it", () => {
    const seeded = baseState();
    seeded.primaryGoal = "hypertrophy";
    const started = apply(START, seeded, { experience: "advanced" }).state;

    const { state } = apply(RELEASE, started, { experience: "advanced" });
    expect("trainingBlock" in state).toBe(false);
    expect(state.primaryGoal).toBe("hypertrophy");
    // Round-trip: the SAME transform with goalBefore IS the inverse, so the
    // rep targets come back. (Loads deliberately do not rewind — see the
    // reducer — so only the rep prescription is compared.)
    const before = represcribed(seeded, "hypertrophy");
    expect(state.workouts.map((d) => d.exercises.map((e) => e.reps))).toEqual(
      before.map((d) => d.exercises.map((e) => e.reps))
    );
  });

  it("release does NOT represcribe a legacy un-owned block", () => {
    const seeded = baseState();
    seeded.primaryGoal = "hypertrophy";
    seeded.trainingBlock = {
      id: "legacy",
      owned: false,
      goalBefore: "strength",
    };
    const { state } = apply(RELEASE, seeded, { experience: "advanced" });
    expect(state.primaryGoal).toBe("strength");
    // Untouched: it never owned a prescription, so releasing must not
    // retroactively rewrite one.
    expect(state.workouts).toEqual(seeded.workouts);
  });

  // ── the same focus changes nothing (Lift4) ───────────────────────────
  // A week mid-climb: reps above where the focus would set them, and misses
  // counted. Re-deriving would put the reps back and clear the counts.
  function climbingStrengthWeek() {
    const seeded = baseState();
    seeded.primaryGoal = "strength";
    seeded.workouts[0].exercises[0] = {
      ...seeded.workouts[0].exercises[0],
      reps: 7,
      baseReps: 5,
      consecutiveFailures: 1,
      plateauCount: 1,
    };
    return seeded;
  }

  it("a block with the week's own focus leaves the week as it is", () => {
    const seeded = climbingStrengthWeek();
    const { state } = apply(START, seeded, {
      experience: "advanced",
      primaryGoal: "strength",
    });
    expect(state.trainingBlock.focus).toBe("strength");
    expect(state.workouts).toEqual(seeded.workouts);
  });

  it("another block of the same focus after one ends keeps the week too", () => {
    // "Another 8 weeks of this": the block ends keeping its focus, then the
    // same block starts, so the week's focus is the block's while the
    // standing focus is still the one before it.
    const seeded = climbingStrengthWeek();
    const { state } = apply(START, seeded, {
      experience: "advanced",
      primaryGoal: "hypertrophy",
    });
    expect(state.workouts).toEqual(seeded.workouts);
  });

  it("ending a block that hands back its own focus leaves the week too", () => {
    const seeded = climbingStrengthWeek();
    seeded.trainingBlock = {
      id: "blk",
      owned: true,
      focus: "strength",
      goalBefore: "strength",
    };
    const { state } = apply(RELEASE, seeded, { experience: "advanced" });
    expect("trainingBlock" in state).toBe(false);
    expect(state.workouts).toEqual(seeded.workouts);
  });

  it("release rejects when there is no block", () => {
    expectHttps(() => apply(RELEASE, baseState()), "failed-precondition");
  });

  it("release carries no payload the client could steer", () => {
    expectRejected({ ...RELEASE, commandId: CMD_ID, goalBefore: "fat_loss" });
  });
});

describe("carryRunToMonday and undoCarriedRun (D4)", () => {
  const long = {
    id: "long",
    dayIndex: 0,
    date: "2026-03-08",
    weekKey: "2026-03-02",
    templateId: "long_12k",
    type: "long",
    status: "planned",
    completed: false,
  };
  const monday = { ...long, id: "mon", dayIndex: 1, date: "2026-03-09" };
  Object.assign(monday, {
    weekKey: "2026-03-09",
    templateId: "easy_30",
    type: "easy",
  });
  const rolled = () => ({
    ...baseState(),
    runDays: [monday],
    runWeekHistory: [{ weekKey: "2026-03-02", runDays: [long] }],
  });
  const send = (kind, state, at) =>
    apply(
      { kind, commandId: CMD, runDayId: "long", timeZone: "Europe/London" },
      state,
      {},
      Date.parse(at)
    ).state;

  it("puts the run on Monday from either day, and back", () => {
    const waiting = { ...baseState(), runDays: [long] };
    const tomorrow = send("carryRunToMonday", waiting, "2026-03-08T20:00:00Z");
    expect(tomorrow.runDays[0]).toMatchObject({
      date: "2026-03-09",
      weekKey: "2026-03-02",
      carried: { from: "2026-03-08" },
    });
    const today = send("carryRunToMonday", rolled(), "2026-03-09T08:00:00Z");
    expect(today.runDays).toHaveLength(1);
    expect(today.runDays[0]).toMatchObject({
      id: "long",
      weekKey: "2026-03-09",
      carried: { inPlaceOf: { id: "mon" } },
    });
    const back = send("undoCarriedRun", today, "2026-03-09T09:00:00Z");
    expect(back.runDays).toEqual([monday]);
    expect(back.runWeekHistory[0].runDays[0].date).toBe("2026-03-08");
  });

  it("makes the week lighter with the runs the app names, and gives them back", () => {
    const hard = {
      ...monday,
      id: "thu",
      dayIndex: 4,
      date: "2026-03-12",
      templateId: "tempo_30",
      type: "tempo",
    };
    const state = { ...rolled(), runDays: [monday, hard] };
    const carry = (runSwaps) =>
      apply(
        {
          kind: "carryRunToMonday",
          commandId: CMD,
          runDayId: "long",
          timeZone: "Europe/London",
          runSwaps,
        },
        state,
        {},
        Date.parse("2026-03-09T08:00:00Z")
      ).state;
    const today = carry([{ runDayId: "thu", templateId: "easy_30" }]);
    expect(today.runDays[1]).toMatchObject({
      id: "thu",
      templateId: "easy_30",
      userOverride: "easy_30",
    });
    const back = send("undoCarriedRun", today, "2026-03-09T09:00:00Z");
    expect(back.runDays).toEqual([monday, hard]);
    // Never into a race.
    const raced = carry([{ runDayId: "thu", templateId: "race_10k" }]);
    expect(raced.runDays[1]).toEqual(hard);
  });

  it("moves a leg session off the Monday when the phone lets the lifts move", () => {
    const lift = (dayName, movementCategory) => ({
      dayName,
      completed: false,
      exercises: [{ exerciseId: dayName, movementCategory }],
    });
    const workouts = [
      lift("Lower", "knee_dominant"),
      lift("Upper", "horizontal_push"),
    ];
    const state = { ...rolled(), workouts };
    const profile = {
      weekSchedule: [
        { day: 1, type: "lift" },
        { day: 4, type: "lift" },
        { day: 0, type: "run" },
      ],
    };
    const carry = (over) =>
      apply(
        {
          kind: "carryRunToMonday",
          commandId: CMD,
          runDayId: "long",
          timeZone: "Europe/London",
          ...over,
        },
        state,
        profile,
        Date.parse("2026-03-09T08:00:00Z")
      ).state;
    const names = (next) => next.workouts.map((day) => day.dayName);
    expect(names(carry({}))).toEqual(["Lower", "Upper"]);
    expect(names(carry({ movesLifts: false }))).toEqual(["Lower", "Upper"]);
    const today = carry({ movesLifts: true });
    expect(names(today)).toEqual(["Upper", "Lower"]);
    const undo = (over) =>
      apply(
        {
          kind: "undoCarriedRun",
          commandId: CMD,
          runDayId: "long",
          timeZone: "Europe/London",
          ...over,
        },
        today,
        profile,
        Date.parse("2026-03-09T09:00:00Z")
      ).state;
    const back = undo({ movesLifts: true });
    expect(back.workouts).toMatchObject(workouts);
    expect("placeBeforeRace" in back.workouts[0]).toBe(false);
    // Not under a lift open on the phone, which says nothing of them.
    expect(names(undo({}))).toEqual(["Upper", "Lower"]);
    expectHttps(() => undo({ movesLifts: "yes" }), "invalid-argument");
    expectHttps(() => carry({ movesLifts: "yes" }), "invalid-argument");
  });

  it("is Monday only: refused from Tuesday, and the run can't move on", () => {
    expectHttps(
      () => send("carryRunToMonday", rolled(), "2026-03-10T08:00:00Z"),
      "failed-precondition"
    );
    const today = send("carryRunToMonday", rolled(), "2026-03-09T08:00:00Z");
    expectHttps(
      () =>
        apply(
          {
            kind: "moveRunDay",
            commandId: CMD,
            runDayId: "long",
            targetDayIndex: 3,
          },
          today
        ),
      "failed-precondition"
    );
  });

  it("carries only the run's id and the zone", () => {
    for (const kind of ["carryRunToMonday", "undoCarriedRun"]) {
      expectRejected({ kind, commandId: CMD_ID });
      expectRejected({
        kind,
        commandId: CMD_ID,
        runDayId: "long",
        date: "2026-03-09",
      });
      expectRejected({
        kind,
        commandId: CMD_ID,
        runDayId: "long",
        timeZone: "Mars",
      });
    }
  });
});

describe("moveRunDay (RUN-RESCHEDULE-01)", () => {
  const SCHEDULE = [
    { day: 0, type: "rest" },
    { day: 1, type: "lift" },
    { day: 2, type: "run" },
    { day: 3, type: "both" },
    { day: 4, type: "rest" },
  ];

  function weekState(extra = {}) {
    const s = baseState();
    s.runDays = [
      {
        id: "run-1",
        dayIndex: 2,
        date: "2026-03-03",
        weekKey: "2026-03-01",
        templateId: "tempo_20",
        type: "tempo",
        status: "planned",
        completed: false,
        ...extra,
      },
      {
        id: "run-2",
        dayIndex: 4,
        date: "2026-03-05",
        weekKey: "2026-03-01",
        templateId: "easy_30",
        type: "easy",
        status: "planned",
        completed: false,
      },
    ];
    return s;
  }

  const move = (targetDayIndex, runDayId = "run-1") => ({
    kind: "moveRunDay",
    commandId: CMD,
    runDayId,
    targetDayIndex,
  });

  it("moves the run and DERIVES the date from the week anchor", () => {
    const { state } = apply(move(1), weekState(), { weekSchedule: SCHEDULE });
    expect(state.runDays[0].dayIndex).toBe(1);
    // The date is computed server-side, not sent — Monday of that week.
    expect(state.runDays[0].date).toBe("2026-03-02");
    expect(state.runDays[0].movedFromDate).toBe("2026-03-03");
    expect(state.runDays[0].movedToDate).toBe("2026-03-02");
    // A hard run onto a lift day clashes truthfully.
    expect(state.runDays[0].clashesWithLift).toBe(true);
    // Identity survives — this is a move, not a rebuild.
    expect(state.runDays[0].id).toBe("run-1");
    expect(state.runDays[0].templateId).toBe("tempo_20");
    expect(state.runDays[0].status).toBe("planned");
  });

  it("snapping back to the origin DELETES the move markers", () => {
    const moved = weekState({
      dayIndex: 3,
      date: "2026-03-04",
      movedFromDate: "2026-03-03",
      movedToDate: "2026-03-04",
    });
    const { state } = apply(move(2), moved, { weekSchedule: SCHEDULE });
    expect(state.runDays[0].date).toBe("2026-03-03");
    // Deleted, not undefined — Firestore rejects undefined, and a stale
    // marker would read as "this run was moved" forever.
    expect("movedFromDate" in state.runDays[0]).toBe(false);
    expect("movedToDate" in state.runDays[0]).toBe(false);
  });

  it("refuses to double-book a day", () => {
    // run-2 already sits on day 4.
    expectHttps(
      () => apply(move(4), weekState(), { weekSchedule: SCHEDULE }),
      "failed-precondition"
    );
  });

  it("swaps with the run named on that day (D4)", () => {
    const now = Date.parse("2026-03-02T12:00:00Z");
    const swap = { ...move(4), swapWithId: "run-2" };
    const profile = { weekSchedule: SCHEDULE };
    const { state } = apply(swap, weekState(), profile, now);
    expect(
      state.runDays.map((rd) => [rd.id, rd.date, rd.movedFromDate, rd.status])
    ).toEqual([
      ["run-1", "2026-03-05", "2026-03-03", "planned"],
      ["run-2", "2026-03-03", "2026-03-05", "planned"],
    ]);
    const refused = (command, s) =>
      expectHttps(() => apply(command, s, profile, now), "failed-precondition");
    // Another run has the day now, or none has.
    refused({ ...swap, swapWithId: "run-9" }, weekState());
    refused({ ...move(1), swapWithId: "run-2" }, weekState());
    // Done, by its status or by hand, or a race.
    for (const extra of [
      { status: "completed_exact" },
      { type: "race" },
      { carried: { from: "2026-03-01" } },
    ]) {
      const s = weekState();
      Object.assign(s.runDays[1], extra);
      refused(swap, s);
    }
    refused(swap, {
      ...weekState(),
      manualCompletions: { "run-2": { completedAt: 1 } },
    });
    // The other run would land on a day gone by.
    expectHttps(
      () =>
        apply(swap, weekState(), profile, Date.parse("2026-03-04T12:00:00Z")),
      "failed-precondition"
    );
  });

  it("allows a move when the same weekday is occupied only in an older week", () => {
    const s = weekState();
    s.runDays[1].date = "2026-02-26";
    s.runDays[1].weekKey = "2026-02-23";
    const { state } = apply(move(4), s, { weekSchedule: SCHEDULE });
    expect(state.runDays[0].date).toBe("2026-03-05");
    expect(state.runDays[1]).toEqual(s.runDays[1]);
  });

  it("retains the same-week occupancy guard for undated legacy rows", () => {
    const s = weekState();
    delete s.runDays[1].date;
    expectHttps(
      () => apply(move(4), s, { weekSchedule: SCHEDULE }),
      "failed-precondition"
    );
  });

  it("is a no-op when the run is already on that day", () => {
    const { state } = apply(move(2), weekState(), { weekSchedule: SCHEDULE });
    expect(state.runDays[0].date).toBe("2026-03-03");
    expect(state.runDays[0].dayIndex).toBe(2);
  });

  it("RUN-RACE-GUARD-01: a race cannot be moved", () => {
    for (const raceShape of [{ type: "race" }, { templateId: "10k_race" }]) {
      expectHttps(
        () => apply(move(1), weekState(raceShape), { weekSchedule: SCHEDULE }),
        "failed-precondition"
      );
    }
  });

  it("refuses a non-planned run", () => {
    for (const status of ["skipped", "completed_exact", "race_no_show"]) {
      expectHttps(
        () => apply(move(1), weekState({ status }), { weekSchedule: SCHEDULE }),
        "failed-precondition"
      );
    }
  });

  it("refuses a run with no week anchor", () => {
    expectHttps(
      () =>
        apply(move(1), weekState({ weekKey: undefined }), {
          weekSchedule: SCHEDULE,
        }),
      "failed-precondition"
    );
  });

  it("rejects an unknown runDayId", () => {
    expectHttps(
      () => apply(move(1, "nope"), weekState(), { weekSchedule: SCHEDULE }),
      "failed-precondition"
    );
  });

  it("an out-of-week target day is rejected by the VALIDATOR", () => {
    expectRejected({
      kind: "moveRunDay",
      commandId: CMD_ID,
      runDayId: "run-1",
      targetDayIndex: 7,
    });
  });

  it("accepts a bounded review precondition and rejects unknown or malformed evidence fields", () => {
    const expected = {
      sourceSignature: "source",
      todayKey: "2026-03-03",
      completionEvidence: "[]",
    };
    expect(
      assertClientProgramCommand({ ...move(6), expected }).expected
    ).toEqual(expected);
    expectRejected({ ...move(6), expected: { ...expected, snapshot: {} } });
    expectRejected({
      ...move(6),
      expected: { ...expected, todayKey: "2026-02-31" },
    });
    expectRejected({
      ...move(6),
      expected: { ...expected, completionEvidence: "x".repeat(64001) },
    });
  });

  it("refuses a manually completed or legacy-completed slot even when stored status is planned", () => {
    const manuallyDone = weekState();
    manuallyDone.manualCompletions = { "run-1": { completedAt: NOW } };
    expectHttps(() => apply(move(1), manuallyDone), "failed-precondition");
    expectHttps(
      () => apply(move(1), weekState({ completed: true })),
      "failed-precondition"
    );
  });

  it("rejects past destinations using the server's saved timezone, including old commands replayed later", () => {
    const state = weekState();
    const command = move(1);
    // Monday is already over at this instant in Tokyo, while still Monday in UTC.
    expectHttps(
      () =>
        applyProgramCommand({
          state,
          profile: { timezone: "Asia/Tokyo" },
          command,
          now: Date.parse("2026-03-02T20:00:00Z"),
        }),
      "failed-precondition"
    );
    expect(() =>
      applyProgramCommand({
        state,
        profile: { timezone: "UTC" },
        command,
        now: Date.parse("2026-03-02T20:00:00Z"),
      })
    ).not.toThrow();
  });

  it("reads today in the device's own zone, whatever the profile saved", () => {
    const state = weekState();
    // Still Monday in Los Angeles; already Tuesday in Tokyo, the zone the
    // profile saved before this person travelled.
    const now = Date.parse("2026-03-02T20:00:00Z");
    const profile = { timezone: "Asia/Tokyo" };
    const command = { ...move(1), timeZone: "America/Los_Angeles" };
    expect(
      applyProgramCommand({ state, profile, command, now }).state.runDays[0]
        .date
    ).toBe("2026-03-02");
    const { runMoveSourceSignature } = require("../lib/runReschedule");
    const expected = {
      sourceSignature: runMoveSourceSignature(state.runDays[0]),
      todayKey: "2026-03-02",
      completionEvidence: "[]",
    };
    expect(
      applyProgramCommand({
        state,
        profile,
        command: { ...command, expected },
        now,
      }).state.runDays[0].date
    ).toBe("2026-03-02");
  });

  it("never refuses a move onto today for want of a saved zone", () => {
    // 20:00 on Monday in Los Angeles is Tuesday in UTC. The older move
    // sheet sends no zone, and the profile has none saved.
    const now = Date.parse("2026-03-03T04:00:00Z");
    expect(
      applyProgramCommand({
        state: weekState(),
        profile: {},
        command: move(1),
        now,
      }).state.runDays[0].date
    ).toBe("2026-03-02");
    // A date gone everywhere is still refused.
    const late = Date.parse("2026-03-03T13:00:00Z");
    expectHttps(
      () =>
        applyProgramCommand({
          state: weekState(),
          profile: {},
          command: move(1),
          now: late,
        }),
      "failed-precondition"
    );
  });

  it("says the day changed, not that the plan did, when a review outlives its day", () => {
    const { runMoveSourceSignature } = require("../lib/runReschedule");
    const state = weekState();
    const expected = {
      sourceSignature: runMoveSourceSignature(state.runDays[0]),
      todayKey: "2026-03-02",
      completionEvidence: "[]",
    };
    const thrown = expectHttps(
      () =>
        applyProgramCommand({
          state,
          profile: {},
          command: { ...move(6), timeZone: "UTC", expected },
          now: Date.parse("2026-03-03T00:30:00Z"),
        }),
      "failed-precondition"
    );
    expect(thrown.message).toMatch(/day changed/i);
    expect(thrown.message).not.toMatch(/plan changed/i);
  });

  it("allows an older review that sent no zone a day either side of the saved one", () => {
    const { runMoveSourceSignature } = require("../lib/runReschedule");
    const state = weekState();
    const at = (todayKey) => ({
      ...move(6),
      expected: {
        sourceSignature: runMoveSourceSignature(state.runDays[0]),
        todayKey,
        completionEvidence: "[]",
      },
    });
    const now = Date.parse("2026-03-02T20:00:00Z");
    const profile = { timezone: "Asia/Tokyo" };
    expect(
      applyProgramCommand({ state, profile, command: at("2026-03-02"), now })
        .state.runDays[0].date
    ).toBe("2026-03-07");
    expectHttps(
      () =>
        applyProgramCommand({ state, profile, command: at("2026-03-01"), now }),
      "failed-precondition"
    );
  });

  it("accepts only a real IANA zone", () => {
    expect(
      assertClientProgramCommand({ ...move(6), timeZone: "Europe/London" })
        .timeZone
    ).toBe("Europe/London");
    expectRejected({ ...move(6), timeZone: "Not/AZone" });
    expectRejected({ ...move(6), timeZone: 60 });
    expectRejected({ ...move(6), timeZone: "x".repeat(65) });
  });

  it("rejects a destination after this week's race", () => {
    const state = weekState();
    state.runDays.push({
      id: "race",
      weekKey: "2026-03-01",
      date: "2026-03-06",
      dayIndex: 5,
      type: "race",
      templateId: "10k_race",
      status: "planned",
    });
    expectHttps(() => apply(move(6), state), "failed-precondition");
  });

  it("rejects a changed prescription or review day against the live source", () => {
    const { runMoveSourceSignature } = require("../lib/runReschedule");
    const state = weekState();
    const expected = {
      sourceSignature: runMoveSourceSignature(state.runDays[0]),
      todayKey: "2026-03-02",
      completionEvidence: "[]",
    };
    const command = { ...move(6), timeZone: "UTC", expected };
    const execute = (nextState, now = Date.parse("2026-03-02T12:00:00Z")) =>
      applyProgramCommand({
        state: nextState,
        profile: { timezone: "UTC" },
        command,
        now,
      });
    expect(execute(state).state.runDays[0].date).toBe("2026-03-07");
    expectHttps(
      () => execute(weekState({ userOverride: "easy_30" })),
      "failed-precondition"
    );
    expectHttps(
      () => execute(state, Date.parse("2026-03-03T00:00:00Z")),
      "failed-precondition"
    );
  });
});

describe("skipRecoveryEarly (P6 — the atomicity fix)", () => {
  const CMD_SRE = { kind: "skipRecoveryEarly", commandId: CMD };

  function recoveringState(runPlanExtra = {}) {
    const s = baseState();
    s.runPlan = {
      mode: "race_prep",
      phase: "recovery",
      recoveryEndDate: "2026-04-01",
      ...runPlanExtra,
    };
    return s;
  }

  const RACE = { distance: "marathon", targetDate: "2026-03-15" };
  const NEWER = { distance: "10k", targetDate: "2026-09-01" };

  it("rejects when the user is not in recovery", () => {
    expectHttps(() => apply(CMD_SRE, baseState()), "failed-precondition");
    const notRecovering = baseState();
    notRecovering.runPlan = { mode: "race_prep", phase: "build" };
    expectHttps(() => apply(CMD_SRE, notRecovering), "failed-precondition");
  });

  it("race done, no successor: freeform, plan dropped, raceGoal CLEARED", () => {
    const { state, effects } = apply(
      CMD_SRE,
      recoveringState({ raceGoal: RACE }),
      { raceGoal: RACE }
    );
    // runPlan deleted, not undefined — Firestore rejects undefined.
    expect("runPlan" in state).toBe(false);
    expect(state.runDays).toEqual([]);
    // BOTH halves of the materialization, in one transaction. The client used
    // to issue these as two independent writes.
    expect(effects.profile).toEqual({ raceGoal: null, runMode: "freeform" });
  });

  it("newer race set during recovery: stays race_prep, keeps the successor", () => {
    const { state, effects } = apply(
      CMD_SRE,
      recoveringState({ raceGoal: RACE }),
      { raceGoal: NEWER }
    );
    expect(effects.profile.runMode).toBe("race_prep");
    // The successor must NOT be cleared — that is the whole back-to-back case.
    expect(effects.profile.raceGoal).toBeUndefined();
    // Only the recovery markers go; the plan itself survives.
    expect(state.runPlan.mode).toBe("race_prep");
    expect("phase" in state.runPlan).toBe(false);
    expect("recoveryEndDate" in state.runPlan).toBe(false);
    expect(state.runPlan.raceGoal).toEqual(RACE);
  });

  it("a goal with no race date waiting on the recovery keeps its plan (Eng3 call 3)", () => {
    const waiting = recoveringState({
      mode: "rolling",
      rollingGoal: "build_10k",
      currentWeek: 0,
      rollingWeekKey: "2026-03-23",
      recoveryRace: RACE,
    });
    const { state, effects } = apply(CMD_SRE, waiting, {});
    expect(state.runPlan).toEqual({
      mode: "rolling",
      rollingGoal: "build_10k",
      currentWeek: 0,
      rollingWeekKey: "2026-03-23",
      recoveryRace: RACE,
    });
    expect(state.runDays).toEqual(waiting.runDays);
    expect(effects.profile.runMode).toBe("freeform");
  });

  it("the exit is decided from SERVER state, not from anything the client sent", () => {
    // Same command, same programState, two different profiles — two different
    // outcomes. The command carries no payload at all, so a client that still
    // believes it has a race cannot talk the server into preserving one.
    const withNewer = apply(CMD_SRE, recoveringState({ raceGoal: RACE }), {
      raceGoal: NEWER,
    });
    const withNone = apply(CMD_SRE, recoveringState({ raceGoal: RACE }), {});
    expect(withNewer.effects.profile.runMode).toBe("race_prep");
    expect(withNone.effects.profile.runMode).toBe("freeform");
  });

  it("falls back to the profile's race when runPlan carries no mirror", () => {
    const { effects } = apply(CMD_SRE, recoveringState(), { raceGoal: RACE });
    expect(effects.profile).toEqual({ raceGoal: null, runMode: "freeform" });
  });
});

describe("restoreWorkoutDay + dismissFellBehindPrompt (P6)", () => {
  function skippedState() {
    const s = baseState();
    s.workouts[0].skipped = true;
    return s;
  }

  const restoreCmd = {
    kind: "restoreWorkoutDay",
    commandId: CMD,
    dayIndex: 0,
    expectedWeekNumber: 5,
    expectedDaySignature: PUSH_SIG,
  };

  it("clears `skipped` on a skipped day", () => {
    const { state } = apply(restoreCmd, skippedState());
    expect(state.workouts[0].skipped).toBe(false);
    // Nothing else moves — no completion, no stats side effect.
    expect(state.workouts[0].completed).toBe(false);
    expect(state.workouts[0].exercises).toHaveLength(2);
  });

  it("REFUSES to reopen a completed day", () => {
    // The load-bearing guard: a completed day returning to plannable would
    // double-count on every consumer that reads `completed`.
    const s = skippedState();
    s.workouts[0].completed = true;
    expectHttps(() => apply(restoreCmd, s), "failed-precondition");
  });

  it("is an idempotent no-op on a day that is not skipped", () => {
    const { state } = apply(restoreCmd, baseState());
    expect(state.workouts[0].skipped).toBe(false);
  });

  it("enforces the day precondition like every other day command", () => {
    expectHttps(
      () =>
        apply(
          { ...restoreCmd, expectedDaySignature: "Push|stale" },
          skippedState()
        ),
      "failed-precondition"
    );
  });

  it("dismissFellBehindPrompt DELETES the key rather than nulling it", () => {
    const s = baseState();
    s.pendingFellBehindPrompt = { weekKey: "2026-03-01", ran: 1, target: 3 };
    const { state } = apply(
      { kind: "dismissFellBehindPrompt", commandId: CMD },
      s
    );
    // Firestore rejects undefined, and readers test for absence.
    expect("pendingFellBehindPrompt" in state).toBe(false);
  });

  it("dismissFellBehindPrompt on an absent prompt is a no-op", () => {
    const { state } = apply(
      { kind: "dismissFellBehindPrompt", commandId: CMD },
      baseState()
    );
    expect(state.pendingFellBehindPrompt).toBeUndefined();
  });

  it("endTrainingBlockKeepingFocus removes the block and KEEPS primaryGoal", () => {
    const s = baseState();
    s.trainingBlock = {
      id: "blk1",
      owned: true,
      focus: "strength",
      pace: "standard",
      durationWeeks: 8,
      startDate: "2026-03-02",
      goalBefore: "hypertrophy",
    };
    s.primaryGoal = "strength";
    const { state } = apply(
      { kind: "endTrainingBlockKeepingFocus", commandId: CMD },
      s
    );
    expect("trainingBlock" in state).toBe(false);
    // Keeping the focus IS the outcome — this must NOT revert to goalBefore,
    // which is what releaseTrainingBlock does instead.
    expect(state.primaryGoal).toBe("strength");
    // The prescription the block left behind is untouched.
    expect(state.workouts[0].exercises[0].reps).toBe(8);
  });

  it("endTrainingBlockKeepingFocus makes the block's focus the person's own (H22)", () => {
    // The standing focus lives on the profile, and a Lift plan save builds
    // from it (`savedLiftPlan`). Left at the focus from before the block,
    // the next save, even one that only changed the kit, wrote that focus
    // back over the one the person chose to keep.
    const s = baseState();
    s.trainingBlock = {
      id: "blk1",
      owned: true,
      focus: "strength",
      pace: "standard",
      durationWeeks: 8,
      startDate: "2026-03-02",
      goalBefore: "hypertrophy",
    };
    s.primaryGoal = "strength";
    const { state, effects } = apply(
      { kind: "endTrainingBlockKeepingFocus", commandId: CMD },
      s,
      { primaryGoal: "hypertrophy" }
    );
    expect(effects).toEqual({ profile: { primaryGoal: "strength" } });
    expect(state.primaryGoal).toBe("strength");
  });

  it("endTrainingBlockKeepingFocus writes no focus it cannot read", () => {
    // The block is stored state; a focus that is not one of the plan's
    // goals is not copied onto the profile.
    const s = baseState();
    s.trainingBlock = { id: "blk1", owned: true, focus: "zumba" };
    const { effects } = apply(
      { kind: "endTrainingBlockKeepingFocus", commandId: CMD },
      s
    );
    expect(effects).toEqual({});
  });

  it("endTrainingBlockKeepingFocus rejects when there is no block", () => {
    expectHttps(
      () =>
        apply(
          { kind: "endTrainingBlockKeepingFocus", commandId: CMD },
          baseState()
        ),
      "failed-precondition"
    );
  });

  it("dismissFellBehindPrompt leaves the rest of the plan alone", () => {
    const s = baseState();
    s.pendingFellBehindPrompt = { weekKey: "2026-03-01" };
    const { state } = apply(
      { kind: "dismissFellBehindPrompt", commandId: CMD },
      s
    );
    expect(state.workouts).toHaveLength(baseState().workouts.length);
    expect(state.runDays).toHaveLength(2);
    expect(state.weekNumber).toBe(5);
  });
});

describe("run-day commands", () => {
  it("setManualRunCompletion marks a planned run complete via the map", () => {
    const { state } = apply({
      kind: "setManualRunCompletion",
      commandId: CMD,
      runDayId: "run-1",
      completed: true,
    });
    expect(state.manualCompletions["run-1"]).toEqual({ completedAt: NOW });
    expect(state.runDays[0].status).toBe("planned");
  });

  it("setManualRunCompletion keeps the run a mark is paired with (Eng2 call 2)", () => {
    const { state } = apply({
      kind: "setManualRunCompletion",
      commandId: CMD,
      runDayId: "run-1",
      completed: true,
      savedRunId: "saved-run-1",
    });
    expect(state.manualCompletions["run-1"]).toEqual({
      completedAt: NOW,
      savedRunId: "saved-run-1",
    });
  });

  it('setManualRunCompletion keeps the answer to "Did you run all of it?"', () => {
    const { state } = apply({
      kind: "setManualRunCompletion",
      commandId: CMD,
      runDayId: "run-1",
      completed: true,
      ranAll: "some",
    });
    expect(state.manualCompletions["run-1"]).toEqual({
      completedAt: NOW,
      ranAll: "some",
    });
  });

  it("setManualRunCompletion two-steps a skipped run back to planned first", () => {
    const { state } = apply({
      kind: "setManualRunCompletion",
      commandId: CMD,
      runDayId: "run-2",
      completed: true,
    });
    expect(state.runDays[1].status).toBe("planned");
    expect(state.runDays[1].completed).toBe(false);
    expect(state.manualCompletions["run-2"]).toEqual({ completedAt: NOW });
  });

  it("setManualRunCompletion completed:false removes an existing map key", () => {
    const seeded = baseState();
    seeded.manualCompletions = { "run-1": { completedAt: 1 } };
    const { state } = apply(
      {
        kind: "setManualRunCompletion",
        commandId: CMD,
        runDayId: "run-1",
        completed: false,
      },
      seeded
    );
    expect(state.manualCompletions["run-1"]).toBeUndefined();
  });

  it("setManualRunCompletion completed:false on an absent key is a no-op", () => {
    const { state } = apply({
      kind: "setManualRunCompletion",
      commandId: CMD,
      runDayId: "run-1",
      completed: false,
    });
    expect(state.manualCompletions).toEqual({});
  });

  it("setManualRunCompletion rejects an unknown runDayId", () => {
    expectHttps(
      () =>
        apply({
          kind: "setManualRunCompletion",
          commandId: CMD,
          runDayId: "nope",
          completed: true,
        }),
      "failed-precondition"
    );
  });

  it("transitionRunDay skips a planned run", () => {
    const { state } = apply({
      kind: "transitionRunDay",
      commandId: CMD,
      runDayId: "run-1",
      to: "skipped",
    });
    expect(state.runDays[0].status).toBe("skipped");
  });

  it("transitionRunDay rejects an illegal transition (skipped -> skipped)", () => {
    expectHttps(
      () =>
        apply({
          kind: "transitionRunDay",
          commandId: CMD,
          runDayId: "run-2",
          to: "skipped",
        }),
      "failed-precondition"
    );
  });

  it("overrideRunDay swaps templateId + userOverride on an editable run", () => {
    const { state } = apply({
      kind: "overrideRunDay",
      commandId: CMD,
      runDayId: "run-1",
      templateId: "hills_8x60s",
    });
    expect(state.runDays[0].templateId).toBe("hills_8x60s");
    expect(state.runDays[0].userOverride).toBe("hills_8x60s");
  });

  it("overrideRunDay rejects an unknown templateId not in RUN_TEMPLATES", () => {
    expectHttps(
      () =>
        apply({
          kind: "overrideRunDay",
          commandId: CMD,
          runDayId: "run-1",
          templateId: "nonsense_template",
        }),
      "invalid-argument"
    );
  });

  it("overrideRunDay rejects a non-editable (skipped) run", () => {
    expectHttps(
      () =>
        apply({
          kind: "overrideRunDay",
          commandId: CMD,
          runDayId: "run-2",
          templateId: "hills_8x60s",
        }),
      "failed-precondition"
    );
  });

  // ── SESSION-RESTORE-01 — the restore half of transitionRunDay ──────────

  it("transitionRunDay restores a skipped run to planned", () => {
    const { state } = apply({
      kind: "transitionRunDay",
      commandId: CMD,
      runDayId: "run-2",
      to: "planned",
    });
    expect(state.runDays[1].status).toBe("planned");
    // A restore is a pure status reversal — never a completion.
    expect(state.manualCompletions["run-2"]).toBeUndefined();
    // Identity survives.
    expect(state.runDays[1].id).toBe("run-2");
    expect(state.runDays[1].templateId).toBe("tempo_20");
  });

  it("transitionRunDay resets the legacy `completed` mirror on restore", () => {
    // The inconsistency has to be SEEDED to prove anything: a fixture that
    // already reads `completed: false` passes with the mirror deleted, which
    // is how the first version of this test was worthless.
    //
    // It is reachable, too. The client aligns status↔completed during
    // read-migration ("status wins"), but `normalizeForReducer` deliberately
    // does NOT migrate, so a legacy doc reaches the reducer with the pair
    // still disagreeing. Without the mirror the restore would produce
    // `status: "planned", completed: true` — a slot that reads planned in
    // the week rail and completed to anything asking the legacy field.
    const seeded = baseState();
    seeded.runDays[1].completed = true;
    const { state } = apply(
      {
        kind: "transitionRunDay",
        commandId: CMD,
        runDayId: "run-2",
        to: "planned",
      },
      seeded
    );
    expect(state.runDays[1].status).toBe("planned");
    expect(state.runDays[1].completed).toBe(false);
  });

  it("transitionRunDay restores a race_no_show run to planned", () => {
    const seeded = baseState();
    seeded.runDays[1].status = "race_no_show";
    const { state } = apply(
      {
        kind: "transitionRunDay",
        commandId: CMD,
        runDayId: "run-2",
        to: "planned",
      },
      seeded
    );
    expect(state.runDays[1].status).toBe("planned");
  });

  it("transitionRunDay refuses to reopen a completed run", () => {
    const seeded = baseState();
    seeded.runDays[0].status = "completed_exact";
    seeded.runDays[0].completed = true;
    expectHttps(
      () =>
        apply(
          {
            kind: "transitionRunDay",
            commandId: CMD,
            runDayId: "run-1",
            to: "planned",
          },
          seeded
        ),
      "failed-precondition"
    );
  });

  // ── RUN-RACE-GUARD-01 — a race's identity is immutable ────────────────
  //
  // These pin the guard the SERVER was missing while both client writers
  // enforced it. Each runs twice: once against `type: "race"` (the
  // load-bearing signal) and once against a race templateId with no type
  // (the legacy shape), because those are two independent code paths in
  // `isRaceRunDay` and a guard that only catches one is not a guard.

  function raceState(shape) {
    const seeded = baseState();
    seeded.runDays[0] =
      shape === "type"
        ? { ...seeded.runDays[0], type: "race", templateId: "easy_30" }
        : {
            ...seeded.runDays[0],
            templateId: "marathon_race",
            type: undefined,
          };
    return seeded;
  }

  for (const shape of ["type", "templateId"]) {
    it(`setManualRunCompletion refuses to tick a race complete (by ${shape})`, () => {
      expectHttps(
        () =>
          apply(
            {
              kind: "setManualRunCompletion",
              commandId: CMD,
              runDayId: "run-1",
              completed: true,
            },
            raceState(shape)
          ),
        "failed-precondition"
      );
    });

    it(`overrideRunDay refuses to swap a race's template (by ${shape})`, () => {
      expectHttps(
        () =>
          apply(
            {
              kind: "overrideRunDay",
              commandId: CMD,
              runDayId: "run-1",
              templateId: "easy_30",
            },
            raceState(shape)
          ),
        "failed-precondition"
      );
    });
  }

  it("overrideRunDay refuses to swap an ordinary run into a race template", () => {
    const { RACE_TEMPLATE_IDS } = require("../lib/raceTemplateIds");
    for (const templateId of RACE_TEMPLATE_IDS) {
      expectHttps(
        () =>
          apply(
            {
              kind: "overrideRunDay",
              commandId: CMD,
              runDayId: "run-1",
              templateId,
            },
            baseState()
          ),
        "failed-precondition"
      );
    }
  });

  it("UNMARKING a race is still allowed — it is the repair path", () => {
    // A slot ticked before the guard existed must be un-tickable, or the
    // guard strands exactly the documents it was added to protect.
    const seeded = raceState("type");
    seeded.manualCompletions = { "run-1": { completedAt: 1 } };
    const { state } = apply(
      {
        kind: "setManualRunCompletion",
        commandId: CMD,
        runDayId: "run-1",
        completed: false,
      },
      seeded
    );
    expect(state.manualCompletions["run-1"]).toBeUndefined();
  });

  it("a non-race run is unaffected by the race guard", () => {
    const { state } = apply({
      kind: "setManualRunCompletion",
      commandId: CMD,
      runDayId: "run-1",
      completed: true,
    });
    expect(state.manualCompletions["run-1"]).toEqual({ completedAt: NOW });
  });
});

describe("completeWorkoutDay (effect — calorie mirror pinned by cross-test)", () => {
  // Dedicated state: Push day with categorised exercises + a run/override to
  // prove isolation.
  function completeState() {
    const s = baseState();
    s.nextWorkoutOverride = 0;
    s.workouts[0].exercises = [
      {
        name: "Bench",
        exerciseId: "bench-press",
        instanceId: "inst-a",
        movementCategory: "horizontal_push",
        sets: 3,
        reps: 8,
        weight: 100,
      },
      {
        name: "Row",
        exerciseId: "cable-row",
        instanceId: "inst-b",
        movementCategory: "horizontal_pull",
        sets: 3,
        reps: 10,
        weight: 60,
      },
    ];
    return s;
  }

  const completion = {
    completionId: "sess_abcdef01",
    durationMinutes: 45,
    setLogs: [
      [
        { weight: 100, reps: 8, completed: true },
        { weight: 100, reps: 8, completed: true },
        { weight: 100, reps: 7, completed: false },
      ],
      [{ weight: 60, reps: 10, completed: true }],
    ],
  };

  function run(profile, extra) {
    return applyProgramCommand({
      state: completeState(),
      profile: profile || {},
      command: {
        kind: "completeWorkoutDay",
        commandId: CMD,
        ...dayPre(),
        completion: { ...completion, ...(extra || {}) },
      },
      now: Date.parse("2026-07-13T02:30:00Z"),
    });
  }

  it("marks the day complete, forces skipped:false, clears a matching override", () => {
    const { state } = run();
    expect(state.workouts[0].completed).toBe(true);
    expect(state.workouts[0].skipped).toBe(false);
    expect(state.workouts[1].completed).toBe(false); // other day untouched
    expect("nextWorkoutOverride" in state).toBe(false); // cleared (was 0)
  });

  it("builds the workout record from completed set logs", () => {
    const { effects } = run({ weightKg: 80 });
    const w = effects.workout;
    expect(w.exercises).toHaveLength(2);
    expect(w.exercises[0]).toEqual({
      exerciseId: "bench-press",
      exerciseName: "Bench",
      category: "horizontal_push",
      caloriesBurned: 0,
      // D2: the per-set record now carries how the set was performed and the
      // PRESCRIPTION it was performed against, via the projection shared with
      // the client (functions/lib/workoutSetRecord.js, pinned by
      // workoutSetRecord.cross.test.ts).
      sets: [
        {
          setNumber: 1,
          reps: 8,
          weightKg: 100,
          type: "working",
          plannedReps: 8,
          plannedWeightKg: 100,
        },
        {
          setNumber: 2,
          reps: 8,
          weightKg: 100,
          type: "working",
          plannedReps: 8,
          plannedWeightKg: 100,
        },
      ],
    });
    expect(w.exercises[1].sets).toEqual([
      {
        setNumber: 1,
        reps: 10,
        weightKg: 60,
        type: "working",
        plannedReps: 10,
        plannedWeightKg: 60,
      },
    ]);
  });

  it("computes totalCalories via the mirrored calorie engine", () => {
    // tonnage 2200, 3 sets, 45 min, 80kg → MET 3.5 → round(45*80*3.5/60) = 210
    const { effects } = run({ weightKg: 80 });
    expect(effects.workout.totalCalories).toBe(210);
    expect(effects.workout.durationMinutes).toBe(45);
  });

  it("saves 0 calories when bodyweight is missing", () => {
    const { effects } = run({});
    expect(effects.workout.totalCalories).toBe(0);
  });

  it("stamps the date in the user's timezone (not server UTC)", () => {
    // 02:30 UTC on 2026-07-13 is 22:30 on 2026-07-12 in New York (EDT).
    expect(run({ timezone: "America/New_York" }).effects.workout.date).toBe(
      "2026-07-12"
    );
    expect(run({}).effects.workout.date).toBe("2026-07-13"); // UTC fallback
  });

  it("sets notes/source/completionId and omits createdAt (callable injects it)", () => {
    const w = run({ weightKg: 80 }).effects.workout;
    expect(w.notes).toBe("Push — Programme Week 5");
    expect(w.source).toBe("programme");
    expect(w.completionId).toBe("sess_abcdef01");
    expect("createdAt" in w).toBe(false);
    expect("sessionVariant" in w).toBe(false);
  });

  it("carries sessionVariant when provided", () => {
    const w = run({}, { sessionVariant: "express30" }).effects.workout;
    expect(w.sessionVariant).toBe("express30");
  });

  it("falls back to planned data when a set log is absent", () => {
    const w = run({}, { setLogs: [] }).effects.workout;
    // no logs → planned: bench 3 sets @ reps 8 / weight 100. D2: the
    // synthesised rows are typed "working" and carry actual === planned,
    // since there is no execution to distinguish them from.
    const planned = {
      reps: 8,
      weightKg: 100,
      type: "working",
      plannedReps: 8,
      plannedWeightKg: 100,
    };
    expect(w.exercises[0].sets).toEqual([
      { setNumber: 1, ...planned },
      { setNumber: 2, ...planned },
      { setNumber: 3, ...planned },
    ]);
  });

  it("does not mutate the input state", () => {
    const input = completeState();
    applyProgramCommand({
      state: input,
      profile: { weightKg: 80 },
      command: {
        kind: "completeWorkoutDay",
        commandId: CMD,
        ...dayPre(),
        completion,
      },
      now: Date.parse("2026-07-13T02:30:00Z"),
    });
    expect(input.workouts[0].completed).toBe(false);
  });

  /**
   * `totalVolume` on the effect.
   *
   * #2041 fixed the CLIENT writer, which was the only reachable one: no
   * client constructs `kind: "completeWorkoutDay"`, so this reducer's
   * workout effect is currently written by nothing but these tests. That
   * is the reason to pin it rather than a reason to skip it — the whole
   * point of the mirror is that the boundary moves, and a mirror missing
   * the field would restore the original bug the day it does, with the
   * same silence (a full training week crediting zero volume).
   */
  it("persists the tonnage it already computed", () => {
    // bench 100×8 + 100×8 (the third set is completed:false and filtered)
    // + row 60×10 = 2200. Independently corroborated by the calorie test
    // above: 210 kcal requires the <80 density band, i.e. this tonnage.
    expect(run({ weightKg: 80 }).effects.workout.totalVolume).toBe(2200);
  });

  it("scores a timed hold as zero tonnage, load or not", () => {
    /* `weighted-plank` carries a real external load AND repUnit
       "seconds", so its `reps` is a DURATION. Counting weightKg × reps
       would read a 20 kg / 60 s hold as 1,200 kg. Both writers already
       reduce timed exercises to 0; this pins that the persisted field
       agrees, so the volume the server states can never disagree with
       the volume it derived. */
    const s = completeState();
    s.workouts[0].exercises.push({
      name: "Weighted Plank",
      exerciseId: "weighted-plank",
      instanceId: "inst-c",
      movementCategory: "core",
      repUnit: "seconds",
      sets: 1,
      reps: 60,
      weight: 20,
    });
    const { effects } = applyProgramCommand({
      state: s,
      profile: { weightKg: 80 },
      command: {
        kind: "completeWorkoutDay",
        commandId: CMD,
        // The added instance changes the day signature — the precondition
        // is doing its job, so the fixture states the new one.
        ...dayPre({ expectedDaySignature: "Push|inst-a|inst-b|inst-c" }),
        completion: {
          ...completion,
          setLogs: [
            ...completion.setLogs,
            [{ weight: 20, reps: 60, completed: true }],
          ],
        },
      },
      now: Date.parse("2026-07-13T02:30:00Z"),
    });
    // The hold IS recorded — it just contributes no tonnage.
    expect(effects.workout.exercises[2].repUnit).toBe("seconds");
    expect(effects.workout.exercises[2].sets).toHaveLength(1);
    expect(effects.workout.totalVolume).toBe(2200);
  });
});

describe("addExercises / replaceExercise (catalog-derived, mirrors pinned by cross-tests)", () => {
  it("addExercises appends catalog-derived exercises at the end by default", () => {
    const { state } = apply({
      kind: "addExercises",
      commandId: CMD,
      ...dayPre(),
      exercises: [
        { exerciseId: "bench-press" },
        { exerciseId: "front-squat", sets: 4, reps: 5, weight: 80 },
      ],
    });
    const ex = state.workouts[0].exercises;
    expect(ex).toHaveLength(4); // inst-a, inst-b, + 2 appended
    // Lift5: with no numbers given, an added lift takes its role's. An
    // unmarked compound counts as a main, and this plan names no goal and
    // the profile no level: a beginner's General fitness main, one target
    // of 8 (it was the old add default, 3×10). The load still starts empty.
    expect(ex[2]).toMatchObject({
      exerciseId: "bench-press",
      name: "Bench Press",
      sets: 3,
      reps: 8,
      progressionType: "linear",
      weight: 0,
      movementCategory: "horizontal_push",
    });
    // explicit prescription honoured
    expect(ex[3]).toMatchObject({
      exerciseId: "front-squat",
      sets: 4,
      reps: 5,
      weight: 80,
      movementCategory: "knee_dominant",
    });
    // deterministic instance ids derived from the commandId
    expect(ex[2].instanceId).toBe(`cmd-${CMD}-0`);
    expect(ex[3].instanceId).toBe(`cmd-${CMD}-1`);
  });

  it("addExercises honours insertAt", () => {
    const { state } = apply({
      kind: "addExercises",
      commandId: CMD,
      ...dayPre(),
      exercises: [{ exerciseId: "bench-press" }],
      insertAt: 1,
    });
    expect(state.workouts[0].exercises.map((e) => e.instanceId)).toEqual([
      "inst-a",
      `cmd-${CMD}-0`,
      "inst-b",
    ]);
  });

  it("addExercises rejects an unknown catalog id with invalid-argument", () => {
    expectHttps(
      () =>
        apply({
          kind: "addExercises",
          commandId: CMD,
          ...dayPre(),
          exercises: [{ exerciseId: "not-a-real-exercise" }],
        }),
      "invalid-argument"
    );
  });

  it("replaceExercise swaps the exercise without carrying an unsafe load", () => {
    const { state } = apply({
      kind: "replaceExercise",
      commandId: CMD,
      ...dayPre(),
      oldInstanceId: "inst-a", // Bench, sets 3 reps 8 weight 100
      replacementExerciseId: "front-squat",
    });
    const ex = state.workouts[0].exercises;
    expect(ex).toHaveLength(2);
    expect(ex[0]).toMatchObject({
      exerciseId: "front-squat",
      name: "Front Squat",
      sets: 3,
      reps: 8,
      // Omitting `replacementWeight` keeps the pre-existing behaviour: the
      // reducer has no profile of its own, so an unsupplied load stays 0
      // rather than inheriting the old movement's kilograms.
      weight: 0,
      movementCategory: "knee_dominant",
      instanceId: `cmd-${CMD}`,
    });
    expect(ex[1].instanceId).toBe("inst-b"); // untouched
  });

  it("replaceExercise changes timed-hold units and resets the target coherently", () => {
    const { state } = apply({
      kind: "replaceExercise",
      commandId: CMD,
      ...dayPre(),
      oldInstanceId: "inst-a",
      replacementExerciseId: "plank",
    });
    expect(state.workouts[0].exercises[0]).toMatchObject({
      exerciseId: "plank",
      reps: 30,
      baseReps: 30,
      repUnit: "seconds",
      weight: 0,
    });
  });

  it("replaceExercise carries the slot's prescription fields (backlog #7)", () => {
    // isAccessory now picks BOTH the progression scheme and the load step, so
    // dropping it on a swap silently re-prices an isolation as a compound
    // (2.5 kg on a curl). baseSets is the volume-ramp anchor; repRangeMax +
    // baseReps are the range it climbs; restSeconds is the authored rest.
    const state = baseState();
    Object.assign(state.workouts[0].exercises[0], {
      isAccessory: true,
      progressionType: "double",
      repRangeMax: 15,
      baseReps: 12,
      baseSets: 4,
      restSeconds: 60,
      preDeloadWeight: 120,
    });
    const out = apply(
      {
        kind: "replaceExercise",
        commandId: CMD,
        ...dayPre(),
        oldInstanceId: "inst-a",
        replacementExerciseId: "front-squat",
      },
      state
    );
    expect(out.state.workouts[0].exercises[0]).toMatchObject({
      exerciseId: "front-squat",
      isAccessory: true,
      progressionType: "double",
      repRangeMax: 15,
      baseReps: 12,
      baseSets: 4,
      restSeconds: 60,
    });
    // preDeloadWeight deliberately does NOT carry — the replacement keeps its
    // deloaded load rather than jumping to a weight it never lifted.
    expect("preDeloadWeight" in out.state.workouts[0].exercises[0]).toBe(false);
  });

  it("replaceExercise rejects an unknown old instance id", () => {
    expectHttps(
      () =>
        apply({
          kind: "replaceExercise",
          commandId: CMD,
          ...dayPre(),
          oldInstanceId: "inst-x",
          replacementExerciseId: "front-squat",
        }),
      "failed-precondition"
    );
  });

  it("clearNextWorkout drops the override, and takes no day precondition", () => {
    // A clear is not scoped to a day, so unlike setNextWorkout it carries no
    // dayIndex/signature. It exists so setNextWorkout can migrate WHOLE —
    // set and reset of one field on two write paths is the mixed-mode hazard
    // the boundary removes.
    const withOverride = { ...baseState(), nextWorkoutOverride: 1 };
    const { state } = apply(
      { kind: "clearNextWorkout", commandId: CMD },
      withOverride
    );
    // Deleted, not set to undefined — Firestore rejects undefined outright.
    expect("nextWorkoutOverride" in state).toBe(false);
  });

  it("clearNextWorkout is a no-op when there is no override", () => {
    const { state } = apply({ kind: "clearNextWorkout", commandId: CMD });
    expect("nextWorkoutOverride" in state).toBe(false);
  });

  it("removeExercise SOFT-deletes — the exercise is stashed verbatim", () => {
    // The undo has to return the same exercise, not a catalog rebuild of it.
    // History and calibrated load are exactly what a rebuild cannot recover.
    const { state } = apply({
      kind: "removeExercise",
      commandId: CMD,
      ...dayPre(),
      exerciseInstanceId: "inst-a",
    });
    expect(state.workouts[0].exercises).toHaveLength(1);
    expect(state.lastRemovedExercise).toMatchObject({
      dayIndex: 0,
      index: 0,
      exercise: { instanceId: "inst-a" },
    });
    expect(typeof state.lastRemovedExercise.removedAt).toBe("number");
  });

  it("restoreExercise puts it back at its original index, then clears the slot", () => {
    const removed = apply({
      kind: "removeExercise",
      commandId: CMD,
      ...dayPre(),
      exerciseInstanceId: "inst-a",
    }).state;
    const { state } = apply(
      {
        kind: "restoreExercise",
        commandId: "cmd_restore0123456789a",
        // POST-removal signature: the day is one exercise shorter now, and the
        // precondition rightly refuses a signature from before the remove.
        ...dayPre({
          expectedDaySignature: workoutDaySignature(removed.workouts[0]),
        }),
      },
      removed
    );
    expect(state.workouts[0].exercises.map((e) => e.instanceId)).toEqual([
      "inst-a",
      "inst-b",
    ]);
    // One slot, consumed. Leaving it would let a second undo duplicate the row.
    expect(state.lastRemovedExercise).toBeUndefined();
  });

  it("restoreExercise returns the ORIGINAL exercise, history and all", () => {
    // The property the whole soft delete exists for. A catalog rebuild would
    // produce the right name and nothing else.
    const before = baseState().workouts[0].exercises[0];
    const removed = apply({
      kind: "removeExercise",
      commandId: CMD,
      ...dayPre(),
      exerciseInstanceId: "inst-a",
    }).state;
    const { state } = apply(
      {
        kind: "restoreExercise",
        commandId: "cmd_restore0123456789b",
        ...dayPre({
          expectedDaySignature: workoutDaySignature(removed.workouts[0]),
        }),
      },
      removed
    );
    expect(state.workouts[0].exercises[0]).toEqual(before);
  });

  it("restoreExercise refuses an empty slot, a stale one, and the wrong day", () => {
    expectHttps(
      () => apply({ kind: "restoreExercise", commandId: CMD, ...dayPre() }),
      "failed-precondition"
    );

    const removed = apply({
      kind: "removeExercise",
      commandId: CMD,
      ...dayPre(),
      exerciseInstanceId: "inst-a",
    }).state;

    // Older than the window — an undo of something long forgotten is a
    // surprise, not an undo.
    expectHttps(
      () =>
        apply(
          {
            kind: "restoreExercise",
            commandId: "cmd_restore0123456789c",
            ...dayPre({
              expectedDaySignature: workoutDaySignature(removed.workouts[0]),
            }),
          },
          {
            ...removed,
            lastRemovedExercise: {
              ...removed.lastRemovedExercise,
              removedAt: NOW - RESTORE_WINDOW_MS - 1,
            },
          }
        ),
      "failed-precondition"
    );

    // A different day's removal must not surface as this day's undo.
    expectHttps(
      () =>
        apply(
          {
            kind: "restoreExercise",
            commandId: "cmd_restore0123456789d",
            ...dayPre({
              dayIndex: 1,
              expectedDaySignature: workoutDaySignature(
                baseState().workouts[1]
              ),
            }),
          },
          removed
        ),
      "failed-precondition"
    );
  });

  it("restoreExercise is idempotent when the exercise is already back", () => {
    // A replay whose receipt was lost, or a manual re-add. Must not duplicate.
    const removed = apply({
      kind: "removeExercise",
      commandId: CMD,
      ...dayPre(),
      exerciseInstanceId: "inst-a",
    }).state;
    const restored = apply(
      {
        kind: "restoreExercise",
        commandId: "cmd_restore0123456789e",
        ...dayPre({
          expectedDaySignature: workoutDaySignature(removed.workouts[0]),
        }),
      },
      removed
    ).state;
    // Second attempt against the RESTORED day — signature is the original
    // again, because the exercise is back.
    const { state } = apply(
      {
        kind: "restoreExercise",
        commandId: "cmd_restore0123456789f",
        ...dayPre(),
      },
      { ...restored, lastRemovedExercise: removed.lastRemovedExercise }
    );
    expect(
      state.workouts[0].exercises.filter((e) => e.instanceId === "inst-a")
    ).toHaveLength(1);
  });

  it("replaceExercise seeds the CALIBRATED load when the client sends one", () => {
    // The reducer cannot compute this — it has no profile — and hard-coding 0
    // meant routing a swap through the boundary silently downgraded every
    // replacement to uncalibrated. A bounded scalar is accepted for exactly
    // this, and nothing else about the exercise is taken from the client.
    const { state } = apply({
      kind: "replaceExercise",
      commandId: CMD,
      ...dayPre(),
      oldInstanceId: "inst-a",
      replacementExerciseId: "front-squat",
      replacementWeight: 42.5,
    });
    expect(state.workouts[0].exercises[0]).toMatchObject({
      exerciseId: "front-squat",
      name: "Front Squat", // still catalog-derived
      weight: 42.5,
    });
  });

  it("replaceExercise keeps the plan's weight behind a lighter one", () => {
    const { state } = apply({
      kind: "replaceExercise",
      commandId: CMD,
      ...dayPre(),
      oldInstanceId: "inst-a",
      replacementExerciseId: "front-squat",
      replacementWeight: 42.5,
      replacementPlanWeight: 85,
    });
    expect(state.workouts[0].exercises[0]).toMatchObject({
      weight: 42.5,
      preDeloadWeight: 85,
    });
    expect(() =>
      apply({
        kind: "replaceExercise",
        commandId: CMD,
        ...dayPre(),
        oldInstanceId: "inst-a",
        replacementExerciseId: "front-squat",
        replacementPlanWeight: -1,
      })
    ).toThrow();
  });

  it("replaceExercise bounds the client-sent load", () => {
    // The scalar is trusted only within bounds. Same treatment as every other
    // client-supplied weight (updateExercise.patch).
    for (const bad of [-1, 1e9, "60", NaN, Infinity, null]) {
      expectHttps(
        () =>
          apply({
            kind: "replaceExercise",
            commandId: CMD,
            ...dayPre(),
            oldInstanceId: "inst-a",
            replacementExerciseId: "front-squat",
            replacementWeight: bad,
          }),
        "invalid-argument"
      );
    }
  });

  it("replaceExercise still refuses a client-supplied exercise object", () => {
    // The load relaxation must not become a general patch. Name and category
    // stay server-derived; an unknown key is rejected outright.
    expectHttps(
      () =>
        apply({
          kind: "replaceExercise",
          commandId: CMD,
          ...dayPre(),
          oldInstanceId: "inst-a",
          replacementExerciseId: "front-squat",
          name: "Totally Legit Lift",
        }),
      "invalid-argument"
    );
  });

  it("replaceExercise rejects an unknown replacement catalog id", () => {
    expectHttps(
      () =>
        apply({
          kind: "replaceExercise",
          commandId: CMD,
          ...dayPre(),
          oldInstanceId: "inst-a",
          replacementExerciseId: "not-a-real-exercise",
        }),
      "invalid-argument"
    );
  });

  it("does not mutate the input state", () => {
    const input = baseState();
    apply(
      {
        kind: "addExercises",
        commandId: CMD,
        ...dayPre(),
        exercises: [{ exerciseId: "bench-press" }],
      },
      input
    );
    expect(input.workouts[0].exercises).toHaveLength(2);
  });
});

describe("deload week commands (PROGRAM-DELOAD-01)", () => {
  const applyCmd = (overrides) => ({
    kind: "applyDeloadWeek",
    commandId: CMD,
    expectedWeekNumber: 5,
    expectedWeekKey: WEEK_KEY,
    ...overrides,
  });
  const revertCmd = (overrides) => ({
    kind: "revertDeloadWeek",
    commandId: CMD,
    expectedWeekNumber: 5,
    expectedWeekKey: WEEK_KEY,
    ...overrides,
  });

  it("applies the mirrored lighter week: half the sets, rounded up, same weights and reps", () => {
    const { state } = apply(applyCmd());
    const [push, legs] = state.workouts;
    // 3 sets → 2, every weight and rep target as it was (Lift4 (9)).
    expect(push.exercises[0]).toMatchObject({ sets: 2, reps: 8, weight: 100 });
    expect(push.exercises[1]).toMatchObject({ sets: 2, reps: 10, weight: 60 });
    expect(legs.exercises[0]).toMatchObject({ sets: 2, reps: 5, weight: 140 });
  });

  it("is one recipe whatever the level (Lift4 (9))", () => {
    const withExperience = (experience) =>
      applyProgramCommand({
        state: baseState(),
        profile: { experience },
        command: applyCmd(),
        now: NOW,
      }).state.workouts;
    const beginner = withExperience("beginner");
    for (const experience of [
      "intermediate",
      "advanced",
      "nonsense",
      undefined,
    ]) {
      expect(withExperience(experience)).toEqual(beginner);
    }
  });

  it("sets currentPhase deload and stamps updatedAt", () => {
    const { state } = apply(applyCmd(), baseState());
    expect(state.currentPhase).toBe("deload");
    expect(state.updatedAt).toBe(NOW);
  });

  it("neither reads nor writes the retired fatigueScore (App1 Q24)", () => {
    // A plan with none, as every plan is once the strip has run: nothing in
    // the result may be `undefined`, which the Admin SDK refuses to write.
    const { state } = apply(applyCmd(), baseState());
    expect("fatigueScore" in state).toBe(false);
    expect("fatigueScore" in state.deloadSnapshot).toBe(false);
    expect(undefinedPaths(state)).toEqual([]);
    const { state: reverted } = apply(revertCmd(), state);
    expect("fatigueScore" in reverted).toBe(false);
    expect(undefinedPaths(reverted)).toEqual([]);
  });

  it("an old snapshot that holds fatigueScore still reverts cleanly", () => {
    // Taken by the deload before App1 Q24, which copied the score in.
    const { state: deloaded } = apply(applyCmd(), baseState());
    const old = {
      ...deloaded,
      fatigueScore: 0,
      deloadSnapshot: { ...deloaded.deloadSnapshot, fatigueScore: 7 },
    };
    const { state: reverted } = apply(revertCmd(), old);
    expect(reverted.workouts).toEqual(baseState().workouts);
    expect(reverted.currentPhase).toBe("progression");
    expect("deloadSnapshot" in reverted).toBe(false);
    // The plan's own stored copy rides along in the reducer's spread; the
    // transaction's sanitiser deletes it before the write
    // (programCommandRetiredKeys.test.js).
    expect(reverted.fatigueScore).toBe(0);
    expect(undefinedPaths(reverted)).toEqual([]);
  });

  it("stashes the pre-deload snapshot for undo", () => {
    const { state } = apply(applyCmd(), baseState());
    expect(state.deloadSnapshot).toMatchObject({
      weekNumber: 5,
      currentPhase: "progression",
      appliedAt: NOW,
    });
    expect(state.deloadSnapshot.workouts).toEqual(baseState().workouts);
  });

  /**
   * The run half (P1d pin 1, rebuilt).
   *
   * The lock words this as "reduce long run volume by 25%", but the
   * running evidence handoff's non-adoptions forbid "a universal taper
   * duration/percentage". So the client steps each run down one rung on
   * its own template ladder and sends the result; this side applies it
   * under the same guards `overrideRunDay` uses.
   *
   * `runSwaps` is OPTIONAL — an older client, or a lift-only user, sends
   * none and gets exactly the previous behaviour.
   */
  describe("run half — runSwaps", () => {
    const withRuns = (runDays) => {
      const s = baseState();
      s.runDays = runDays;
      return s;
    };
    const planned = (over) => ({
      id: "run-1",
      dayIndex: 2,
      templateId: "long_20k",
      type: "long",
      status: "planned",
      completed: false,
      ...over,
    });

    it("steps the named runs down, writing templateId AND userOverride", () => {
      // Both fields, matching overrideRunDay — a deloaded day must read as
      // swapped everywhere downstream, exactly like a hand-swapped one.
      const { state } = apply(
        applyCmd({ runSwaps: [{ runDayId: "run-1", templateId: "long_15k" }] }),
        withRuns([planned()])
      );
      expect(state.runDays[0]).toMatchObject({
        templateId: "long_15k",
        userOverride: "long_15k",
      });
    });

    it("snapshots runDays so undo restores them", () => {
      const before = [planned()];
      const { state } = apply(
        applyCmd({ runSwaps: [{ runDayId: "run-1", templateId: "long_15k" }] }),
        withRuns(before)
      );
      expect(state.deloadSnapshot.runDays).toEqual(before);

      const { state: reverted } = apply(revertCmd(), state);
      expect(reverted.runDays).toEqual(before);
      expect(reverted.runDays[0].templateId).toBe("long_20k");
    });

    it("undo restores the athlete's OWN prior override, not a cleared field", () => {
      // The day was already swapped by the user before the deload. Because
      // the reducer overwrites templateId, nothing on the day remembers
      // that choice — only the snapshot does. Clearing instead of
      // restoring would silently discard a user decision.
      const before = [
        planned({
          templateId: "tempo_40",
          userOverride: "tempo_40",
          type: "tempo",
        }),
      ];
      const { state } = apply(
        applyCmd({ runSwaps: [{ runDayId: "run-1", templateId: "tempo_30" }] }),
        withRuns(before)
      );
      expect(state.runDays[0].templateId).toBe("tempo_30");

      const { state: reverted } = apply(revertCmd(), state);
      expect(reverted.runDays[0]).toMatchObject({
        templateId: "tempo_40",
        userOverride: "tempo_40",
      });
    });

    it("REFUSES to swap a race, without failing the whole deload", () => {
      // Race identity is immutable (RUN-RACE-GUARD-01). One bad entry must
      // not cost the user the lift half of a week-level action, so the
      // refusal is a skip rather than a throw.
      const { state } = apply(
        applyCmd({
          runSwaps: [
            { runDayId: "run-1", templateId: "easy_30" },
            { runDayId: "run-2", templateId: "tempo_20" },
          ],
        }),
        withRuns([
          planned({ id: "run-1", templateId: "marathon_race", type: "race" }),
          planned({ id: "run-2", templateId: "tempo_30", type: "tempo" }),
        ])
      );
      expect(state.runDays[0].templateId).toBe("marathon_race");
      expect(state.runDays[0].userOverride).toBeUndefined();
      // ...and the rest of the week still applied.
      expect(state.runDays[1].templateId).toBe("tempo_20");
      expect(state.currentPhase).toBe("deload");
    });

    it("skips days that are no longer editable", () => {
      const { state } = apply(
        applyCmd({ runSwaps: [{ runDayId: "run-1", templateId: "long_15k" }] }),
        withRuns([planned({ status: "completed_exact" })])
      );
      expect(state.runDays[0].templateId).toBe("long_20k");
    });

    it("ignores a swap naming a run day that no longer exists", () => {
      const { state } = apply(
        applyCmd({ runSwaps: [{ runDayId: "ghost", templateId: "long_15k" }] }),
        withRuns([planned()])
      );
      expect(state.runDays[0].templateId).toBe("long_20k");
      expect(state.currentPhase).toBe("deload");
    });

    it("omitting runSwaps leaves runs untouched — the old-client path", () => {
      const before = [planned()];
      const { state } = apply(applyCmd(), withRuns(before));
      expect(state.runDays).toEqual(before);
      // The lift half still ran.
      expect(state.currentPhase).toBe("deload");
      expect(state.workouts[0].exercises[0].sets).toBe(2);
    });

    it("deloads and reverts a plan stored with no runDays, writing no undefined value", () => {
      // A lift-only plan created when none was stored has no runDays key.
      // The snapshot and the swapped week both wrote undefined, which the
      // Admin SDK refuses, so the whole deload failed for that plan.
      const undefinedPaths = (value, path = "") => {
        if (value === undefined) return [path];
        if (Array.isArray(value)) {
          return value.flatMap((v, i) => undefinedPaths(v, `${path}[${i}]`));
        }
        if (value && typeof value === "object") {
          return Object.entries(value).flatMap(([k, v]) =>
            undefinedPaths(v, path ? `${path}.${k}` : k)
          );
        }
        return [];
      };
      const input = baseState();
      delete input.runDays;
      const { state: deloaded } = apply(applyCmd(), input);
      expect(undefinedPaths(deloaded)).toEqual([]);
      expect("runDays" in deloaded).toBe(false);
      expect(deloaded.deloadSnapshot.runDays).toEqual([]);
      expect(deloaded.currentPhase).toBe("deload");
      const { state: reverted } = apply(revertCmd(), deloaded);
      expect(undefinedPaths(reverted)).toEqual([]);
      expect("runDays" in reverted).toBe(false);
      expect(reverted.workouts).toEqual(input.workouts);
    });

    it("reverts cleanly from a snapshot written before the run half shipped", () => {
      // Backward compatibility for a deload applied by the previous
      // version: its snapshot has no runDays, and revert must restore the
      // lift side rather than wiping runDays to undefined.
      const { state } = apply(applyCmd(), withRuns([planned()]));
      delete state.deloadSnapshot.runDays;
      const { state: reverted } = apply(revertCmd(), state);
      expect(Array.isArray(reverted.runDays)).toBe(true);
      expect(reverted.currentPhase).toBe("progression");
    });

    it("rejects a malformed or oversized runSwaps payload", () => {
      expectHttps(
        () => apply(applyCmd({ runSwaps: "nope" })),
        "invalid-argument"
      );
      expectHttps(
        () => apply(applyCmd({ runSwaps: [{ runDayId: "run-1" }] })),
        "invalid-argument"
      );
      expectHttps(
        () =>
          apply(
            applyCmd({
              runSwaps: Array.from({ length: 8 }, (_, i) => ({
                runDayId: `r${i}`,
                templateId: "easy_30",
              })),
            })
          ),
        "invalid-argument"
      );
    });
  });

  it("rejects a second apply — no ×0.85² compounding", () => {
    const { state } = apply(applyCmd());
    expectHttps(() => apply(applyCmd(), state), "failed-precondition");
  });

  it("rejects one in the first week back after a break (Lift4 (11))", () => {
    // That week has its own set fewer; one lightening at a time.
    const back = baseState();
    back.easingBack = { weeksLeft: 2 };
    expectHttps(() => apply(applyCmd(), back), "failed-precondition");
    // The week after it has no set fewer, and can be a lighter week.
    back.easingBack = { weeksLeft: 1 };
    expect(apply(applyCmd(), back).state.currentPhase).toBe("deload");
  });

  it("rejects one straight after a trained lighter week (Lift4 (9))", () => {
    // Never two in a row: the client's rollover marks the archived week
    // (`advanceWeek`), and this side reads the mark as the client does.
    const after = baseState();
    after.weekHistory = [{ weekNumber: 4, workouts: [], lighter: true }];
    expectHttps(() => apply(applyCmd(), after), "failed-precondition");
    // A full week in between, or no history at all, leaves it open.
    after.weekHistory = [
      { weekNumber: 3, workouts: [], lighter: true },
      { weekNumber: 4, workouts: [] },
    ];
    expect(apply(applyCmd(), after).state.currentPhase).toBe("deload");
    const fresh = baseState();
    delete fresh.weekHistory;
    expect(apply(applyCmd(), fresh).state.currentPhase).toBe("deload");
  });

  it("rejects a stale week cursor", () => {
    expectHttps(
      () => apply(applyCmd({ expectedWeekNumber: 4 })),
      "failed-precondition"
    );
    expectHttps(
      () => apply(revertCmd({ expectedWeekNumber: 4 })),
      "failed-precondition"
    );
  });

  it("revert restores the stash exactly and removes it", () => {
    const { state: deloaded } = apply(applyCmd(), baseState());
    const { state: reverted } = apply(revertCmd(), deloaded);
    expect(reverted.workouts).toEqual(baseState().workouts);
    expect(reverted.currentPhase).toBe("progression");
    expect("deloadSnapshot" in reverted).toBe(false);
  });

  it("revert without a snapshot rejects", () => {
    expectHttps(() => apply(revertCmd()), "failed-precondition");
  });

  it("revert with a snapshot from another week rejects (inert after rollover)", () => {
    const { state: deloaded } = apply(applyCmd());
    // Simulate a rollover: the cursor moved on but the stale stash remains.
    const rolled = { ...deloaded, weekNumber: 6, currentPhase: "progression" };
    expectHttps(
      () => apply(revertCmd({ expectedWeekNumber: 6 }), rolled),
      "failed-precondition"
    );
  });

  it("does not mutate the input state", () => {
    const input = baseState();
    apply(applyCmd(), input);
    expect(input.workouts[0].exercises[0]).toMatchObject({
      sets: 3,
      weight: 100,
    });
    expect(input.currentPhase).toBe("progression");
    expect("deloadSnapshot" in input).toBe(false);
  });
});

/**
 * RUN-EASE-01 — the easier week as one command, with a route back.
 *
 * The easier week used to be N sequential `overrideRunDay` calls from the
 * sheet. Two consequences, both fixed here: a half-eased week was a
 * reachable state, and there was no undo after the 8-second toast — that
 * reducer overwrites `templateId` as well as `userOverride`, so once the
 * swaps landed nothing on the day remembered what it had been, and the
 * only surviving record was a React array in a component.
 *
 * The snapshot's LIFETIME is the design, not an implementation detail.
 * `runDays` are regenerated wholesale at every week rollover, so an easier
 * week already expires by itself — the `weekNumber` guard retires the
 * snapshot at exactly the moment the week it could restore stops existing.
 * That is why there is no per-day `preEase…` field: that shape belongs to
 * `preDeloadWeight`, where lift weights DO carry forward.
 */
describe("easier week commands (RUN-EASE-01)", () => {
  const planned = (over) => ({
    id: "run-1",
    dayIndex: 2,
    templateId: "tempo_40",
    type: "tempo",
    status: "planned",
    completed: false,
    ...over,
  });
  const withRuns = (runDays, over) => {
    const s = baseState();
    s.runDays = runDays;
    return { ...s, ...over };
  };
  const easeCmd = (overrides) => ({
    kind: "applyEaseWeek",
    commandId: CMD,
    expectedWeekNumber: 5,
    expectedWeekKey: WEEK_KEY,
    runSwaps: [{ runDayId: "run-1", templateId: "tempo_30" }],
    ...overrides,
  });
  const undoCmd = (overrides) => ({
    kind: "revertEaseWeek",
    commandId: CMD,
    expectedWeekNumber: 5,
    expectedWeekKey: WEEK_KEY,
    ...overrides,
  });

  it("steps the named runs down, writing templateId AND userOverride", () => {
    const { state } = apply(easeCmd(), withRuns([planned()]));
    expect(state.runDays[0]).toMatchObject({
      templateId: "tempo_30",
      userOverride: "tempo_30",
    });
  });

  it("snapshots the pre-ease week so undo can restore it", () => {
    const before = [planned()];
    const { state } = apply(easeCmd(), withRuns(before));
    expect(state.easeSnapshot).toMatchObject({ weekNumber: 5, appliedAt: NOW });
    expect(state.easeSnapshot.runDays).toEqual(before);

    const { state: undone } = apply(undoCmd(), state);
    expect(undone.runDays).toEqual(before);
    expect(undone.runDays[0].templateId).toBe("tempo_40");
    // Consumed, so a second undo has nothing to restore.
    expect("easeSnapshot" in undone).toBe(false);
  });

  it("undo restores the athlete's OWN prior override, not a cleared field", () => {
    // The day was already swapped by the user before they eased the week.
    // Nothing on the day remembers that choice — only the snapshot does,
    // so replaying the swaps in reverse (what the client used to do) could
    // never have got this right.
    const before = [
      planned({ templateId: "6x1k", userOverride: "6x1k", type: "intervals" }),
    ];
    const { state } = apply(
      easeCmd({ runSwaps: [{ runDayId: "run-1", templateId: "5x1k" }] }),
      withRuns(before)
    );
    expect(state.runDays[0].templateId).toBe("5x1k");

    const { state: undone } = apply(undoCmd(), state);
    expect(undone.runDays[0]).toMatchObject({
      templateId: "6x1k",
      userOverride: "6x1k",
    });
  });

  it("never touches the lift side", () => {
    // The whole reason this is its own stash rather than a field on
    // deloadSnapshot: an easier week is a RUN adjustment.
    const before = baseState();
    const { state } = apply(easeCmd(), withRuns([planned()]));
    expect(state.workouts).toEqual(before.workouts);
    expect(state.currentPhase).toBe(before.currentPhase);
  });

  it("REFUSES to swap a race, and refuses the week if that was all there was", () => {
    // Race identity is immutable (RUN-RACE-GUARD-01). With nothing else to
    // change, the command must fail rather than write a snapshot that
    // lights up an Undo for a week nothing happened to.
    expectHttps(
      () =>
        apply(
          easeCmd({
            runSwaps: [{ runDayId: "run-1", templateId: "tempo_30" }],
          }),
          withRuns([planned({ type: "race", templateId: "marathon_race" })])
        ),
      "failed-precondition"
    );
  });

  it("skips a day that is no longer editable without losing the rest", () => {
    const { state } = apply(
      easeCmd({
        runSwaps: [
          { runDayId: "run-1", templateId: "tempo_30" },
          { runDayId: "run-2", templateId: "5x1k" },
        ],
      }),
      withRuns([
        planned({ status: "completed_exact" }),
        planned({ id: "run-2", templateId: "6x1k", type: "intervals" }),
      ])
    );
    expect(state.runDays[0].templateId).toBe("tempo_40");
    expect(state.runDays[1].templateId).toBe("5x1k");
  });

  it("refuses when every named day has moved on", () => {
    // Reachable: the client plans against a cached week, and the days it
    // names can have been completed since. `applyDeloadRunSwaps` maps, so
    // it returns a FRESH array even having refused everything — a
    // reference check would miss this entirely.
    expectHttps(
      () =>
        apply(easeCmd(), withRuns([planned({ status: "completed_exact" })])),
      "failed-precondition"
    );
  });

  it("refuses a second ease of the same week", () => {
    // A new commandId dodges the receipt dedupe, so without this guard the
    // runs would step down a SECOND rung and the snapshot would be
    // overwritten with the once-eased state — two rungs down, one undo.
    const { state } = apply(easeCmd(), withRuns([planned()]));
    expectHttps(
      () =>
        applyProgramCommand({
          state,
          profile: {},
          command: easeCmd({
            commandId: "cmd_second0123456789",
            runSwaps: [{ runDayId: "run-1", templateId: "tempo_20" }],
          }),
          now: NOW,
        }),
      "failed-precondition"
    );
  });

  it("a snapshot stranded by a rollover does not block easing the NEW week", () => {
    // The guard is scoped to this week, not to mere presence. Getting this
    // wrong locks the athlete out of easing the week they are actually in,
    // for as long as the stale stash sits there.
    const { state } = apply(easeCmd(), withRuns([planned()]));
    const rolled = { ...state, weekNumber: 6, runDays: [planned()] };
    const { state: eased } = applyProgramCommand({
      state: rolled,
      profile: {},
      command: easeCmd({
        commandId: "cmd_nextweek012345",
        expectedWeekNumber: 6,
      }),
      now: NOW,
    });
    expect(eased.runDays[0].templateId).toBe("tempo_30");
    expect(eased.easeSnapshot.weekNumber).toBe(6);
  });

  it("a snapshot stranded by a rollover cannot be undone", () => {
    const { state } = apply(easeCmd(), withRuns([planned()]));
    const rolled = { ...state, weekNumber: 6 };
    expectHttps(
      () => apply(undoCmd({ expectedWeekNumber: 6 }), rolled),
      "failed-precondition"
    );
  });

  it("refuses an undo when nothing was eased", () => {
    expectHttps(
      () => apply(undoCmd(), withRuns([planned()])),
      "failed-precondition"
    );
  });

  it("a deload PHASE alone does not gate the ease undo", () => {
    /* This asserted the opposite until 2026-08-11, gating on
       `currentPhase === "deload"`. Two things were wrong with that.

       A phase label is not a reduction to unwind — without a
       `deloadSnapshot` there is nothing the ease undo could disorder, so
       refusing was pure cost. And the real ordering rule is which
       reduction was applied MORE RECENTLY, which the phase cannot say;
       reading it as "the deload is always outer" steered the
       deload-then-ease sequence into re-applying the deload after the
       athlete had removed it. See the unwind-order describe block. */
    const { state } = apply(easeCmd(), withRuns([planned()]));
    const { state: undone } = applyProgramCommand({
      state: { ...state, currentPhase: "deload" },
      profile: {},
      command: undoCmd(),
      now: NOW,
    });
    expect(undone.runDays[0].templateId).toBe("tempo_40");
  });

  it("refuses a user with no scheduled runs", () => {
    // Lift-only and freeform users both land here. Checked before the swap
    // so the failure is a refusal rather than a crash on a non-array.
    expectHttps(() => apply(easeCmd(), withRuns([])), "failed-precondition");
    const noRuns = baseState();
    delete noRuns.runDays;
    expectHttps(() => apply(easeCmd(), noRuns), "failed-precondition");
  });

  it("rejects an empty or oversized swap list at the validator", () => {
    // Empty is not a weaker ease, it is a no-op that would still write a
    // snapshot and offer an Undo.
    expectHttps(
      () => apply(easeCmd({ runSwaps: [] }), withRuns([planned()])),
      "invalid-argument"
    );
    expectHttps(
      () =>
        apply(
          easeCmd({
            runSwaps: Array.from({ length: 8 }, (_, i) => ({
              runDayId: `run-${i}`,
              templateId: "easy_30",
            })),
          }),
          withRuns([planned()])
        ),
      "invalid-argument"
    );
  });

  it("holds the week cursor, like every other week-level command", () => {
    expectHttps(
      () => apply(easeCmd({ expectedWeekNumber: 4 }), withRuns([planned()])),
      "failed-precondition"
    );
  });

  it("does not mutate the input state", () => {
    const input = withRuns([planned()]);
    apply(easeCmd(), input);
    expect(input.runDays[0].templateId).toBe("tempo_40");
    expect("easeSnapshot" in input).toBe(false);
  });
});

/**
 * A deload and an easier week stack — and must unwind in reverse order.
 *
 * Both snapshot `runDays` as it stood when they were applied, so they only
 * compose if the most recent one is removed first. The first version of the
 * guard hard-coded "the deload is always outer" (`currentPhase === "deload"`),
 * which holds only when the deload came first.
 *
 * In the other order it was actively harmful rather than merely wrong. Deload
 * on Monday, still not right on Wednesday, ease the rest of the week — then:
 *
 *   undo the ease   -> REFUSED ("undo the deload first")
 *   undo the deload -> runs restored to the ORIGINAL. Correct so far.
 *   undo the ease   -> runs set to the DELOADED ones, from a snapshot of a
 *                      week that no longer existed.
 *
 * Both reductions removed, and the athlete is still deloaded — steered there
 * by the guard that was supposed to prevent exactly this.
 *
 * The fix compares `appliedAt`, which both snapshots already carried, so
 * neither reduction has to be assumed outer.
 */
describe("deload + easier week unwind in reverse order (RUN-EASE-01)", () => {
  const runDay = (over) => ({
    id: "run-1",
    dayIndex: 2,
    templateId: "long_20k",
    type: "long",
    status: "planned",
    completed: false,
    ...over,
  });
  const withRuns = () => {
    const s = baseState();
    s.runDays = [
      runDay(),
      runDay({
        id: "run-2",
        dayIndex: 4,
        templateId: "tempo_40",
        type: "tempo",
      }),
    ];
    return s;
  };
  const at = (state, command, now) =>
    applyProgramCommand({ state, profile: {}, command, now });

  const DELOAD_SWAPS = [
    { runDayId: "run-1", templateId: "long_15k" },
    { runDayId: "run-2", templateId: "tempo_30" },
  ];
  const EASE_SWAPS = [
    { runDayId: "run-1", templateId: "easy_30" },
    { runDayId: "run-2", templateId: "easy_30" },
  ];
  const templates = (s) => s.runDays.map((r) => r.templateId);

  const deloadCmd = (id) => ({
    kind: "applyDeloadWeek",
    commandId: id,
    expectedWeekNumber: 5,
    expectedWeekKey: WEEK_KEY,
    runSwaps: DELOAD_SWAPS,
  });
  const easeCmd = (id) => ({
    kind: "applyEaseWeek",
    commandId: id,
    expectedWeekNumber: 5,
    expectedWeekKey: WEEK_KEY,
    runSwaps: EASE_SWAPS,
  });
  const undoDeload = (id) => ({
    kind: "revertDeloadWeek",
    commandId: id,
    expectedWeekNumber: 5,
    expectedWeekKey: WEEK_KEY,
  });
  const undoEase = (id) => ({
    kind: "revertEaseWeek",
    commandId: id,
    expectedWeekNumber: 5,
    expectedWeekKey: WEEK_KEY,
  });

  it("deload THEN ease: undoing both restores the ORIGINAL week", () => {
    // The sequence that was broken. Timestamps are distinct because the two
    // actions happen on different days.
    let s = at(withRuns(), deloadCmd("cmd_d0123456789abc"), 1000).state;
    s = at(s, easeCmd("cmd_e0123456789abc"), 2000).state;
    expect(templates(s)).toEqual(["easy_30", "easy_30"]);

    // The ease was applied last, so its undo is the one that must be allowed.
    s = at(s, undoEase("cmd_ue123456789abc"), 3000).state;
    expect(templates(s)).toEqual(["long_15k", "tempo_30"]);
    expect(s.currentPhase).toBe("deload");

    s = at(s, undoDeload("cmd_ud123456789abc"), 4000).state;
    expect(templates(s)).toEqual(["long_20k", "tempo_40"]);
    expect(s.currentPhase).toBe("progression");
  });

  it("deload THEN ease: reverting the deload out of order is refused", () => {
    // This is the assertion the old code could not make, because reverting
    // the deload here had no guard at all — it was allowed, and it destroyed
    // the week the ease snapshot described.
    let s = at(withRuns(), deloadCmd("cmd_d1123456789abc"), 1000).state;
    s = at(s, easeCmd("cmd_e1123456789abc"), 2000).state;
    expectHttps(
      () => at(s, undoDeload("cmd_ud223456789abc"), 3000),
      "failed-precondition"
    );
  });

  it("ease THEN deload: undoing both restores the ORIGINAL week", () => {
    // The order the original guard was written for. It must keep working.
    let s = at(withRuns(), easeCmd("cmd_e2123456789abc"), 1000).state;
    s = at(s, deloadCmd("cmd_d2123456789abc"), 2000).state;

    s = at(s, undoDeload("cmd_ud323456789abc"), 3000).state;
    expect(templates(s)).toEqual(["easy_30", "easy_30"]);

    s = at(s, undoEase("cmd_ue323456789abc"), 4000).state;
    expect(templates(s)).toEqual(["long_20k", "tempo_40"]);
  });

  it("ease THEN deload: undoing the ease out of order is refused", () => {
    let s = at(withRuns(), easeCmd("cmd_e3123456789abc"), 1000).state;
    s = at(s, deloadCmd("cmd_d3123456789abc"), 2000).state;
    expectHttps(
      () => at(s, undoEase("cmd_ue423456789abc"), 3000),
      "failed-precondition"
    );
  });

  it("either undo alone is unaffected when only one reduction is applied", () => {
    // Guards the guard: the ordering rule must not gate the ordinary
    // single-reduction case, which is what almost every user does.
    let eased = at(withRuns(), easeCmd("cmd_e4123456789abc"), 1000).state;
    expect(
      templates(at(eased, undoEase("cmd_ue523456789abc"), 2000).state)
    ).toEqual(["long_20k", "tempo_40"]);

    let deloaded = at(withRuns(), deloadCmd("cmd_d4123456789abc"), 1000).state;
    expect(
      templates(at(deloaded, undoDeload("cmd_ud523456789abc"), 2000).state)
    ).toEqual(["long_20k", "tempo_40"]);
  });

  it("a snapshot stranded by a rollover does not gate the other undo", () => {
    /* An inert snapshot from a previous week must not order anything.

       The stale one has to be the NEWER of the two for this to test
       anything: if it were older the comparison would decline to gate
       whatever the weekNumber said, and the test would pass without
       touching the scoping at all. (It was written that way first, and
       deleting the weekNumber check still passed.) */
    let s = at(withRuns(), deloadCmd("cmd_d5123456789abc"), 1000).state;
    s = at(s, easeCmd("cmd_e5123456789abc"), 2000).state;
    // Now stamp the (newer) ease snapshot as belonging to last week.
    const rolled = {
      ...s,
      easeSnapshot: { ...s.easeSnapshot, weekNumber: 4 },
    };
    // Without the scoping this refuses, citing a week the athlete has left.
    const reverted = at(rolled, undoDeload("cmd_ud623456789abc"), 3000).state;
    expect(templates(reverted)).toEqual(["long_20k", "tempo_40"]);
  });
});

/**
 * An undo must not overwrite a day the athlete has since acted on.
 *
 * `applyDeloadRunSwaps` already refuses to touch a day that is no longer
 * editable. The restore did not — it rewrote `runDays` wholesale from the
 * snapshot — so the two halves of the same feature disagreed:
 *
 *   apply on a skipped day  ->  left alone
 *   undo after a skip       ->  skipped silently becomes planned
 *
 * Latent while the only undo was an 8-second toast. Real once the ease
 * undo became durable (#1933): it stands all week, which is ample time to
 * skip or run one of the eased sessions before changing your mind about
 * the rest.
 */
describe("undo preserves decisions made after the reduction", () => {
  const runDay = (over) => ({
    id: "run-1",
    dayIndex: 2,
    templateId: "tempo_40",
    type: "tempo",
    status: "planned",
    completed: false,
    date: "2999-01-02",
    ...over,
  });
  const withRuns = () => {
    const s = baseState();
    s.runDays = [
      runDay(),
      runDay({
        id: "run-2",
        dayIndex: 4,
        templateId: "6x1k",
        type: "intervals",
        date: "2999-01-04",
      }),
    ];
    return s;
  };
  const at = (state, command, now) =>
    applyProgramCommand({ state, profile: {}, command, now });
  const EASE = [
    { runDayId: "run-1", templateId: "easy_30" },
    { runDayId: "run-2", templateId: "easy_30" },
  ];

  it("a run skipped after the ease stays skipped through the undo", () => {
    let s = at(
      withRuns(),
      {
        kind: "applyEaseWeek",
        commandId: "cmd_e6123456789abc",
        expectedWeekNumber: 5,
        expectedWeekKey: WEEK_KEY,
        runSwaps: EASE,
      },
      1000
    ).state;
    s = at(
      s,
      {
        kind: "transitionRunDay",
        commandId: "cmd_sk123456789abc",
        runDayId: "run-1",
        to: "skipped",
      },
      2000
    ).state;
    expect(s.runDays[0].status).toBe("skipped");

    s = at(
      s,
      {
        kind: "revertEaseWeek",
        commandId: "cmd_ue723456789abc",
        expectedWeekNumber: 5,
        expectedWeekKey: WEEK_KEY,
      },
      3000
    ).state;

    // The athlete's skip survives, and the day keeps the template they
    // skipped rather than being rewritten to the pre-ease one.
    expect(s.runDays[0].status).toBe("skipped");
    expect(s.runDays[0].templateId).toBe("easy_30");
    // The day they did NOT act on is restored normally.
    expect(s.runDays[1].templateId).toBe("6x1k");
    expect(s.runDays[1].status).toBe("planned");
  });

  it("the same holds for the deload undo", () => {
    let s = at(
      withRuns(),
      {
        kind: "applyDeloadWeek",
        commandId: "cmd_d6123456789abc",
        expectedWeekNumber: 5,
        expectedWeekKey: WEEK_KEY,
        runSwaps: [
          { runDayId: "run-1", templateId: "tempo_30" },
          { runDayId: "run-2", templateId: "5x1k" },
        ],
      },
      1000
    ).state;
    s = at(
      s,
      {
        kind: "transitionRunDay",
        commandId: "cmd_sk223456789abc",
        runDayId: "run-1",
        to: "skipped",
      },
      2000
    ).state;

    s = at(
      s,
      {
        kind: "revertDeloadWeek",
        commandId: "cmd_ud723456789abc",
        expectedWeekNumber: 5,
        expectedWeekKey: WEEK_KEY,
      },
      3000
    ).state;
    expect(s.runDays[0].status).toBe("skipped");
    expect(s.runDays[0].templateId).toBe("tempo_30");
    expect(s.runDays[1].templateId).toBe("6x1k");
  });

  it("an untouched week is still restored in full", () => {
    // Guards the guard: the editability check must not stop the ordinary
    // undo, which is what almost every use of it is.
    let s = at(
      withRuns(),
      {
        kind: "applyEaseWeek",
        commandId: "cmd_e7123456789abc",
        expectedWeekNumber: 5,
        expectedWeekKey: WEEK_KEY,
        runSwaps: EASE,
      },
      1000
    ).state;
    s = at(
      s,
      {
        kind: "revertEaseWeek",
        commandId: "cmd_ue823456789abc",
        expectedWeekNumber: 5,
        expectedWeekKey: WEEK_KEY,
      },
      2000
    ).state;
    expect(s.runDays.map((r) => r.templateId)).toEqual(["tempo_40", "6x1k"]);
  });
});

/**
 * D1: a crowded week takes the named runs out and changes none of them, so
 * putting them back needs no snapshot. What it must keep hold of: a run
 * done or skipped by hand since, the day a run was moved to, the session it
 * was swapped to, and the order it is undone in beside an easier week.
 */
describe("crowded week commands (D1)", () => {
  const run = (id, over) => ({
    id,
    dayIndex: 2,
    templateId: "easy_30",
    type: "easy",
    status: "planned",
    completed: false,
    date: "2999-01-02",
    weekKey: WEEK_KEY,
    ...over,
  });
  const week = () => ({
    ...baseState(),
    runDays: [
      run("run-1", {
        userOverride: "easy_40",
        templateId: "easy_40",
        movedFromDate: "2999-01-01",
      }),
      run("run-2", { templateId: "tempo_40", type: "tempo" }),
      run("run-3", { templateId: "long_16k", type: "long" }),
    ],
  });
  let ids = 0;
  const at = (state, kind, over) =>
    applyProgramCommand({
      state,
      profile: {},
      command: {
        kind,
        commandId: `cmd_crowded_${String(++ids).padStart(6, "0")}`,
        ...(kind.endsWith("Week")
          ? { expectedWeekNumber: 5, expectedWeekKey: WEEK_KEY }
          : {}),
        ...over,
      },
      now: NOW + ids,
    }).state;
  const cut = (state, ...runDayIds) =>
    at(state, "applyCrowdedWeek", { runDayIds });
  const statuses = (state) => state.runDays.map((rd) => rd.status);

  it("skips the named runs with the reason, and leaves the rest", () => {
    const state = cut(week(), "run-1");
    expect(state.runDays[0]).toEqual({
      ...week().runDays[0],
      status: "skipped",
      skipReason: "crowded",
    });
    expect(state.runDays.slice(1)).toEqual(week().runDays.slice(1));
  });

  it("puts them back with their move and their swap", () => {
    const back = at(cut(week(), "run-1", "run-2"), "revertCrowdedWeek");
    expect(back.runDays).toEqual(week().runDays);
  });

  it("leaves a run done by hand, or skipped on the day, as it is", () => {
    const skipped = at(week(), "transitionRunDay", {
      runDayId: "run-2",
      to: "skipped",
    });
    const done = {
      ...skipped,
      manualCompletions: { "run-1": { completedAt: "2999-01-02T08:00:00Z" } },
    };
    const state = cut(done, "run-1", "run-2", "run-3");
    expect(state.runDays[0].status).toBe("planned");
    expect(state.runDays[1]).not.toHaveProperty("skipReason");
    expect(state.runDays[2].skipReason).toBe("crowded");
    // The undo is of this cut: the run skipped on the day stays skipped.
    expect(statuses(at(state, "revertCrowdedWeek"))).toEqual([
      "planned",
      "skipped",
      "planned",
    ]);
  });

  it("refuses race week, another week, a cut of nothing and an empty undo", () => {
    const race = week();
    race.runDays[2] = run("race", { templateId: "half_race", type: "race" });
    expect(() => cut(race, "run-1")).toThrow(/Race week/);
    expect(() =>
      at(week(), "applyCrowdedWeek", {
        runDayIds: ["run-1"],
        expectedWeekKey: "2020-01-06",
      })
    ).toThrow();
    expect(() => cut(week(), "nobody")).toThrow(/None of those runs/);
    expect(() => at(week(), "revertCrowdedWeek")).toThrow(/no runs to put/);
    for (const runDayIds of [undefined, [], "run-1", [1]]) {
      expectRejected({
        kind: "applyCrowdedWeek",
        commandId: CMD_ID,
        expectedWeekNumber: 5,
        expectedWeekKey: "2026-11-30",
        runDayIds,
      });
    }
  });

  it("drops the reason when one run is put back from its own day", () => {
    const state = at(cut(week(), "run-1"), "transitionRunDay", {
      runDayId: "run-1",
      to: "planned",
    });
    expect(state.runDays[0]).toEqual(week().runDays[0]);
    // Skipped on the day after that, it is a skip like any other.
    expect(
      at(state, "transitionRunDay", { runDayId: "run-1", to: "skipped" })
        .runDays[0]
    ).not.toHaveProperty("skipReason");
  });

  it("drops it too when the run is done after all", () => {
    const state = at(cut(week(), "run-1"), "setManualRunCompletion", {
      runDayId: "run-1",
      completed: true,
    });
    expect(state.runDays[0]).toMatchObject({ status: "planned" });
    expect(state.runDays[0]).not.toHaveProperty("skipReason");
    expect(state.manualCompletions).toHaveProperty("run-1");
  });

  it("an easier week undone around a cut keeps the cut, and the plan's own run", () => {
    const swaps = [{ runDayId: "run-2", templateId: "easy_30" }];
    const eased = at(week(), "applyEaseWeek", { runSwaps: swaps });
    const undone = at(cut(eased, "run-2"), "revertEaseWeek");
    expect(undone.runDays[1]).toMatchObject({
      templateId: "tempo_40",
      status: "skipped",
      skipReason: "crowded",
    });
    expect(at(undone, "revertCrowdedWeek").runDays).toEqual(week().runDays);
  });

  it("an easier week undone does not bring back a cut already undone", () => {
    const swaps = [{ runDayId: "run-3", templateId: "long_10k" }];
    const eased = at(cut(week(), "run-2"), "applyEaseWeek", {
      runSwaps: swaps,
    });
    const back = at(eased, "revertCrowdedWeek");
    const undone = at(back, "revertEaseWeek");
    expect(statuses(undone)).toEqual(["planned", "planned", "planned"]);
    expect(undone.runDays[1]).not.toHaveProperty("skipReason");
    expect(undone.runDays[2].templateId).toBe("long_16k");
  });
});

/**
 * H19, M31c: an easier week and a lighter week belong to the calendar week
 * they were taken in, not to the lift week's number.
 *
 * The number is the lift side's place in its cycle. A week with no lift
 * trained holds it, so a snapshot scoped by it outlived its week: after a
 * quiet week "Make this week easier" was still refused and a stale Undo
 * still offered, and a run-only plan, whose number never moves (it has no
 * lifts), could ease one week and never again. "Start next week" moves the
 * number mid-week and leaves the runs where they are (H21), so an easier
 * week taken earlier that week lost its Undo and could be taken twice. And
 * a lighter week queued offline replayed onto the next calendar week after
 * a quiet one, since only the number was checked.
 */
describe("the snapshots' week is the calendar week (H19, M31c)", () => {
  const W = "2026-11-23";
  const W1 = "2026-11-30";
  const run = (weekKey, over) => ({
    id: `run-${weekKey}-2`,
    dayIndex: 2,
    date: weekKey,
    weekKey,
    templateId: "tempo_40",
    type: "tempo",
    status: "planned",
    completed: false,
    ...over,
  });
  /** A run-only plan: no lifts, so a week number that never moves. */
  const runOnly = (weekKey) => ({
    ...baseState(),
    weekNumber: 1,
    workouts: [],
    liftWeekKey: weekKey,
    runDays: [run(weekKey)],
  });
  const ease = (weekKey, id, over) => ({
    kind: "applyEaseWeek",
    commandId: id,
    expectedWeekNumber: 1,
    expectedWeekKey: weekKey,
    runSwaps: [{ runDayId: `run-${weekKey}-2`, templateId: "tempo_30" }],
    ...over,
  });
  const at = (state, command) =>
    applyProgramCommand({ state, profile: {}, command, now: NOW }).state;

  it("stamps each snapshot with the week it was taken in, and not the number", () => {
    const eased = at(runOnly(W), ease(W, "cmd_stamp_ease_000001"));
    expect(eased.easeSnapshot).toMatchObject({ weekKey: W });
    // The number beside the week was for builds from before it (Compat1).
    expect("weekNumber" in eased.easeSnapshot).toBe(false);
    const lighter = at(
      { ...baseState(), liftWeekKey: W1, runDays: [run(W)] },
      {
        kind: "applyDeloadWeek",
        commandId: "cmd_stamp_deload_0001",
        expectedWeekNumber: 5,
        expectedWeekKey: W1,
      }
    );
    // The lift week's: after "Start next week" the lifts are next week's.
    expect(lighter.deloadSnapshot).toMatchObject({ weekKey: W1 });
    expect("weekNumber" in lighter.deloadSnapshot).toBe(false);
    expect(undefinedPaths(lighter)).toEqual([]);
  });

  it("a run-only plan can ease again the week after an eased week", () => {
    const eased = at(runOnly(W), ease(W, "cmd_runonly_w_000001"));
    // Next Monday: the runs are next week's and the number held at 1. The
    // last week's snapshot is still on the document (an app from before
    // this change rolled it over).
    const nextWeek = { ...eased, liftWeekKey: W1, runDays: [run(W1)] };
    const again = at(nextWeek, ease(W1, "cmd_runonly_w1_00001"));
    expect(again.runDays[0].templateId).toBe("tempo_30");
    expect(again.easeSnapshot).toMatchObject({ weekKey: W1 });
    // And last week's Undo is not on offer over this week's runs.
    expectHttps(
      () =>
        at(nextWeek, {
          kind: "revertEaseWeek",
          commandId: "cmd_runonly_undo_0001",
          expectedWeekNumber: 1,
          expectedWeekKey: W1,
        }),
      "failed-precondition"
    );
  });

  it("a quiet lift week leaves the last week's snapshots inert", () => {
    // A lighter week taken in week W, nothing trained, the rollover into
    // W+1 holding the number at 5.
    const lighter = at(
      { ...baseState(), liftWeekKey: W, runDays: [run(W)] },
      {
        kind: "applyDeloadWeek",
        commandId: "cmd_quiet_deload_0001",
        expectedWeekNumber: 5,
        expectedWeekKey: W,
      }
    );
    const rolled = {
      ...lighter,
      currentPhase: "progression",
      liftWeekKey: W1,
      runDays: [run(W1)],
    };
    expectHttps(
      () =>
        at(rolled, {
          kind: "revertDeloadWeek",
          commandId: "cmd_quiet_undo_000001",
          expectedWeekNumber: 5,
          expectedWeekKey: W1,
        }),
      "failed-precondition"
    );
  });

  it("refuses a lighter week replayed after a quiet week (M31c)", () => {
    // Queued offline on Sunday for week W; the phone came back on Monday,
    // after a rollover that held the number because nothing was trained.
    const rolled = { ...baseState(), liftWeekKey: W1, runDays: [run(W1)] };
    expectHttps(
      () =>
        at(rolled, {
          kind: "applyDeloadWeek",
          commandId: "cmd_replay_deload_001",
          expectedWeekNumber: 5,
          expectedWeekKey: W,
        }),
      "failed-precondition"
    );
    // Sent for the week it lands in, it is taken.
    expect(
      at(rolled, {
        kind: "applyDeloadWeek",
        commandId: "cmd_replay_deload_002",
        expectedWeekNumber: 5,
        expectedWeekKey: W1,
      }).currentPhase
    ).toBe("deload");
  });

  it("an easier week taken before Start next week keeps its Undo, and is not taken twice", () => {
    // Eased on Monday of week W, in lift week 5.
    const eased = at(
      { ...baseState(), liftWeekKey: W, runDays: [run(W)] },
      ease(W, "cmd_before_next_00001", { expectedWeekNumber: 5 })
    );
    // Lifts done by Thursday, "Start next week": the lifts are week 6 and
    // next calendar week's; this week's runs stay where they are (H21).
    const started = { ...eased, weekNumber: 6, liftWeekKey: W1 };
    expectHttps(
      () =>
        at(
          started,
          ease(W, "cmd_before_next_00002", {
            expectedWeekNumber: 6,
            runSwaps: [{ runDayId: `run-${W}-2`, templateId: "tempo_20" }],
          })
        ),
      "failed-precondition"
    );
    const undone = at(started, {
      kind: "revertEaseWeek",
      commandId: "cmd_before_next_00003",
      expectedWeekNumber: 6,
      expectedWeekKey: W,
    });
    expect(undone.runDays[0].templateId).toBe("tempo_40");
    expect("easeSnapshot" in undone).toBe(false);
  });

  it("reads a snapshot stored without a week by the week number, as before", () => {
    // Taken by the server before snapshots carried their week.
    const eased = at(runOnly(W), ease(W, "cmd_legacy_ease_00001"));
    const { weekKey: _weekKey, ...rest } = eased.easeSnapshot;
    const stored = { ...eased, easeSnapshot: { ...rest, weekNumber: 1 } };
    expectHttps(
      () => at(stored, ease(W, "cmd_legacy_ease_00002")),
      "failed-precondition"
    );
    const undone = at(stored, {
      kind: "revertEaseWeek",
      commandId: "cmd_legacy_ease_00003",
      expectedWeekNumber: 1,
      expectedWeekKey: W,
    });
    expect(undone.runDays[0].templateId).toBe("tempo_40");
  });
});
