/**
 * A finished session, as pure steps (Phase 1, item 2 of the training-engine
 * pass): the prescription the workout screen holds (`sessionPrescription`),
 * what it hands the plan (`toSessionProgression`), and the day marked done
 * (`markDayDone`). The save's transaction and the app's copy before the save
 * lands now share these instead of each writing them out, and a simulator
 * calls the same ones.
 *
 * Before the move, the app's copy marked the day before the progression and
 * the transaction after it. The two orders give the same plan because the
 * progression changes only the day's lifts; the last test here holds that.
 */
import { describe, it, expect } from "vitest";
import { sessionDayContext, sessionDayFor } from "../sessionDay";
import { lighterThan } from "../fullLoad";
import {
  applySessionProgression,
  sessionPrescription,
  toSessionProgression,
  type SessionPrescription,
} from "../sessionCompletion";
import { markDayDone } from "@/lib/workoutCompletion";
import {
  normalizeProgramState,
  type ProgramExercise,
  type ProgramState,
} from "../programTypes";

const squat: ProgramExercise = {
  instanceId: "squat-1",
  exerciseId: "squat",
  name: "Squat",
  movementCategory: "knee_dominant",
  sets: 3,
  reps: 5,
  weight: 100,
  progressionType: "linear",
} as ProgramExercise;

const bench: ProgramExercise = {
  instanceId: "bench-1",
  exerciseId: "bench-press",
  name: "Bench press",
  movementCategory: "horizontal_push",
  sets: 3,
  reps: 8,
  weight: 60,
  progressionType: "double",
} as ProgramExercise;

const plan = (override?: number): ProgramState =>
  normalizeProgramState({
    weekNumber: 2,
    currentPhase: "progression",
    splitType: "full_body",
    workouts: [
      {
        dayName: "A",
        dayType: "full_body",
        completed: false,
        exercises: [squat],
      },
      {
        dayName: "B",
        dayType: "full_body",
        completed: false,
        exercises: [bench],
      },
    ],
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    updatedAt: 0,
    ...(override === undefined ? {} : { nextWorkoutOverride: override }),
  } as unknown as ProgramState);

describe("markDayDone", () => {
  it("marks the day done by the saved session, and not skipped", () => {
    const before = plan();
    before.workouts[0] = { ...before.workouts[0], skipped: true };
    const after = markDayDone(before, 0, "programme-c1");
    expect(after.workouts[0]).toMatchObject({
      completed: true,
      skipped: false,
      completedWorkoutId: "programme-c1",
    });
    expect(after.workouts[1]).toBe(before.workouts[1]);
    // The lifts are the same objects: the transaction tells the lifts the
    // session moved by comparing them with the plan it read.
    expect(after.workouts[0].exercises).toBe(before.workouts[0].exercises);
  });

  it("stops the day being the one chosen to come next, and only that day", () => {
    expect("nextWorkoutOverride" in markDayDone(plan(0), 0, "w")).toBe(false);
    expect(markDayDone(plan(1), 0, "w").nextWorkoutOverride).toBe(1);
  });

  it("leaves the plan it is given as it was", () => {
    const before = plan(0);
    const copy = JSON.stringify(before);
    markDayDone(before, 0, "w");
    expect(JSON.stringify(before)).toBe(copy);
  });
});

describe("sessionPrescription", () => {
  it("sets out the day's lifts as planned, as a copy of its own", () => {
    const day = plan().workouts[0];
    const prescription = sessionPrescription(day, "c1");
    expect(prescription.dayName).toBe("A");
    expect(prescription.exercises).toEqual(day.exercises);
    expect(prescription.progressionBaseline).toEqual(day.exercises);
    prescription.exercises[0].weight = 1;
    expect(day.exercises[0].weight).toBe(100);
  });

  it("undoes an older draft's provisional progression for the same session", () => {
    const moved = {
      ...squat,
      weight: 102.5,
      sessionProgression: { id: "c1", baseline: squat },
    } as ProgramExercise;
    const prescription = sessionPrescription(
      { dayName: "A", exercises: [moved] },
      "c1"
    );
    expect(prescription.exercises[0].weight).toBe(100);
    expect(prescription.exercises[0].sessionProgression).toBeUndefined();
    expect(prescription.progressionBaseline[0]).toEqual(squat);
    // Another session's leftovers are only dropped, not undone.
    const other = sessionPrescription(
      { dayName: "A", exercises: [moved] },
      "c2"
    );
    expect(other.exercises[0].weight).toBe(102.5);
  });

  it("judges progression against Train's baseline where it passes one", () => {
    const lighter = { ...squat, weight: 95 };
    const prescription = sessionPrescription(
      { dayName: "A", exercises: [squat, bench] },
      "c1",
      [lighter]
    );
    expect(prescription.progressionBaseline).toEqual([lighter, bench]);
    expect(prescription.exercises[0].weight).toBe(100);
  });
});

describe("toSessionProgression", () => {
  const prescription = sessionPrescription(plan().workouts[0], "c1");
  const setLogs = [[{ weight: 100, reps: 5, completed: true }]];

  it("hands the plan the session's own day, sets and variant", () => {
    expect(
      toSessionProgression({
        completionId: "c1",
        date: "2026-09-10",
        prescription,
        setLogs,
        sessionVariant: "express45",
      })
    ).toEqual({
      completionId: "c1",
      date: "2026-09-10",
      prescription,
      setLogs,
      sessionVariant: "express45",
    });
  });

  it("says after a hard run only when there was one", () => {
    const progression = (afterHardRun?: boolean) =>
      toSessionProgression({
        completionId: "c1",
        date: "2026-09-10",
        prescription,
        setLogs,
        afterHardRun,
      });
    expect(progression(true)?.afterHardRun).toBe(true);
    expect(progression(false)).not.toHaveProperty("afterHardRun");
    expect(progression(undefined)).not.toHaveProperty("afterHardRun");
  });

  it("hands over nothing for a day marked done without a session", () => {
    expect(
      toSessionProgression({ completionId: "c1", date: "2026-09-10", setLogs })
    ).toBeUndefined();
  });
});

describe("a finished session, applied", () => {
  it.each([
    ["every set at the target", [5, 5, 5]],
    ["a set short", [5, 5, 4]],
    ["every set short", [4, 4, 4]],
  ])(
    "gives the same plan marked before or after its progression (%s)",
    (_label, reps) => {
      const before = plan(0);
      const progression = toSessionProgression({
        completionId: "c1",
        date: "2026-09-10",
        prescription: sessionPrescription(before.workouts[0], "c1"),
        setLogs: [reps.map((r) => ({ weight: 100, reps: r, completed: true }))],
      })!;
      const progressedFirst = markDayDone(
        applySessionProgression(before, 0, progression),
        0,
        "programme-c1"
      );
      const markedFirst = applySessionProgression(
        markDayDone(before, 0, "programme-c1"),
        0,
        progression
      );
      expect(markedFirst).toEqual(progressedFirst);
      expect(progressedFirst.workouts[0].completed).toBe(true);
      // Not a vacuous agreement: the session moved the lift's record.
      expect(progressedFirst.workouts[0].exercises[0]).not.toEqual(
        before.workouts[0].exercises[0]
      );
    }
  );
});

describe("leg lifts at half weight beside Sunday's long run", () => {
  /** A squat and a bench on the one day. */
  const fullBody = (): ProgramState => {
    const state = plan();
    return normalizeProgramState({
      ...state,
      workouts: [
        { ...state.workouts[0], exercises: [squat, bench] },
        state.workouts[1],
      ],
    });
  };
  const DATE = "2026-09-14";
  const beside = (state: ProgramState) => ({
    ...sessionDayContext(state, null),
    besideLongRun: 0,
  });
  const finished = (
    state: ProgramState,
    sets: { weight: number; reps: number }[],
    change: (
      ex: SessionPrescription["exercises"]
    ) => SessionPrescription["exercises"] = (ex) => ex,
    swaps?: SessionPrescription["swaps"]
  ) => {
    const day = state.workouts[0];
    const ran = sessionDayFor(day, 0, "full", beside(state));
    const prescription = sessionPrescription(ran, "c1", day.exercises);
    return applySessionProgression(state, 0, {
      completionId: "c1",
      date: DATE,
      prescription: {
        ...prescription,
        exercises: change(prescription.exercises),
        ...(swaps ? { swaps } : {}),
      },
      setLogs: [
        sets.map((set) => ({ ...set, completed: true })),
        [0, 1, 2].map(() => ({ weight: 60, reps: 8, completed: true })),
      ],
    }).workouts[0].exercises;
  };

  it("are opened that day only, on that session only", () => {
    const state = fullBody();
    const day = state.workouts[0];
    const [leg, upper] = sessionDayFor(day, 0, "full", beside(state)).exercises;
    expect(leg.weight).toBe(50);
    expect(leg.sets).toBe(3);
    expect(upper.name).toBe("Bench press");
    expect(upper).toBe(day.exercises[1]);
    expect(sessionDayFor(day, 1, "full", beside(state))).toBe(day);
    expect(sessionDayFor(day, 0, "full", sessionDayContext(state, null))).toBe(
      day
    );
  });

  it.each([
    ["every rep", 5],
    ["reps missed", 2],
  ])(
    "leave the plan's weight and its record alone with %s, and the other lifts move on",
    (_, reps) => {
      const state = fullBody();
      const [leg, upper] = finished(
        state,
        [0, 1, 2].map(() => ({ weight: 50, reps }))
      );
      expect(leg).toEqual(state.workouts[0].exercises[0]);
      expect(upper.performanceHistory?.length).toBeGreaterThan(0);
    }
  );

  it("follow the person up, when they lifted more than the plan anyway", () => {
    const [leg] = finished(
      fullBody(),
      [0, 1, 2].map(() => ({ weight: 105, reps: 5 }))
    );
    expect(leg.weight).toBe(105);
    expect(leg.preDeloadWeight).toBeUndefined();
  });

  it("are saved as lighter than the plan's, so next time is a usual weight and not a gain", () => {
    const state = fullBody();
    const day = state.workouts[0];
    const [leg] = sessionDayFor(day, 0, "full", beside(state)).exercises;
    expect(lighterThan(leg, day.exercises[0])).toEqual({
      weightKg: 100,
      reps: 5,
    });
  });

  it("keep a swap in the plan at its full weight", () => {
    const [leg] = finished(
      fullBody(),
      [0, 1, 2].map(() => ({ weight: 60, reps: 5 })),
      ([, ...rest]) => [
        {
          ...squat,
          exerciseId: "leg-press",
          name: "Leg press",
          weight: 60,
          preDeloadWeight: 120,
        },
        ...rest,
      ],
      [{ index: 0, keep: true }] as SessionPrescription["swaps"]
    );
    expect(leg.exerciseId).toBe("leg-press");
    expect(leg.weight).toBe(120);
    expect(leg.preDeloadWeight).toBeUndefined();
  });
});

describe("pain on running and the day's lifts", () => {
  it.each(["sore", "stopped", "ladder"] as const)(
    "protects only lower-body work during %s, without a miss or a permanent change",
    (kind) => {
      const state = plan();
      state.runPlan = {
        mode: "rolling",
        pause: { kind, since: "2026-09-07", askedWeek: "2026-09-07" },
      } as ProgramState["runPlan"];
      const day = state.workouts[0];
      const ctx = sessionDayContext(state, null);
      const adjusted = sessionDayFor(day, 0, "full", ctx);
      const [leg, upper] = adjusted.exercises;
      expect(leg.weight).toBe(kind === "stopped" ? 50 : 85);
      expect(leg.sets).toBe(2);
      expect(upper).toEqual(day.exercises[1]);
      expect(day.exercises[0].weight).toBe(100);
      for (const variant of [
        "express30",
        "easier_today",
        "time_budget",
      ] as const) {
        const trimmed = sessionDayFor(day, 0, variant, ctx);
        expect(trimmed.exercises[0].weight).toBe(leg.weight);
        expect(trimmed.exercises[0].sets).toBeLessThanOrEqual(leg.sets);
      }
      const result = applySessionProgression(state, 0, {
        completionId: "c1",
        date: "2026-09-10",
        prescription: sessionPrescription(adjusted, "c1", day.exercises),
        setLogs: [[{ weight: leg.weight, reps: 4, completed: true }]],
      });
      expect(result.workouts[0].exercises[0]).toEqual(day.exercises[0]);
      const usual = sessionDayContext({ ...state, runPlan: undefined }, null);
      expect(sessionDayFor(day, 0, "full", usual)).toBe(day);
      const done = { ...day, completed: true };
      expect(sessionDayFor(done, 0, "full", ctx)).toBe(done);
    }
  );
});
