import { describe, it, expect } from "vitest";
import {
  applyProgression,
  applyDeload,
  advanceWeek,
  generateProgram,
  expectedDayCount,
  goalProfileFor,
  dedupeDayExercises,
  splitRationale,
} from "../programEngine";
import {
  generateWeekPrescription,
  isCycleEndWeek,
  lighterWeekAllowed,
} from "../weekPrescription";
import { exerciseBank } from "../variationBank";
import { roleRepsFor } from "../roleTable";
import { EXERCISES, isBodyweightExerciseId } from "@/lib/exercises";
import type {
  PrimaryGoal,
  ProgramExercise,
  ProgramState,
  WorkoutDay,
} from "../programTypes";

/**
 * Mark the week as actually trained before rolling out of it.
 *
 * `advanceWeek` only applies a deload to a week that has a completed
 * session — a week nobody trained accumulated no fatigue to dissipate, and
 * cutting its sets/loads hands a returning user a reduced plan. So a fixture
 * that wants to observe the deload has to represent a week the user trained.
 *
 * Every generated fixture here starts with `completed: false` on every day,
 * which is correct for a freshly-built week and wrong for one being rolled
 * out of after four weeks of training. The flag was simply unread before, so
 * the mesocycle tests were exercising real mechanisms against a precondition
 * production cannot produce. `advanceWeek` resets the flag for the new week,
 * so a multi-week chain re-marks between each step — which is what a real
 * user's weeks look like.
 */
function trained<T extends { workouts: WorkoutDay[] }>(state: T): T {
  return {
    ...state,
    workouts: state.workouts.map((d) => ({ ...d, completed: true })),
  };
}

function makeTestExercise(
  overrides: Partial<ProgramExercise> = {}
): ProgramExercise {
  return {
    name: "Bench Press",
    exerciseId: "bench-press",
    movementCategory: "horizontal_push",
    sets: 3,
    reps: 6,
    baseReps: 6,
    weight: 60,
    progressionType: "double",
    lastSuccessfulWeight: 60,
    lastAttemptedWeight: 60,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
    ...overrides,
  };
}

function makeBodyweightExercise(
  overrides: Partial<ProgramExercise> = {}
): ProgramExercise {
  return makeTestExercise({
    name: "Pull-ups",
    exerciseId: "pull-ups",
    movementCategory: "vertical_pull",
    weight: 0,
    lastSuccessfulWeight: 0,
    lastAttemptedWeight: 0,
    reps: 8,
    ...overrides,
  });
}

// ── Double Progression ──────────────────────────

describe("isCycleEndWeek — programme_complete badge trigger", () => {
  it("is true on deload weeks (every 4th — the mesocycle end)", () => {
    for (const w of [4, 8, 12, 16, 52]) {
      expect(isCycleEndWeek(w)).toBe(true);
      // Stays in lockstep with the periodization schedule itself.
      expect(generateWeekPrescription(w).deload).toBe(true);
    }
  });

  it("is false on progression weeks", () => {
    for (const w of [1, 2, 3, 5, 6, 7, 9]) {
      expect(isCycleEndWeek(w)).toBe(false);
    }
  });

  it("is false for a 0/invalid week (no completion to credit)", () => {
    expect(isCycleEndWeek(0)).toBe(false);
  });
});

describe("applyProgression — double progression", () => {
  it("does NOT increase weight when reps meet target but don't hit ceiling", () => {
    const ex = makeTestExercise({ reps: 6, weight: 60 });
    // Hit exactly 6 reps (target) — should succeed but NOT increase weight yet
    const result = applyProgression(ex, 6, 60, false);
    expect(result.weight).toBe(60); // stays same — accumulating reps
    expect(result.consecutiveFailures).toBe(0);
  });

  it("does NOT increase weight when reps exceed target by 1", () => {
    const ex = makeTestExercise({ reps: 6, weight: 60 });
    const result = applyProgression(ex, 7, 60, false);
    expect(result.weight).toBe(60); // still accumulating — ceiling is reps+2=8
  });

  it("increases weight when reps hit ceiling (target + 2)", () => {
    const ex = makeTestExercise({ reps: 6, weight: 60 });
    // Hit 8 reps (6+2 = ceiling) — NOW increase weight
    const result = applyProgression(ex, 8, 60, false);
    expect(result.weight).toBe(62.5); // the barbell's 2.5 kg, for any goal
    expect(result.reps).toBe(6); // reset to base
  });

  it("lowers on the 2nd miss in a row (not the 1st): 10% lighter, the target as it was", () => {
    // Lift4 (7): the first miss holds, silently; the second lowers the lift
    // 10% on its step grid and records the weight to climb back to
    // (sessionSets.test.ts has the climb back).
    const ex = makeTestExercise({ reps: 7 });
    const result = applyProgression(ex, 4, 60, false);
    expect(result.consecutiveFailures).toBe(1);
    expect(result.weight).toBe(60);
    expect(result.reps).toBe(7);

    const result2 = applyProgression(result, 4, 60, false);
    expect(result2.consecutiveFailures).toBe(0);
    expect(result2.weight).toBe(55);
    expect(result2.reps).toBe(7);
    expect(result2.lowered).toEqual({
      exerciseId: "bench-press",
      from: 60,
      unit: "kg",
      target: 7,
    });
    expect(result2.plateauCount).toBe(1);
  });
});

// ── Bodyweight Progression ──────────────────────

describe("applyProgression — bodyweight exercises", () => {
  /* These two used to pin the legacy range-less arm: the target moved only
     when the lifter SPONTANEOUSLY overshot by two, and then only to
     current + 1. `impliedDoubleRangeMax` retired that arm for rep movements
     (see rangelessDoubleProgression.test.ts for the writers that produce
     range-less doubles and the 12-session freeze it caused), so a range-less
     pull-up now follows the same contract a ranged one always did: next
     target is one past what was actually DONE, ceiling MAX_BODYWEIGHT_REPS. */
  it("sets the next target one past what was done", () => {
    const ex = makeBodyweightExercise({ reps: 8 });
    const result = applyProgression(ex, 10, 0, false);
    expect(result.weight).toBe(0); // stays bodyweight
    expect(result.reps).toBe(11);
  });

  it("progresses on an exact-target session, not only on an overshoot", () => {
    const ex = makeBodyweightExercise({ reps: 8 });
    expect(applyProgression(ex, 8, 0, false).reps).toBe(9);
    const overOne = applyProgression(ex, 9, 0, false);
    expect(overOne.weight).toBe(0);
    expect(overOne.reps).toBe(10);
  });

  it("deloads by reducing rep target on consecutive failures", () => {
    const ex = makeBodyweightExercise({ reps: 8, consecutiveFailures: 2 });
    const result = applyProgression(ex, 5, 0, false);
    expect(result.reps).toBe(7); // reduced by 1
    expect(result.weight).toBe(0);
    expect(result.consecutiveFailures).toBe(0);
  });

  it("enforces minimum 4 reps on deload", () => {
    const ex = makeBodyweightExercise({ reps: 4, consecutiveFailures: 2 });
    const result = applyProgression(ex, 2, 0, false);
    expect(result.reps).toBe(4); // can't go below 4
  });

  /* This pinned the legacy arm on the linear path (10 done at a target of 8
     gave 9) while a fixed target met exactly stayed put for good. A fixed
     target now takes the range-less ceiling too, so the linear path
     follows the same contract as the double (bodyweightFixedTarget.test.ts). */
  it("also works for linear progression type", () => {
    const ex = makeBodyweightExercise({ progressionType: "linear", reps: 8 });
    const result = applyProgression(ex, 10, 0, false);
    expect(result.weight).toBe(0);
    expect(result.reps).toBe(11);
    expect(applyProgression(ex, 8, 0, false).reps).toBe(9);
  });
});

describe("applyProgression — uncalibrated loaded exercise", () => {
  it("promotes the first real logged load into the programme", () => {
    const exercise = makeTestExercise({
      exerciseId: "lat-pulldown",
      movementCategory: "vertical_pull",
      weight: 0,
      lastSuccessfulWeight: 0,
      lastAttemptedWeight: 0,
    });
    const out = applyProgression(exercise, exercise.reps, 35, false);
    expect(out.weight).toBe(35);
    expect(out.lastSuccessfulWeight).toBe(35);
    expect(out.lastAttemptedWeight).toBe(35);
  });
});

// ── RPE autoregulation (D-LIFT-6) ───────────────

describe("applyProgression — RPE autoregulation", () => {
  it("HOLDS load when the completed set was at RPE ≥ 9.5 (double)", () => {
    const ex = makeTestExercise({ reps: 6, weight: 60 });
    // hit ceiling (8 reps) but at maximal effort → no weight increase
    const held = applyProgression(ex, 8, 60, false, 10);
    expect(held.weight).toBe(60); // held
    expect(held.consecutiveFailures).toBe(0); // still a success, not a failure
    // same set at a sub-maximal RPE → normal weight increase
    const up = applyProgression(ex, 8, 60, false, 8);
    expect(up.weight).toBe(62.5);
  });

  it("HOLDS the linear step at RPE ≥ 9.5", () => {
    const ex = makeTestExercise({
      progressionType: "linear",
      reps: 6,
      weight: 60,
    });
    expect(applyProgression(ex, 6, 60, false, 9.5).weight).toBe(60);
    expect(applyProgression(ex, 6, 60, false, 7).weight).toBe(62.5);
  });

  it("progresses normally when no RPE is logged (back-compat)", () => {
    const ex = makeTestExercise({ reps: 6, weight: 60 });
    expect(applyProgression(ex, 8, 60, false).weight).toBe(62.5);
  });
});

// ── Bodyweight rep cap (D-LIFT-11) ──────────────

describe("applyProgression — bodyweight rep cap", () => {
  it("caps the rep target at 20 and prompts adding load", () => {
    const ex = makeBodyweightExercise({ reps: 20 });
    const out = applyProgression(ex, 22, 0, false);
    expect(out.reps).toBe(20); // not 21 — capped
    expect(out.notes).toMatch(/add load/i);
  });

  it("still increments below the cap", () => {
    const ex = makeBodyweightExercise({ reps: 12 });
    // One past what was DONE (14), not one past the target — the range-aware
    // contract now applies to range-less bodyweight lifts too.
    const out = applyProgression(ex, 14, 0, false);
    expect(out.reps).toBe(15);
    expect(out.notes).toBeUndefined();
  });

  it("honours a generated rep-range ceiling below the global cap", () => {
    const ex = makeBodyweightExercise({ reps: 15, repRangeMax: 15 });
    const out = applyProgression(ex, 17, 0, false);
    expect(out.reps).toBe(15);
    expect(out.notes).toMatch(/15\+ reps/i);
  });
});

// ── Bodyweight range-aware climb ────────────────
//
// The range-aware double-progression arm (P1) was gated `!isBodyweight`, so a
// bodyweight main with an authored range fell through to the legacy
// +2-overshoot arm — and a compliant user who logs exactly the prescribed
// reps never overshoots. Measured by a 13-week emulation before the fix:
// pull-ups sat frozen at 4×6 the whole time while every loaded lift climbed.
// These pin the fix on BOTH progression types (the linear path had the same
// hole for running-goal 4-6 mains).

describe("applyProgression — bodyweight range-aware climb", () => {
  it("climbs on EXACT-target compliance when a range is authored (double)", () => {
    const ex = makeBodyweightExercise({
      reps: 6,
      baseReps: 6,
      repRangeMax: 10,
    });
    // Logged exactly the prescribed 6 — no overshoot. Pre-fix: frozen at 6.
    const out = applyProgression(ex, 6, 0, false, 8);
    expect(out.reps).toBe(7);
    expect(out.weight).toBe(0); // never invents load for a bodyweight move
  });

  it("prompts adding load at the top of the range instead of adding weight (double)", () => {
    const ex = makeBodyweightExercise({
      reps: 10,
      baseReps: 6,
      repRangeMax: 10,
    });
    const out = applyProgression(ex, 10, 0, false, 8);
    expect(out.reps).toBe(10); // holds at the ceiling — no reset-to-base
    expect(out.weight).toBe(0);
    expect(out.notes).toMatch(/10\+ reps.*add load/i);
  });

  it("climbs on exact-target compliance on the LINEAR path too (running 4-6 mains)", () => {
    const ex = makeBodyweightExercise({
      progressionType: "linear",
      reps: 4,
      baseReps: 4,
      repRangeMax: 6,
    });
    const mid = applyProgression(ex, 4, 0, true, 8);
    expect(mid.reps).toBe(5);
    const top = applyProgression(
      makeBodyweightExercise({
        progressionType: "linear",
        reps: 6,
        baseReps: 4,
        repRangeMax: 6,
      }),
      6,
      0,
      true,
      8
    );
    expect(top.reps).toBe(6);
    expect(top.notes).toMatch(/6\+ reps.*add load/i);
  });

  it("RPE ≥ 9.5 holds the climb without recording a failure", () => {
    const ex = makeBodyweightExercise({
      reps: 6,
      baseReps: 6,
      repRangeMax: 10,
    });
    const out = applyProgression(ex, 6, 0, false, 10);
    expect(out.reps).toBe(6); // held
    expect(out.consecutiveFailures).toBe(0); // success, not failure
  });

  it("timed holds keep the 5-second step and cap at the authored ceiling", () => {
    const hold = makeBodyweightExercise({
      exerciseId: "plank",
      name: "Plank",
      movementCategory: "core",
      reps: 40,
      baseReps: 40,
      repRangeMax: 60,
      repUnit: "seconds",
    });
    const stepped = applyProgression(hold, 40, 0, false, 8);
    expect(stepped.reps).toBe(45); // +5s, not +1
    const atTop = applyProgression(
      makeBodyweightExercise({
        exerciseId: "plank",
        name: "Plank",
        movementCategory: "core",
        reps: 60,
        baseReps: 40,
        repRangeMax: 60,
        repUnit: "seconds",
      }),
      60,
      0,
      false,
      8
    );
    expect(atTop.reps).toBe(60);
    expect(atTop.notes).toMatch(/add load/i);
  });

  it("13-week compliant emulation: the target climbs 6→10 then prompts — never freezes", () => {
    let ex = makeBodyweightExercise({
      reps: 6,
      baseReps: 6,
      repRangeMax: 10,
    });
    const trajectory: number[] = [];
    for (let week = 1; week <= 13; week++) {
      // The compliant user logs exactly what the card prescribes.
      ex = applyProgression(ex, ex.reps, 0, true, 8);
      trajectory.push(ex.reps);
    }
    // Climb phase: one rep per week to the top of the range…
    expect(trajectory.slice(0, 4)).toEqual([7, 8, 9, 10]);
    // …then stable at the ceiling with the add-load prompt, not a freeze at 6.
    expect(trajectory[12]).toBe(10);
    expect(ex.notes).toMatch(/add load/i);
    expect(ex.weight).toBe(0);
  });
});

// ── Day dedupe (D-LIFT-12) ──────────────────────

describe("dedupeDayExercises", () => {
  it("re-points a duplicate exercise id to another variation in the category", () => {
    const dup = makeTestExercise({
      exerciseId: "bench-press",
      movementCategory: "horizontal_push",
    });
    const out = dedupeDayExercises([
      {
        dayName: "Push",
        dayType: "push",
        completed: false,
        exercises: [dup, { ...dup }], // two bench-press on one day
      },
    ]);
    const ids = out[0].exercises.map((e) => e.exerciseId);
    expect(ids[0]).toBe("bench-press");
    expect(ids[1]).not.toBe("bench-press"); // re-pointed
    expect(new Set(ids).size).toBe(2); // no duplicate
  });

  it("leaves a day with no duplicates unchanged", () => {
    const a = makeTestExercise({ exerciseId: "bench-press" });
    const b = makeTestExercise({
      exerciseId: "squat",
      movementCategory: "knee_dominant",
    });
    const out = dedupeDayExercises([
      {
        dayName: "D",
        dayType: "full_body",
        completed: false,
        exercises: [a, b],
      },
    ]);
    expect(out[0].exercises.map((e) => e.exerciseId)).toEqual([
      "bench-press",
      "squat",
    ]);
  });
});

// ── No lift changes on its own (Lift4 (2)) ───────────────

describe("advanceWeek — a new cycle keeps every lift", () => {
  it("keeps an untrained accessory and a main into week 5", () => {
    const state: ProgramState = {
      goal: "recomp",
      currentPhase: "deload",
      weekNumber: 4,
      splitType: "upper_lower",
      updatedAt: 0,
      workouts: [
        {
          dayName: "Push",
          dayType: "push",
          completed: true,
          exercises: [
            makeTestExercise({ exerciseId: "bench-press", isAccessory: false }),
            makeTestExercise({
              exerciseId: "incline-db-press",
              movementCategory: "horizontal_push",
              isAccessory: true,
              performanceHistory: [],
            }),
          ],
        },
      ],
    };
    const out = advanceWeek(state, "intermediate");
    expect(out.weekNumber).toBe(5);
    expect(out.workouts[0].exercises.map((e) => e.exerciseId)).toEqual([
      "bench-press",
      "incline-db-press",
    ]);
  });
});

// ── Deload ──────────────────────────────────────

// ── advanceWeek ─────────────────────────────────

describe("advanceWeek", () => {
  const baseProgramState: ProgramState = {
    goal: "recomp",
    currentPhase: "progression",
    weekNumber: 3,
    splitType: "upper_lower",
    updatedAt: Date.now(),
    workouts: [
      {
        dayName: "Upper A",
        dayType: "upper",
        completed: true,
        exercises: [makeTestExercise({ sets: 4, weight: 80 })],
      },
    ],
  };

  it("a lighter week halves the sets once, from the plan's own numbers", () => {
    // Week 4 (4%4=0) is a lighter week for an intermediate on three days.
    const [day] = baseProgramState.workouts;
    const state = {
      ...baseProgramState,
      weekNumber: 3,
      workouts: [day, { ...day, dayName: "B" }, { ...day, dayName: "C" }],
    };
    const result = advanceWeek(state, "intermediate");
    expect(result.weekNumber).toBe(4);
    expect(result.currentPhase).toBe("deload");
    const ex = result.workouts[0].exercises[0];
    expect(ex.sets).toBe(2);
    expect(ex.weight).toBe(80);
  });

  it("a week of misses leaves next week's sets alone (Lift4 (13))", () => {
    // The fatigue shave is retired: misses are the lowering rule's
    // business, lift by lift, and the stored score is no longer computed.
    const state: ProgramState = {
      ...baseProgramState,
      weekNumber: 1,
      workouts: [
        {
          dayName: "Upper A",
          dayType: "upper",
          completed: true,
          exercises: [
            makeTestExercise({ sets: 6, consecutiveFailures: 1 }),
            makeTestExercise({ sets: 6, consecutiveFailures: 1 }),
            makeTestExercise({ sets: 6, consecutiveFailures: 1 }),
          ],
        },
      ],
    };
    const result = advanceWeek(state);
    expect(result.currentPhase).toBe("progression");
    expect(result.workouts[0].exercises.map((e) => e.sets)).toEqual([6, 6, 6]);
  });

  it("drops the retired keys a stored plan carries (App1 Q24)", () => {
    // Nothing reads them; the rollover is a whole-document write, so a
    // stored copy carried through it would be written back every week.
    const stored = {
      ...baseProgramState,
      fatigueScore: 7,
      plateauResponses: 2,
      templateId: "ppl_4day",
      recoveringMuscles: ["Chest"],
      runDays: [{ dayIndex: 1, templateId: "easy_30", completed: false }],
    } as unknown as ProgramState;
    const result = advanceWeek(stored);
    for (const key of [
      "fatigueScore",
      "plateauResponses",
      "templateId",
      "recoveringMuscles",
    ]) {
      expect(key in result).toBe(false);
    }
    // A run day's template is the run, and stays.
    expect(result.runDays?.[0]?.templateId).toBe("easy_30");
  });

  it("caps week number at 52 and recycles to 1 (L2)", () => {
    const state = { ...baseProgramState, weekNumber: 52 };
    const result = advanceWeek(state);
    expect(result.weekNumber).toBe(1); // recycled
  });

  it("does not recycle before 52", () => {
    const state = { ...baseProgramState, weekNumber: 51 };
    const result = advanceWeek(state);
    expect(result.weekNumber).toBe(52);
  });
});

// ── advanceWeek · the order carries over (Lift4) ─

describe("advanceWeek — the week opens with the session not reached", () => {
  /** A day whose one exercise is named after it, so a test can see that a
   *  session kept its own work wherever it moved. */
  function day(
    dayName: string,
    status: { completed?: boolean; skipped?: boolean } = {}
  ): WorkoutDay {
    return {
      dayName,
      dayType: "full_body",
      completed: status.completed ?? false,
      ...(status.skipped ? { skipped: true } : {}),
      exercises: [
        makeTestExercise({ name: `${dayName} lift`, exerciseId: dayName }),
      ],
    };
  }

  function week(
    workouts: WorkoutDay[],
    extra: Partial<ProgramState> = {}
  ): ProgramState {
    return {
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 1,
      splitType: "full_body",
      updatedAt: 0,
      workouts,
      ...extra,
    };
  }

  const names = (state: ProgramState) => state.workouts.map((d) => d.dayName);

  it("moves the session not reached to the front, the rest in order", () => {
    const next = advanceWeek(
      week([day("A", { completed: true }), day("B"), day("C")])
    );
    expect(names(next)).toEqual(["B", "C", "A"]);
    // Each session keeps its own work, and the new week starts undone.
    expect(next.workouts.map((d) => d.exercises[0].exerciseId)).toEqual([
      "B",
      "C",
      "A",
    ]);
    expect(next.workouts.every((d) => !d.completed && !d.skipped)).toBe(true);
  });

  it("carries each session's heavier or lighter role with it", () => {
    const next = advanceWeek(
      week([
        { ...day("A", { completed: true }), dayRole: "heavy" },
        { ...day("B"), dayRole: "moderate" },
        { ...day("C"), dayRole: "pump" },
      ])
    );
    expect(next.workouts.map((d) => [d.dayName, d.dayRole])).toEqual([
      ["B", "moderate"],
      ["C", "pump"],
      ["A", "heavy"],
    ]);
  });

  it("passes over a skipped session, as Train's Up next does", () => {
    const next = advanceWeek(
      week([
        day("A", { completed: true }),
        day("B", { skipped: true }),
        day("C"),
      ])
    );
    expect(names(next)).toEqual(["C", "A", "B"]);
  });

  it("opens with a session chosen with Make this next", () => {
    const next = advanceWeek(
      week([day("A", { completed: true }), day("B"), day("C"), day("D")], {
        nextWorkoutOverride: 2,
      })
    );
    expect(names(next)).toEqual(["C", "D", "A", "B"]);
    // The choice named a position in last week's order, so it goes.
    expect(next.nextWorkoutOverride).toBeUndefined();
  });

  it("keeps the order when every session was done or skipped", () => {
    const next = advanceWeek(
      week([
        day("C", { completed: true }),
        day("A", { skipped: true }),
        day("B", { completed: true }),
      ])
    );
    expect(names(next)).toEqual(["C", "A", "B"]);
  });

  it("keeps the order when the first session was still next", () => {
    expect(names(advanceWeek(week([day("A"), day("B"), day("C")])))).toEqual([
      "A",
      "B",
      "C",
    ]);
  });

  it("archives the week in the order it was trained", () => {
    const next = advanceWeek(
      week([day("A", { completed: true }), day("B"), day("C")])
    );
    expect(next.weekHistory?.at(-1)?.workouts.map((d) => d.dayName)).toEqual([
      "A",
      "B",
      "C",
    ]);
  });

  it("does not double a missed session up to catch up", () => {
    const next = advanceWeek(
      week([day("A", { completed: true }), day("B"), day("C")])
    );
    expect(next.workouts).toHaveLength(3);
  });

  it("keeps Lift4's opening session while keeping leg days off the long run's eve on rollover", () => {
    const upper = (name: string, completed = false): WorkoutDay => ({
      dayName: name,
      dayType: "upper",
      completed,
      exercises: [
        makeTestExercise({
          name: "Bench Press",
          exerciseId: "bench-press",
          movementCategory: "horizontal_push",
          sets: 4,
        }),
      ],
    });
    const legs = (name: string, completed = false): WorkoutDay => ({
      dayName: name,
      dayType: "lower",
      completed,
      exercises: [
        makeTestExercise({
          name: "Back Squat",
          exerciseId: "barbell-squat",
          movementCategory: "knee_dominant",
          sets: 4,
        }),
        makeTestExercise({
          name: "Romanian Deadlift",
          exerciseId: "romanian-deadlift",
          movementCategory: "hip_dominant",
          sets: 4,
        }),
      ],
    });
    // Mon lift (0), Wed lift (1), Fri lift (2) -> Sat run (long run, day 6).
    const schedule = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "rest" },
      { day: 5, type: "lift" },
      { day: 6, type: "run" },
    ];
    // Original order: [Legs, Push, Pull]. User completed Legs (Mon), missed Push & Pull.
    // Raw rotation puts [Push, Pull, Legs] -> Legs lands on Friday (eve of Saturday long run)!
    const next = advanceWeek(
      week([legs("Legs", true), upper("Push"), upper("Pull")]),
      "intermediate",
      undefined,
      null,
      { weekSchedule: schedule }
    );
    // Push stays first (Lift4), while Legs moves away from index 2 (Friday long-run eve).
    expect(names(next)[0]).toBe("Push");
    expect(names(next)[2]).not.toBe("Legs");

    // Pgm9 STATUS (owner): a week finished as planned keeps its order, even
    // one that puts the legs on the long run's eve. The order is the one the
    // person has; the clash is the note (Lift4 (10)), not a reshuffle.
    const finished = advanceWeek(
      week([upper("Push", true), upper("Pull", true), legs("Legs", true)]),
      "intermediate",
      undefined,
      null,
      { weekSchedule: schedule }
    );
    expect(names(finished)).toEqual(["Push", "Pull", "Legs"]);
  });

  /* Pgm9 STATUS (owner): the rollover's reorder weighs back-to-back days as
     setup does. Weighing the run eves alone, it put the squat day and the
     deadlift day side by side in 23 of the owner's 34 printed weeks. */
  describe("the rollover keeps a squat day and a deadlift day apart", () => {
    const session = (
      name: string,
      lifts: [string, WorkoutDay["exercises"][number]["movementCategory"]][],
      status: { completed?: boolean; skipped?: boolean } = {}
    ): WorkoutDay => ({
      dayName: name,
      dayType: "strength",
      completed: status.completed ?? false,
      ...(status.skipped ? { skipped: true } : {}),
      exercises: lifts.map(([exerciseId, movementCategory]) =>
        makeTestExercise({
          name: exerciseId,
          exerciseId,
          movementCategory,
          sets: 4,
        })
      ),
    });
    const upperA = (s = {}) =>
      session(
        "Upper A",
        [
          ["bench-press", "horizontal_push"],
          ["barbell-row", "horizontal_pull"],
        ],
        s
      );
    const upperB = (s = {}) =>
      session(
        "Upper B",
        [
          ["overhead-press", "vertical_push"],
          ["lat-pulldown", "vertical_pull"],
        ],
        s
      );
    const squatDay = (s = {}) =>
      session(
        "Squat",
        [
          ["barbell-squat", "knee_dominant"],
          ["leg-press", "knee_dominant"],
        ],
        s
      );
    const deadliftDay = (s = {}) =>
      session(
        "Deadlift",
        [
          ["deadlift", "hip_dominant"],
          ["romanian-deadlift", "hip_dominant"],
        ],
        s
      );
    // The evaluation's E: lifts Monday, Tuesday, Wednesday and Friday;
    // quality runs Thursday and Saturday, the long run Sunday.
    const schedule = [
      { day: 0, type: "run" },
      { day: 1, type: "lift" },
      { day: 2, type: "lift" },
      { day: 3, type: "lift" },
      { day: 4, type: "run" },
      { day: 5, type: "lift" },
      { day: 6, type: "run" },
    ];

    it("does not put the squat day the day after the opening deadlift day", () => {
      // Only Upper A was done: the week opens with the deadlift day (the
      // session not reached is the plan's fourth, Lift4 (11)).
      const next = advanceWeek(
        week([
          upperA({ completed: true }),
          squatDay({ completed: true }),
          upperB({ completed: true }),
          deadliftDay(),
        ]),
        "intermediate",
        undefined,
        null,
        { weekSchedule: schedule, qualityRunDays: [4, 6] }
      );
      expect(names(next)[0]).toBe("Deadlift");
      // Tuesday (index 1) would stack the two leg days; Wednesday and
      // Friday are each a quality run's eve, and one of them takes it.
      expect(names(next)[1]).not.toBe("Squat");
      expect(names(next).slice(2)).toContain("Squat");
    });

    it("responds to a new fast Wednesday even after all lifts were completed", () => {
      const weekSchedule = [
        { day: 1, type: "lift" },
        { day: 3, type: "run" },
        { day: 4, type: "lift" },
        { day: 5, type: "lift" },
        { day: 0, type: "run" },
      ];
      const previous = trained(week([upperA(), deadliftDay(), upperB()]));
      const wednesday = {
        dayIndex: 3,
        type: "intervals",
        templateId: "fartlek_30",
      };
      const long = { dayIndex: 0, type: "long", templateId: "long_10k" };
      const next = advanceWeek(previous, "intermediate", "2026-07-20", null, {
        weekSchedule,
        nextRunDays: [long, wednesday],
      });
      expect(names(next)[1]).not.toBe("Deadlift");
      expect(names(next).sort()).toEqual(["Deadlift", "Upper A", "Upper B"]);
      expect(names(previous)).toEqual(["Upper A", "Deadlift", "Upper B"]);
      for (const easier of [
        { userOverride: "easy_30" },
        { status: "skipped" as const, skipReason: "crowded" as const },
      ]) {
        expect(
          names(
            advanceWeek(previous, "intermediate", "2026-07-20", null, {
              weekSchedule,
              nextRunDays: [long, { ...wednesday, ...easier }],
            })
          )
        ).toEqual(names(previous));
      }
    });

    it("uses the Sunday just run, not a future long run or a rejected record, for Monday", () => {
      const weekSchedule = [
        { day: 1, type: "lift" },
        { day: 4, type: "lift" },
        { day: 0, type: "run" },
      ];
      const previous = trained(week([squatDay(), upperA()]));
      const saved = {
        date: "2026-07-19",
        duration: 5100,
        distance: 10000,
        activityType: "long",
      };
      const options = {
        weekSchedule,
        nextRunDays: [{ dayIndex: 0, type: "long", templateId: "long_10k" }],
      };
      for (const recentRuns of [
        [],
        [{ ...saved, isInvalid: true }],
        [{ ...saved, savedAnyway: true }],
        [{ ...saved, activityType: "easy" }],
        [{ ...saved, date: "2026-07-12" }],
      ]) {
        expect(
          names(
            advanceWeek(previous, "intermediate", "2026-07-20", null, {
              ...options,
              recentRuns,
            })
          )
        ).toEqual(["Squat", "Upper A"]);
      }
      const actual = { ...options, recentRuns: [saved] };
      expect(
        names(advanceWeek(previous, "intermediate", "2026-07-20", null, actual))
      ).toEqual(["Upper A", "Squat"]);
      // "Make this next" and an unfinished rotation still own the opener.
      const chosen = week([upperA(), squatDay()], { nextWorkoutOverride: 1 });
      expect(
        names(
          advanceWeek(chosen, "intermediate", "2026-07-20", null, actual)
        )[0]
      ).toBe("Squat");
    });

    it("prefers an upper or mixed session in a new race week without overriding a choice", () => {
      const race = { weekIndex: 9, totalWeeks: 10, distance: "10k" as const };
      const single = (previous: ProgramState) => {
        const next = advanceWeek(previous, "intermediate", "2026-07-20", race);
        expect(next.raceWeek).toBe("race");
        return next.workouts
          .filter((day) => !day.skipped)
          .map((day) => day.dayName);
      };
      const legs = { ...squatDay(), dayType: "legs" };
      const upper = { ...upperA(), dayType: "upper" };
      const mixed = {
        ...squatDay(),
        dayType: "full_body",
        dayName: "Mixed",
        exercises: [...legs.exercises, ...upper.exercises],
      };
      expect(single(trained(week([legs, mixed, upper])))).toEqual(["Upper A"]);
      expect(single(trained(week([legs, mixed])))).toEqual(["Mixed"]);
      expect(single(trained(week([legs])))).toEqual(["Squat"]);
      expect(single(week([upper, legs], { nextWorkoutOverride: 1 }))).toEqual([
        "Squat",
      ]);
    });

    it("leaves a week finished as planned in its order", () => {
      const next = advanceWeek(
        week([
          deadliftDay({ completed: true }),
          upperA({ completed: true }),
          squatDay({ completed: true }),
          upperB({ completed: true }),
        ]),
        "intermediate",
        undefined,
        null,
        { weekSchedule: schedule, qualityRunDays: [4, 6] }
      );
      expect(names(next)).toEqual(["Deadlift", "Upper A", "Squat", "Upper B"]);
    });

    it("rotates a week with no lift on a run's eve as it always did", () => {
      // A lifter with no runs: the rotation alone (Lift4 (11)).
      const liftsOnly = [
        { day: 0, type: "rest" },
        { day: 1, type: "lift" },
        { day: 2, type: "lift" },
        { day: 3, type: "lift" },
        { day: 4, type: "rest" },
        { day: 5, type: "lift" },
        { day: 6, type: "rest" },
      ];
      const next = advanceWeek(
        week([
          upperA({ completed: true }),
          squatDay({ completed: true }),
          upperB(),
          deadliftDay(),
        ]),
        "intermediate",
        undefined,
        null,
        { weekSchedule: liftsOnly }
      );
      expect(names(next)).toEqual(["Upper B", "Deadlift", "Upper A", "Squat"]);
    });
  });
});

// ── PPL×2 Deep Copy ─────────────────────────────

describe("generateProgram — PPL×2", () => {
  it("Legs B has independent exercise objects from Legs A (H2)", () => {
    // Day names were renamed in W1a from "Legs"/"Legs B" to emphasis labels.
    const { workouts } = generateProgram(6);
    const legsA = workouts.find((d) => d.dayName === "Legs — Squat Focus");
    const legsB = workouts.find((d) => d.dayName === "Legs — Deadlift Focus");
    expect(legsA).toBeDefined();
    expect(legsB).toBeDefined();
    // Exercises should be separate objects
    legsA!.exercises[0].weight = 999;
    expect(legsB!.exercises[0].weight).not.toBe(999);
  });
});

// ── Weekly Prescription ─────────────────────────

describe("generateWeekPrescription", () => {
  it("every 4th week is a deload, and no other week is", () => {
    for (let w = 1; w <= 12; w++) {
      expect(generateWeekPrescription(w).deload).toBe(w % 4 === 0);
    }
  });

  /* ─── reachability guard (D8) ──────────────────────────────────
     This replaces a test called "non-deload weeks have increasing
     intensity", which asserted that `intensityMultiplier` stepped
     1.025 → 1.05 → 1.075. That test passed for the entire life of
     the field while the behaviour it described reached NO user:
     nothing in src/ or functions/ ever read the value, and
     `advanceWeek` branches only on `.deload`. A green test named
     after a behaviour nobody could experience is worse than no
     test, because it is cited as evidence the behaviour exists.

     So the pin is now on the SHAPE. A field here is either consumed
     or it is decoration; if you add one, this fails and you have to
     wire a reader in the same change. ADR-0008's rule applied to a
     value rather than a mirror — reachability over prose. ── */
  it("returns only fields that something actually reads", () => {
    expect(Object.keys(generateWeekPrescription(3)).sort()).toEqual([
      "deload",
      "week",
    ]);
  });
});

// ── M7: baseReps drift prevention ───────────────

describe("applyProgression — baseReps anchor (M7)", () => {
  it("resets to baseReps on weight increase, not drifted reps", () => {
    // Simulate a scenario where reps have drifted to 8 but baseReps is 6
    const ex = makeTestExercise({ reps: 8, baseReps: 6, weight: 60 });
    // Hit ceiling (8+2=10) → weight increase, reps should reset to baseReps=6
    const result = applyProgression(ex, 10, 60, false);
    expect(result.weight).toBe(62.5);
    expect(result.reps).toBe(6); // reset to baseReps, not 8
  });

  it("resets to baseReps in linear progression too", () => {
    const ex = makeTestExercise({
      progressionType: "linear",
      reps: 14,
      baseReps: 12,
      weight: 30,
    });
    // The target met on every set: a step, the barbell's 2.5 kg.
    const result = applyProgression(ex, 14, 30, false);
    expect(result.weight).toBe(32.5);
    expect(result.reps).toBe(12); // baseReps anchor — the subject of this test
  });

  it("falls back to exercise.reps when baseReps is undefined (backward compat)", () => {
    const ex = makeTestExercise({ reps: 6, weight: 60 });
    delete (ex as unknown as Record<string, unknown>).baseReps;
    const result = applyProgression(ex, 8, 60, false);
    expect(result.weight).toBe(62.5);
    expect(result.reps).toBe(6); // falls back to exercise.reps
  });

  it("generated exercises have baseReps set", () => {
    const { workouts } = generateProgram(3);
    for (const day of workouts) {
      for (const ex of day.exercises) {
        expect(ex.baseReps).toBeDefined();
        expect(ex.baseReps).toBe(ex.reps);
      }
    }
  });
});

// ── M8: Legs B differentiation ──────────────────

describe("generateProgram — Legs B differentiation (M8)", () => {
  // Day names were renamed in W1a from "Legs"/"Legs B" to emphasis labels.
  const LEGS_A = "Legs — Squat Focus";
  const LEGS_B = "Legs — Deadlift Focus";

  it("Legs B leads with hip-dominant, Legs A leads with knee-dominant", () => {
    const { workouts } = generateProgram(6);
    const legsA = workouts.find((d) => d.dayName === LEGS_A);
    const legsB = workouts.find((d) => d.dayName === LEGS_B);
    expect(legsA).toBeDefined();
    expect(legsB).toBeDefined();
    // Legs A first exercise is knee_dominant (squat)
    expect(legsA!.exercises[0].movementCategory).toBe("knee_dominant");
    // Legs B first exercise is hip_dominant (deadlift variant)
    expect(legsB!.exercises[0].movementCategory).toBe("hip_dominant");
  });

  it("Legs B has different exercise order from Legs A", () => {
    const { workouts } = generateProgram(6);
    const legsA = workouts.find((d) => d.dayName === LEGS_A)!;
    const legsB = workouts.find((d) => d.dayName === LEGS_B)!;
    const categoriesA = legsA.exercises.map((e) => e.movementCategory);
    const categoriesB = legsB.exercises.map((e) => e.movementCategory);
    // First two exercises should be in opposite order
    expect(categoriesA[0]).toBe("knee_dominant");
    expect(categoriesA[1]).toBe("hip_dominant");
    expect(categoriesB[0]).toBe("hip_dominant");
    expect(categoriesB[1]).toBe("knee_dominant");
  });

  it("7-day target caps to 6 and still emits differentiated Legs B", () => {
    // W1a: chooseSplit caps at 6 hard days instead of returning ppl_x2_fb.
    // A user requesting 7 lift days gets the 6-day ppl_x2 split and the
    // scheduler fills the 7th weekday as active rest. The differentiated
    // Legs B is still emitted as the 6th workout.
    const { workouts } = generateProgram(7);
    expect(workouts).toHaveLength(6);
    const legsB = workouts.find((d) => d.dayName === LEGS_B);
    expect(legsB).toBeDefined();
    expect(legsB!.exercises[0].movementCategory).toBe("hip_dominant");
  });
});

// Pgm5 (Q2): planBuilder routes a content edit to "preserve" vs a lift-days
// change to "rebuild" by comparing existing workout count to expectedDayCount.
// If this drifts from generateProgram's real output length, edits get
// misrouted (lossy rebuild, or a stale preserve) — so pin the equality.
describe("expectedDayCount · parity with generateProgram", () => {
  for (let n = 1; n <= 7; n++) {
    it(`equals generated workout count for ${n} lift days`, () => {
      const { workouts } = generateProgram(n, undefined, "hypertrophy");
      expect(workouts).toHaveLength(expectedDayCount(n));
    });
  }

  it("is 0 for a non-positive target (matches empty workouts)", () => {
    expect(expectedDayCount(0)).toBe(0);
    const { workouts } = generateProgram(0, undefined, "hypertrophy");
    expect(workouts).toHaveLength(0);
  });
});

// ── goalProfileFor ───────────────────────────
describe("goalProfileFor", () => {
  it("returns a defined profile for every primary goal", () => {
    for (const g of [
      "hypertrophy",
      "strength",
      "fat_loss",
      "general",
      "running",
    ] as const) {
      expect(goalProfileFor(g)).toBeTruthy();
    }
  });

  it("falls back to the 'general' profile when the goal is undefined", () => {
    expect(goalProfileFor(undefined)).toEqual(goalProfileFor("general"));
  });
});

describe("splitRationale", () => {
  it("returns a non-empty 'why' for every day count 0..7", () => {
    for (let d = 0; d <= 7; d++) {
      expect(splitRationale(d).length).toBeGreaterThan(0);
    }
  });

  it("explains the frequency logic for the headline cases", () => {
    expect(splitRationale(3)).toMatch(/full-body/i);
    expect(splitRationale(3)).toMatch(/3×|3x|week/i);
    // 2-day is full-body (chooseSplit agrees) — the rationale must say so,
    // and must NOT claim the old upper/lower story, whose "about twice a
    // week" was measurably false (1×/muscle — the 2026-08-03 audit).
    expect(splitRationale(2)).toMatch(/full-body/i);
    expect(splitRationale(2)).not.toMatch(/upper/i);
    expect(splitRationale(6)).toMatch(/push\/pull\/legs|twice/i);
  });

  it("clamps out-of-range day counts (7 → 6's rationale)", () => {
    expect(splitRationale(7)).toBe(splitRationale(6));
  });
});

// Lift21: a day's role shifts the reps of a lift held as the main lift on
// two days of the week, and the builders give each day a main lift of its
// own. So a built week's reps are the role table's on every day. The shift
// itself (heavy −2, pump +2, the hinge main exempt) is `represcribe.ts`'s,
// for a plan that keeps day roles, and `represcribe.test.ts` pins it.
describe("day roles on a built week (Lift21)", () => {
  const built = (
    days: number,
    goal: PrimaryGoal,
    experience: "beginner" | "intermediate" | "advanced"
  ) =>
    generateProgram(days, undefined, goal, undefined, undefined, experience)
      .workouts;

  it("makes every session moderate, at every level", () => {
    for (const experience of ["beginner", "intermediate"] as const) {
      for (const days of [1, 2, 3, 4, 5, 6]) {
        expect(
          built(days, "hypertrophy", experience).map((d) => d.dayRole),
          `${experience}, ${String(days)} days`
        ).toEqual(Array.from({ length: days }, () => "moderate"));
      }
    }
  });

  it("gives every lift its role's reps, the same on every day", () => {
    for (const goal of ["hypertrophy", "strength", "general"] as const) {
      for (const experience of ["intermediate", "advanced"] as const) {
        for (const days of [2, 3, 4, 5, 6]) {
          for (const day of built(days, goal, experience)) {
            for (const ex of day.exercises) {
              if (ex.repUnit === "seconds") continue;
              const label = `${goal} ${experience} ${String(days)}d ${day.dayName}: ${ex.exerciseId}`;
              const bottom = roleRepsFor(goal, ex, experience).bottom;
              // A bodyweight lift's target stops at its own ceiling.
              expect(ex.reps, label).toBeLessThanOrEqual(bottom);
              if (!isBodyweightExerciseId(ex.exerciseId))
                expect(ex.reps, label).toBe(bottom);
              expect(ex.baseReps, label).toBe(ex.reps);
            }
          }
        }
      }
    }
  });

  it("leads no two days of a week with the same lift, but the bench at five days", () => {
    // Push, Pull, Legs, Upper, Lower: the push day and the upper day both
    // lead with the bench press, at the same reps.
    for (const experience of ["intermediate", "advanced"] as const) {
      for (const days of [2, 3, 4, 5, 6]) {
        const leads = built(days, "hypertrophy", experience).map(
          (d) => d.exercises.find((e) => e.isAccessory !== true)?.exerciseId
        );
        const twice = leads.filter((id, i) => leads.indexOf(id) !== i);
        expect(
          twice,
          `${experience} ${String(days)}d: ${leads.join(", ")}`
        ).toEqual(days === 5 ? ["bench-press"] : []);
      }
    }
  });

  it("gives a deadlift from the floor three sets of 5 to 8, never 8 to 12", () => {
    for (const goal of ["hypertrophy", "general"] as const) {
      const deadlifts = built(6, goal, "intermediate")
        .flatMap((d) => d.exercises)
        .filter((e) => e.exerciseId === "deadlift");
      expect(
        deadlifts.map((e) => `${e.sets} × ${e.reps}-${e.repRangeMax}`)
      ).toEqual(["3 × 5-8"]);
    }
  });
});

// Each week starts from the plan's own sets, and a deload's cut is undone
// when it ends, so no cycle shrinks the programme for good (the manual
// deload command guards the same hazard with its undo snapshot).
describe("the weekly reset to base sets (deload-decay fix)", () => {
  const makeState = () => {
    const { workouts } = generateProgram(3, undefined, "hypertrophy");
    // Calibrate every lift so the deload weight cut/restore is observable.
    const withWeights = workouts.map((d) => ({
      ...d,
      exercises: d.exercises.map((ex) => ({
        ...ex,
        weight: 50,
        lastSuccessfulWeight: 50,
        consecutiveFailures: 0,
      })),
    }));
    return {
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 1,
      splitType: "full_body",
      workouts: withWeights,
      updatedAt: 0,
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
    } as unknown as Parameters<typeof advanceWeek>[0];
  };

  const setsGrid = (st: ReturnType<typeof makeState>) =>
    st.workouts.map((d) => d.exercises.map((e) => e.sets));

  it("generateProgram stamps baseSets on every exercise", () => {
    const { workouts } = generateProgram(3, undefined, "hypertrophy");
    workouts.forEach((d) =>
      d.exercises.forEach((ex) => expect(ex.baseSets).toBe(ex.sets))
    );
  });

  it("holds every lift at its sets week to week; a deload cuts from them", () => {
    // Lift4 (13): the accessory set wave is retired, and the week's reset
    // to base sets is what stays.
    let st = makeState();
    const base = st.workouts.map((d) => d.exercises.map((e) => e.sets));
    for (const week of [2, 3]) {
      st = advanceWeek(trained(st));
      expect(st.weekNumber).toBe(week);
      expect(setsGrid(st)).toEqual(base);
    }
    st = advanceWeek(trained(st), "intermediate"); // week 4 — a lighter week
    st.workouts.forEach((d, di) =>
      d.exercises.forEach((ex, ei) => {
        expect(ex.sets).toBe(Math.ceil(base[di][ei] / 2));
        expect(ex.weight).toBe(50); // the same weights
      })
    );
    st = advanceWeek(trained(st), "intermediate"); // week 5 — sets back
    expect(setsGrid(st)).toEqual(base);
  });

  it("never compounds across mesocycles", () => {
    let st = makeState();
    for (let w = 2; w <= 5; w++) st = advanceWeek(st);
    const firstMesoRestart = setsGrid(st);
    for (let w = 6; w <= 9; w++) st = advanceWeek(st);
    expect(setsGrid(st)).toEqual(firstMesoRestart);
    st.workouts.forEach((d) =>
      d.exercises.forEach((ex) => expect(ex.weight).toBe(50))
    );
  });

  it("keeps load progressed DURING the deload week (max wins on restore)", () => {
    let st = makeState();
    for (let w = 2; w <= 4; w++) st = advanceWeek(st); // into deload
    st = {
      ...st,
      workouts: st.workouts.map((d, di) => ({
        ...d,
        exercises: d.exercises.map((ex, ei) =>
          di === 0 && ei === 0 ? { ...ex, weight: 55 } : ex
        ),
      })),
    };
    st = advanceWeek(st); // meso exit
    expect(st.workouts[0].exercises[0].weight).toBe(55);
    expect(st.workouts[0].exercises[1].weight).toBe(50);
  });

  it("legacy exercises without baseSets anchor lazily from live sets", () => {
    let st = makeState();
    st = {
      ...st,
      workouts: st.workouts.map((d) => ({
        ...d,
        exercises: d.exercises.map((ex) => {
          const { baseSets: _b, ...rest } = ex;
          void _b;
          return rest as typeof ex;
        }),
      })),
    };
    const live = setsGrid(st);
    st = advanceWeek(trained(st)); // week 2 (mid) — anchor stamps, sets unchanged
    st.workouts.forEach((d, di) =>
      d.exercises.forEach((ex, ei) => {
        expect(ex.baseSets).toBe(live[di][ei]);
        expect(ex.sets).toBe(live[di][ei]);
      })
    );
  });
});

// Backlog #7 — progression scheme per exercise TYPE, not per goal (H3/N2).
// Two halves: generateProgram now stamps rep ranges + puts isolations on
// double progression, and applyProgression steps load in proportion to the
// lift. Both are engine-only (presentation policy: INVISIBLE).
describe("progression scheme per exercise type (backlog #7)", () => {
  const allEx = (w: { exercises: ProgramExercise[] }[]) =>
    w.flatMap((d) => d.exercises);

  it("stamps a rep range on every generated exercise", () => {
    const { workouts } = generateProgram(
      4,
      undefined,
      "hypertrophy",
      undefined,
      undefined,
      "intermediate"
    );
    // Before #7 the range machinery shipped in P1 only ever reached
    // template-derived programmes — the procedural engine authored none.
    for (const ex of allEx(workouts)) {
      expect(ex.repRangeMax).toBeGreaterThan(ex.reps);
    }
  });

  it("gives every range its role's width", () => {
    const { workouts } = generateProgram(
      3,
      undefined,
      "hypertrophy",
      undefined,
      undefined,
      "intermediate"
    );
    for (const ex of allEx(workouts)) {
      if (ex.repUnit === "seconds") continue;
      // The width is the role's (`roleTable.ts`): 4 for a main or another
      // compound, 5 for an isolation, 8 for a calf, side-delt or ab one,
      // 3 for a deadlift from the floor.
      const row = roleRepsFor("hypertrophy", ex, "intermediate");
      const span = row.top! - row.bottom;
      // …unless the prescription ceiling bit first (2026-07-28 audit): a
      // bodyweight lift stops at 15 reps and anything else at 20, rather
      // than advertising a top end nobody would program.
      const ceiling = isBodyweightExerciseId(ex.exerciseId) ? 15 : 20;
      expect(ex.repRangeMax! - ex.reps).toBe(Math.min(span, ceiling - ex.reps));
    }
  });

  it("puts isolations on double progression and mains on the goal's scheme", () => {
    // strength profile is mainProgression "linear" — the accessories must
    // NOT inherit it. That inheritance was the whole defect (H3).
    const { workouts } = generateProgram(4, undefined, "strength");
    const acc = allEx(workouts).filter((e) => e.isAccessory === true);
    const mains = allEx(workouts).filter((e) => e.isAccessory !== true);
    expect(acc.length).toBeGreaterThan(0);
    expect(acc.every((e) => e.progressionType === "double")).toBe(true);
    expect(mains.every((e) => e.progressionType === "linear")).toBe(true);
  });

  // Lift4 (6): the step follows the equipment the lift is done on
  // (`loadSteps.ts`), whatever its slot or movement, and a step of more than
  // about 15% is never taken on its own.
  const atRangeTop = (o: Partial<ProgramExercise>, smallPlates = false) => {
    const w = o.weight ?? 100;
    return applyProgression(
      makeTestExercise({
        progressionType: "double",
        reps: 12,
        baseReps: 12,
        repRangeMax: 15,
        lastSuccessfulWeight: w,
        ...o,
      }),
      15,
      w,
      smallPlates
    );
  };

  it("steps a barbell lift 2.5 kg at any load, and 1.25 kg with small plates", () => {
    const curl = atRangeTop({
      exerciseId: "barbell-curl",
      movementCategory: "arms_biceps",
      weight: 30,
    });
    expect(curl.weight).toBe(32.5);
    expect(curl.reps).toBe(12); // target resets to the bottom of the range
    expect(atRangeTop({ weight: 100 }, true).weight).toBe(101.25);
  });

  it("steps a lift the same whatever slot it fills", () => {
    // #7 keyed the step on `isAccessory` and handed an RDL 1.25 kg steps.
    for (const isAccessory of [true, false]) {
      const rdl = atRangeTop({
        exerciseId: "romanian-deadlift",
        movementCategory: "hip_dominant",
        weight: 100,
        isAccessory,
      });
      expect(rdl.weight).toBe(102.5);
    }
  });

  it("steps dumbbells to the next pair, which small plates don't change", () => {
    const raise = {
      exerciseId: "lateral-raise",
      movementCategory: "vertical_push" as const,
    };
    expect(atRangeTop({ ...raise, weight: 8 }).weight).toBe(9);
    expect(atRangeTop({ ...raise, weight: 8 }, true).weight).toBe(9);
    expect(
      atRangeTop({ exerciseId: "db-shoulder-press", weight: 20 }).weight
    ).toBe(22.5);
  });

  it("climbs in reps when the next weight is more than about 15% heavier", () => {
    // 10 kg dumbbells to 12.5 kg is 25%: the target goes a rep past the top
    // of the range, and the plan follows the heavier pair once it is lifted.
    const raise = atRangeTop({
      exerciseId: "lateral-raise",
      movementCategory: "vertical_push",
      weight: 10,
    });
    expect(raise.weight).toBe(10);
    expect(raise.reps).toBe(16);
  });

  it("climbs only as far as the next weight's equal effort, then waits", () => {
    let raise = makeTestExercise({
      exerciseId: "lateral-raise",
      movementCategory: "vertical_push",
      progressionType: "double",
      reps: 12,
      baseReps: 12,
      repRangeMax: 15,
      weight: 10,
      lastSuccessfulWeight: 10,
    });
    const targets: number[] = [];
    for (let i = 0; i < 12; i++) {
      raise = applyProgression(raise, raise.reps, 10, false);
      targets.push(raise.reps);
    }
    // 13–15 climbs the range; past it, 19 reps at 10 kg is about 12 at 12.5
    // (Nuzzo 2024's means, `stretchedRepCeiling`).
    expect(targets).toEqual([13, 14, 15, 16, 17, 18, 19, 19, 19, 19, 19, 19]);
    expect(raise.weight).toBe(10);
  });

  it("steps a row with no slot recorded as any other", () => {
    const legacy = makeTestExercise({
      progressionType: "linear",
      reps: 6,
      baseReps: 6,
      weight: 100,
      lastSuccessfulWeight: 100,
    });
    expect(applyProgression(legacy, 6, 100, false).weight).toBe(102.5);
    const dbl = makeTestExercise({ weight: 100, lastSuccessfulWeight: 100 });
    expect(applyProgression(dbl, 8, 100, false).weight).toBe(102.5);
  });
});

// Backlog #8 — the deload recipe follows TRAINING AGE (H4 resolving M4).
// Tropos's sets−1 + load−15% is Helms's novice answer; it was applied to
// everyone. Post-novice gets ~half the volume at the SAME load instead.
describe("lighter weeks (Lift4 (9))", () => {
  const week = (): WorkoutDay[] => [
    {
      dayName: "Push",
      dayType: "push",
      completed: false,
      skipped: false,
      exercises: [
        makeTestExercise({ sets: 3, reps: 10, weight: 100 }),
        makeTestExercise({ sets: 4, reps: 5, weight: 140 }),
        makeTestExercise({ sets: 2, reps: 12, weight: 0 }), // bodyweight
      ],
    },
  ];

  it("halves the working sets, rounded up, at the same weights and reps", () => {
    const out = applyDeload(week())[0].exercises;
    expect(out.map((e) => e.sets)).toEqual([2, 2, 1]);
    expect(out.map((e) => e.weight)).toEqual([100, 140, 0]);
    expect(out.map((e) => e.reps)).toEqual([10, 5, 12]);
  });

  it("halves the plan's own sets, so it never compounds", () => {
    const [day] = week();
    const cut = [
      {
        ...day,
        exercises: [{ ...day.exercises[0], sets: 2, baseSets: 4 }],
      },
    ];
    const [ex] = applyDeload(cut)[0].exercises;
    expect(ex.sets).toBe(2);
    expect(ex.baseSets).toBe(4);
  });

  const atWeek3 = (days: number, over: Partial<ProgramState> = {}) => {
    const { workouts } = generateProgram(days, undefined, "hypertrophy");
    return {
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: 3,
      splitType: "full_body",
      workouts,
      updatedAt: 0,
      ...over,
    } as ProgramState;
  };

  it("comes on the calendar for intermediates and up on three or more days", () => {
    for (const experience of ["intermediate", "advanced"] as const) {
      expect(advanceWeek(trained(atWeek3(3)), experience).currentPhase).toBe(
        "deload"
      );
    }
    // None for a beginner, an unknown level or a plan of two days.
    expect(advanceWeek(trained(atWeek3(3)), "beginner").currentPhase).toBe(
      "progression"
    );
    expect(advanceWeek(trained(atWeek3(3))).currentPhase).toBe("progression");
    expect(advanceWeek(trained(atWeek3(2)), "intermediate").currentPhase).toBe(
      "progression"
    );
  });

  it("never comes straight after another, a manual one included", () => {
    const out = advanceWeek(
      trained(atWeek3(3, { currentPhase: "deload" })),
      "intermediate"
    );
    expect(out.weekNumber).toBe(4);
    expect(out.currentPhase).toBe("progression");
  });

  it("records a trained lighter week, so the next can't be one too", () => {
    const lighter = advanceWeek(
      trained(atWeek3(3, { currentPhase: "deload" })),
      "intermediate"
    );
    expect(lighter.weekHistory?.at(-1)).toMatchObject({
      weekNumber: 3,
      lighter: true,
    });
    expect(lighterWeekAllowed(lighter)).toBe(false);
    // A full week is archived without the mark, and the one after it can
    // be a lighter week again.
    const full = advanceWeek(trained(lighter), "intermediate");
    expect(full.weekHistory?.at(-1)).not.toHaveProperty("lighter");
    expect(lighterWeekAllowed(full)).toBe(true);
  });

  it("restarts the calendar's count when the person takes one", () => {
    // A lighter week taken from Train counts as the calendar's and
    // restarts its count (Lift4 (9), and the lifting handoff's lighter-week
    // precedence table): the next comes four trained weeks later.
    const takenIn = (weekNumber: number) =>
      atWeek3(3, {
        weekNumber,
        currentPhase: "deload",
        deloadSnapshot: {
          weekNumber,
          workouts: [],
          runDays: [],
          currentPhase: "progression",
          appliedAt: 0,
        },
      });
    /** Which of the next six trained weeks are lighter, 1 = the one after. */
    const lighterAfter = (state: ProgramState) => {
      const out: number[] = [];
      let st = state;
      for (let k = 1; k <= 6; k++) {
        st = advanceWeek(trained(st), "intermediate");
        if (st.currentPhase === "deload") out.push(k);
      }
      return out;
    };
    // Taken in week 2: the next is four weeks on, in week 6.
    expect(lighterAfter(takenIn(2))).toEqual([4]);
    // Taken in week 3: week 4 is a full week, and the next comes in week 7.
    expect(lighterAfter(takenIn(3))).toEqual([4]);
    // The calendar's own lighter week runs on as it did: week 4, then 8.
    const calendar = advanceWeek(trained(atWeek3(3)), "intermediate");
    expect(calendar.currentPhase).toBe("deload");
    expect(lighterAfter(calendar)).toEqual([4]);
  });

  it("leaves the count alone for a lighter week taken but not trained", () => {
    const untrained = atWeek3(3, {
      weekNumber: 2,
      currentPhase: "deload",
      deloadSnapshot: {
        weekNumber: 2,
        workouts: [],
        runDays: [],
        currentPhase: "progression",
        appliedAt: 0,
      },
    });
    // An untrained week holds the number, as any week does.
    expect(advanceWeek(untrained, "intermediate").weekNumber).toBe(2);
  });

  it("leaves the number to run on where the calendar brings none", () => {
    // A beginner's plan has no calendar lighter weeks to restart, and its
    // counter reads "Week 7", so the number carries on.
    const beginner = atWeek3(3, {
      weekNumber: 6,
      currentPhase: "deload",
      deloadSnapshot: {
        weekNumber: 6,
        workouts: [],
        runDays: [],
        currentPhase: "progression",
        appliedAt: 0,
      },
    });
    expect(advanceWeek(trained(beginner), "beginner").weekNumber).toBe(7);
  });

  it("is taken one at a time", () => {
    expect(lighterWeekAllowed(atWeek3(3))).toBe(true);
    expect(lighterWeekAllowed(atWeek3(3, { currentPhase: "deload" }))).toBe(
      false
    );
  });

  it("starts the miss counts again once it's over", () => {
    const st = atWeek3(3, { currentPhase: "deload", weekNumber: 4 });
    const missed = {
      ...st,
      workouts: st.workouts.map((d) => ({
        ...d,
        exercises: d.exercises.map((ex) => ({ ...ex, consecutiveFailures: 1 })),
      })),
    };
    const out = advanceWeek(trained(missed), "intermediate");
    expect(
      out.workouts.flatMap((d) => d.exercises.map((e) => e.consecutiveFailures))
    ).toEqual(out.workouts.flatMap((d) => d.exercises.map(() => 0)));
  });
});

// A stalled week changes nothing by itself (Lift4 (13)): the adjustment rule
// that added, cut or reorganised accessory volume is retired, and a lift that
// misses is lowered by the progression rule instead.
describe("advanceWeek — stalls and absences", () => {
  const stall = (st: ProgramState): ProgramState => ({
    ...st,
    workouts: st.workouts.map((d) => ({
      ...d,
      exercises: d.exercises.map((ex) => ({
        ...ex,
        plateauCount: 2,
        consecutiveFailures: 1,
      })),
    })),
  });

  const makeState = (week = 1): ProgramState => {
    const { workouts } = generateProgram(4, undefined, "hypertrophy");
    return {
      goal: "recomp",
      currentPhase: "progression",
      weekNumber: week,
      splitType: "upper_lower",
      workouts,
      updatedAt: 0,
    };
  };

  /** Prescribed sets across the whole week — what a deload visibly cuts. */
  const setsOf = (s: ProgramState) =>
    s.workouts.map((d) => d.exercises.map((e) => e.sets));
  const idsOf = (s: ProgramState) =>
    s.workouts.map((d) => d.exercises.map((e) => e.exerciseId));

  it("eases no muscle by itself, and drops a stored recovery list", () => {
    // Lift4 (13): the per-muscle recovery session and the whole-body
    // lighter week it escalated to are retired.
    const st = { ...stall(makeState()), recoveringMuscles: ["Chest" as const] };
    const out = advanceWeek(trained(st), "intermediate");
    expect(out.currentPhase).toBe("progression");
    expect(setsOf(out)).toEqual(setsOf(st));
    expect("recoveringMuscles" in out).toBe(false);
  });

  it("keeps every lift, its sets and its anchor through a stalled week", () => {
    for (const experience of ["beginner", "intermediate"] as const) {
      const st = stall(makeState());
      const out = advanceWeek(trained(st), experience);
      expect(idsOf(out)).toEqual(idsOf(st));
      expect(setsOf(out)).toEqual(setsOf(st));
      expect(
        out.workouts.map((d) => d.exercises.map((e) => e.baseSets))
      ).toEqual(st.workouts.map((d) => d.exercises.map((e) => e.baseSets)));
    }
  });

  describe("a deload needs a week that was actually trained", () => {
    const settled = () => makeState(3);

    it("withholds the deload when no session was completed", () => {
      const st = settled();
      const before = setsOf(st);

      const out = advanceWeek(st, "intermediate");

      // Not labelled a deload — the phase drives the UI and WorkoutSession's
      // deload mode, so a "deload" over an uncut plan would be the app
      // announcing something that did not happen.
      expect(out.currentPhase).toBe("progression");
      expect(setsOf(out)).toEqual(before);
    });

    it("still deloads the same week when a session WAS completed", () => {
      const st = settled();
      // The counterfactual, not the raw fixture: the SAME state rolled at the
      // SAME boundary with nothing completed. Only the flag differs, so the
      // difference below can only be the deload.
      const untrained = setsOf(advanceWeek(st, "intermediate"));

      const out = advanceWeek(trained(st), "intermediate");

      expect(out.currentPhase).toBe("deload");
      expect(setsOf(out)).not.toEqual(untrained);
    });

    it("one completed day is enough — adherence is not a dose", () => {
      // The engine biases toward firing (RP Ch3 P213: deloading early beats
      // deloading late). The gate removes only the degenerate zero case; it
      // is not a partial-credit threshold.
      const st = settled();
      const partial = {
        ...st,
        workouts: st.workouts.map((d, i) =>
          i === 0 ? { ...d, completed: true } : d
        ),
      };

      expect(advanceWeek(partial, "intermediate").currentPhase).toBe("deload");
    });

    it("holds the block position across an absence, and resumes from it", () => {
      // `liftWeekKey` tracks where the user is in TIME; `weekNumber` tracks
      // where they are in the BLOCK, and only trained weeks move it, so the
      // lighter week stays every 4th trained week.
      //
      // ADR-0002 already settled the principle for the discipline — lifts are
      // split-ordered, not calendar-pinned, and force-calendar was rejected
      // specifically for punishing the lapsed-and-returning segment.
      let st = settled();
      const onLeaving = setsOf(st);

      for (let i = 0; i < 12; i += 1) st = advanceWeek(st, "intermediate");

      expect(st.weekNumber).toBe(3);
      expect(setsOf(st)).toEqual(onLeaving);

      // …and the block still moves the moment they actually train again.
      const back = advanceWeek(trained(st), "intermediate");
      expect(back.weekNumber).toBe(4);
    });

    it("keeps the archive to weeks that happened", () => {
      // weekHistory caps at 8. Archiving absent weeks would let one catch-up
      // evict every real week and replace it with copies of an empty one.
      let st = makeState(1);
      st = advanceWeek(trained(st), "intermediate");
      const afterOneRealWeek = st.weekHistory?.length ?? 0;

      for (let i = 0; i < 12; i += 1) st = advanceWeek(st, "intermediate");

      expect(afterOneRealWeek).toBe(1);
      expect(st.weekHistory?.length).toBe(1);
    });
  });
});

// Backlog #15 — buildFullBody authored zero accessories, so 1- and 3-day
// users sat outside every accessory-scoped mechanism the arc shipped.
// `chooseSplit` routes 3 days to full body and `splitRationale` recommends
// it to the user, so this was a courted segment, not an edge case.
describe("full-body accessory slots (backlog #15)", () => {
  const fullBody = (days: number) =>
    generateProgram(days, undefined, "hypertrophy").workouts;

  it("marks the supporting slots as accessories", () => {
    const accs = fullBody(3)
      .flatMap((d) => d.exercises)
      .filter((e) => e.isAccessory === true);
    expect(accs.length).toBeGreaterThan(0);
  });

  it("keeps the two anchor lifts per day as mains", () => {
    // The tier already existed in the prescription — slots at mainReps vs
    // slots at accessoryReps. #15 only made it explicit; it did not add
    // sets, change an exercise, or lengthen the session.
    for (const day of fullBody(3)) {
      const mains = day.exercises.filter((e) => e.isAccessory !== true);
      expect(mains.length).toBeGreaterThanOrEqual(1);
      // mains come first — the anchor lifts lead the session
      const firstAccessory = day.exercises.findIndex(
        (e) => e.isAccessory === true
      );
      day.exercises.slice(0, firstAccessory).forEach((e) => {
        expect(e.isAccessory).toBe(false);
      });
    }
  });

  it("adds no sets and swaps no exercise — the flag is metadata", () => {
    // Guards the thing that made makeAccessory the wrong tool here: it
    // re-picks from the NON-primary pool. A 3-day user's squat must still
    // be a squat.
    const ids = fullBody(3).map((d) => d.exercises.map((e) => e.exerciseId));
    expect(ids[0]).toContain("squat");
    expect(ids[1]).toContain("deadlift");
  });

  it("carries logged history through a regenerate — no wipe", () => {
    // The other reason makeAccessory was wrong: it takes no `existing`, so
    // it would mint a new instanceId and reset weight/history every time
    // the programme regenerated.
    const first = fullBody(3);
    const trained = first.map((d) => ({
      ...d,
      exercises: d.exercises.map((ex) => ({
        ...ex,
        weight: 77,
        performanceHistory: [
          { date: "2026-01-01", weight: 77, repsCompleted: 8, repsTarget: 8 },
        ],
      })),
    }));
    const again = generateProgram(3, trained, "hypertrophy").workouts;
    again.forEach((d, di) =>
      d.exercises.forEach((ex, ei) => {
        const before = trained[di].exercises[ei];
        expect(ex.instanceId).toBe(before.instanceId);
        expect(ex.weight).toBe(77);
        expect(ex.performanceHistory).toHaveLength(1);
      })
    );
  });

  it("1-day full-body users get accessories too", () => {
    const accs = fullBody(1)
      .flatMap((d) => d.exercises)
      .filter((e) => e.isAccessory === true);
    expect(accs.length).toBeGreaterThan(0);
  });
});

// Backlog #10 — overlap caps applied to the generated week. The rule is
// pinned in overlapModel.test.ts; these pin the APPLICATION, including two
// bugs the first cut had: the replacement escaping its day role, and the
// positional history carry breaking once a slot changed category.
describe("overlap caps in generateProgram (backlog #10)", () => {
  // The cap is about LOWER-BACK cost, not the hip pattern as such. A hip
  // thrust and a seated leg curl are both hip_dominant but neither loads the
  // spine, and no source in the review warns about them — so they do not
  // count. They are also exactly what the pass swaps TO: a demoted slot keeps
  // its category (see `lowCostAlternative`).
  const SPINAL_SPARING = new Set(["hip-thrust", "seated-leg-curl"]);
  const hingeSlots = (workouts: WorkoutDay[]) =>
    workouts.map(
      (d) =>
        d.exercises.filter(
          (e) =>
            e.movementCategory === "hip_dominant" &&
            !SPINAL_SPARING.has(e.exerciseId)
        ).length
    );

  it("no split exceeds the caps", () => {
    for (const days of [1, 2, 3, 4, 5, 6]) {
      const { workouts } = generateProgram(days, undefined, "hypertrophy");
      const perDay = hingeSlots(workouts);
      expect(
        Math.max(0, ...perDay),
        `${days}-day: per-session`
      ).toBeLessThanOrEqual(1);
      expect(
        perDay.filter((n) => n > 0).length,
        `${days}-day: per-week`
      ).toBeLessThanOrEqual(2);
    }
  });

  it("3-day full body no longer prescribes the hinge three times a week", () => {
    // Helms's own counter-example, and pre-#10 exactly what a default
    // 3-day user got — twice alongside a squat in the same session.
    const { workouts } = generateProgram(3, undefined, "hypertrophy");
    expect(hingeSlots(workouts).filter((n) => n > 0)).toHaveLength(2);
    // and the heavy day (day A) is the one that lost it
    expect(hingeSlots(workouts)[0]).toBe(0);
  });

  it("reshapes the week without changing how much work is in it", () => {
    // A demoted slot keeps its set count and its accessory role — only the
    // movement changes. Total weekly sets must be untouched by the cap.
    const totalSets = (n: number) =>
      generateProgram(
        n,
        undefined,
        "hypertrophy",
        undefined,
        undefined,
        "intermediate"
      )
        .workouts.flatMap((d) => d.exercises)
        .reduce((s, e) => s + e.sets, 0);
    // 59 working sets for the 3-day hypertrophy build with no length to
    // fit (four on each day's first main lift but the deadlift's three,
    // three on every other lift, the lateral raises that work the side
    // delts on two days) — a stored literal, so a cap that started adding
    // or dropping sets moves this number. (Comparing the call to itself
    // pinned nothing.)
    expect(totalSets(3)).toBe(59);
    const { workouts } = generateProgram(
      3,
      undefined,
      "hypertrophy",
      undefined,
      undefined,
      "intermediate"
    );
    // Days A and C carry the named calf slot on top of the five built ones,
    // and days A and B a lateral raise (`weeklyFrequency.ts`).
    expect(workouts.map((d) => d.exercises.length)).toEqual([7, 6, 6]);
  });

  it("the replacement takes its own role's reps", () => {
    // applyOverlapCaps runs BEFORE the role table precisely so a re-pointed
    // slot gets the numbers of the lift it now holds.
    const three = generateProgram(
      3,
      undefined,
      "hypertrophy",
      undefined,
      undefined,
      "intermediate"
    );
    const dayA = three.workouts[0];
    const accessories = dayA.exercises.filter((e) => e.isAccessory === true);
    expect(accessories.length).toBeGreaterThan(0);
    for (const e of accessories) {
      if (isBodyweightExerciseId(e.exerciseId)) continue;
      expect(e.reps, e.exerciseId).toBe(
        roleRepsFor("hypertrophy", e, "intermediate").bottom
      );
    }
    dayA.exercises.forEach((e) => expect(e.baseReps).toBe(e.reps));
  });

  it("carries a re-pointed slot's history across a regenerate", () => {
    // The builders' findExisting is POSITIONAL and category-blind. Once the
    // cap changes a slot's category, a naive regenerate rebuilds that
    // position as a hinge (inheriting the replacement's logged load onto a
    // deadlift) and then re-points it to a brand-new exercise — wiping the
    // user's history every single regenerate.
    const first = generateProgram(3, undefined, "hypertrophy").workouts;
    const trained = first.map((d) => ({
      ...d,
      exercises: d.exercises.map((e) => ({
        ...e,
        weight: 42,
        performanceHistory: [
          { date: "2026-01-01", weight: 42, repsCompleted: 8, repsTarget: 8 },
        ],
      })),
    }));
    const again = generateProgram(3, trained, "hypertrophy").workouts;

    // The re-pointed slot is day A's — it must be the SAME exercise, with
    // the same instance and logged load, not a fresh one.
    const before = trained[0].exercises;
    again[0].exercises.forEach((e, i) => {
      expect(e.exerciseId).toBe(before[i].exerciseId);
      expect(e.instanceId).toBe(before[i].instanceId);
      expect(e.weight).toBe(42);
      expect(e.performanceHistory).toHaveLength(1);
    });
  });

  it("the re-pointed slot is stable across repeated regenerates", () => {
    let workouts = generateProgram(3, undefined, "hypertrophy").workouts;
    const idsOf = (w: WorkoutDay[]) => w[0].exercises.map((e) => e.exerciseId);
    const first = idsOf(workouts);
    for (let i = 0; i < 3; i += 1) {
      workouts = generateProgram(3, workouts, "hypertrophy").workouts;
      expect(idsOf(workouts)).toEqual(first);
    }
  });
});

// Backlog #17 — accessories used to be rebuilt from scratch on every
// regenerate. makeAccessory takes no `existing` (unlike makeExercise), so it
// re-rolled its Math.random pick and reset load/history. A regenerate is what
// a settings change triggers, so changing goal / days / split silently wiped
// every accessory a user had trained.
describe("accessory identity across a regenerate (backlog #17)", () => {
  const trainAll = (workouts: WorkoutDay[]) =>
    workouts.map((d) => ({
      ...d,
      exercises: d.exercises.map((ex) => ({
        ...ex,
        weight: 55,
        lastSuccessfulWeight: 55,
        performanceHistory: [
          { date: "2026-01-01", weight: 55, repsCompleted: 8, repsTarget: 8 },
        ],
      })),
    }));

  it("keeps exercise, instance, load and history for every accessory", () => {
    // 4 days → upper/lower, which is a split that uses makeAccessory. This
    // exact fixture regressed on main: a 55 kg Bulgarian Split Squat with
    // history became a 40 kg Hack Squat with none.
    const first = generateProgram(4, undefined, "hypertrophy").workouts;
    const trained = trainAll(first);
    const again = generateProgram(4, trained, "hypertrophy").workouts;

    trained.forEach((d, di) =>
      d.exercises.forEach((before, ei) => {
        const after = again[di].exercises[ei];
        expect(after.exerciseId, `d${di}/e${ei}`).toBe(before.exerciseId);
        expect(after.instanceId, `d${di}/e${ei}`).toBe(before.instanceId);
        expect(after.weight, `d${di}/e${ei}`).toBe(55);
        expect(after.performanceHistory, `d${di}/e${ei}`).toHaveLength(1);
      })
    );
  });

  it("holds across repeated regenerates, not just the first", () => {
    let workouts = trainAll(
      generateProgram(6, undefined, "hypertrophy").workouts
    );
    const ids = workouts.map((d) => d.exercises.map((e) => e.exerciseId));
    for (let i = 0; i < 3; i += 1) {
      workouts = generateProgram(6, workouts, "hypertrophy").workouts;
      expect(workouts.map((d) => d.exercises.map((e) => e.exerciseId))).toEqual(
        ids
      );
    }
  });

  it("still lets the PRESCRIPTION change — only identity and log carry", () => {
    // The carry must not freeze sets/reps, or a real goal change would be
    // silently ignored.
    const strength = trainAll(
      generateProgram(4, undefined, "strength").workouts
    );
    const swapped = generateProgram(4, strength, "hypertrophy").workouts;
    const repsOf = (w: WorkoutDay[]) =>
      w.flatMap((d) => d.exercises.map((e) => e.reps));
    expect(repsOf(swapped)).not.toEqual(repsOf(strength));
  });

  it("does not carry across a slot that legitimately changed movement", () => {
    // applyOverlapCaps re-points slots; the carry is category-guarded so it
    // can't drag a deadlift's log onto the replacement.
    const first = generateProgram(3, undefined, "hypertrophy").workouts;
    first.forEach((d) =>
      d.exercises.forEach((e) => expect(e.movementCategory).toBeDefined())
    );
    const again = generateProgram(3, trainAll(first), "hypertrophy").workouts;
    again.forEach((d, di) =>
      d.exercises.forEach((e, ei) =>
        expect(e.movementCategory).toBe(
          first[di].exercises[ei].movementCategory
        )
      )
    );
  });
});

// The variation bank's ids were never pinned against the exercise DB — the
// integrity test covers templates and injury substitutions only. #11 added
// roles to those entries, so pin the ids too before they drift.
describe("variation bank id integrity", () => {
  it("every bank exerciseId resolves to a real EXERCISES entry", () => {
    const ids = new Set(EXERCISES.map((e) => e.id));
    const bad: string[] = [];
    for (const [category, options] of Object.entries(exerciseBank)) {
      for (const o of options) {
        if (!ids.has(o.id)) bad.push(`${category}/${o.id}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

// Backlog #7's time axis (N2) — timed holds count SECONDS, not reps.
describe("timed holds (backlog #7 time axis)", () => {
  const plank = (o: Partial<ProgramExercise> = {}) =>
    makeTestExercise({
      name: "Plank",
      exerciseId: "plank",
      movementCategory: "core",
      weight: 0,
      lastSuccessfulWeight: 0,
      lastAttemptedWeight: 0,
      reps: 30,
      baseReps: 30,
      repRangeMax: 45,
      repUnit: "seconds",
      ...o,
    });

  it("climbs in 5-second steps, not 1-rep steps", () => {
    const out = applyProgression(plank(), 32, 0, false);
    expect(out.reps).toBe(35);
  });

  it("stops at the authored ceiling rather than drifting", () => {
    const out = applyProgression(
      plank({ reps: 43, baseReps: 43 }),
      45,
      0,
      false
    );
    expect(out.reps).toBe(45);
  });

  it("prompts to add load at the ceiling, not at 20 'reps'", () => {
    // The defect: a plank starts at 30, already ABOVE MAX_BODYWEIGHT_REPS, so
    // any overshoot immediately advised "Hitting 20+ reps — add load" at what
    // is an ordinary hold length.
    const belowCeiling = applyProgression(plank(), 32, 0, false);
    expect(belowCeiling.notes).toBeUndefined();

    const atCeiling = applyProgression(
      plank({ reps: 45, baseReps: 45 }),
      47,
      0,
      false
    );
    expect(atCeiling.notes).toMatch(/add load/i);
    expect(atCeiling.notes).not.toMatch(/20\+ reps/);
    expect(atCeiling.reps).toBe(45); // held, not bumped past the ceiling
  });

  it("falls back to a 60s ceiling when no range was authored", () => {
    const out = applyProgression(
      plank({ reps: 60, baseReps: 60, repRangeMax: undefined }),
      65,
      0,
      false
    );
    expect(out.notes).toMatch(/add load/i);
    expect(out.reps).toBe(60);
  });

  it("repeated failure shortens the hold by the 5s step, not by '1 rep' (LIFT-EV-01)", () => {
    // Pre-fix this was `reps - 1`: a 30s plank "deloaded" to 29s, walking
    // one second at a time toward the rep floor of 4 — a 4-second plank.
    const out = applyProgression(
      plank({ consecutiveFailures: 2 }),
      20,
      0,
      false
    );
    expect(out.reps).toBe(25); // 30 − HOLD_STEP_SECONDS, not 29
    expect(out.consecutiveFailures).toBe(0);
    expect(out.plateauCount).toBe(1);
  });

  it("the failure deload floors at 10 seconds, matching the mesocycle deload floor", () => {
    const out = applyProgression(
      plank({ reps: 12, baseReps: 12, consecutiveFailures: 2 }),
      5,
      0,
      false
    );
    expect(out.reps).toBe(10);
  });

  it("leaves ordinary bodyweight reps alone", () => {
    // The rep path must be untouched BY THE TIME AXIS: a pull-up still climbs
    // in single reps (never the 5-second hold step) and still uses the 20-rep
    // cap. The step is from what was done, not from the target — see the
    // range-less double contract above.
    const pullup = makeBodyweightExercise({ reps: 8 });
    expect(applyProgression(pullup, 10, 0, false).reps).toBe(11);
    const capped = makeBodyweightExercise({ reps: 20 });
    const out = applyProgression(capped, 22, 0, false);
    expect(out.reps).toBe(20);
    expect(out.notes).toMatch(/20\+ reps/);
  });
});

// Backlog #10 (M6 adjacency) wired into generateProgram. The week's SHAPE
// comes from profile.weekSchedule — read-only. Lifts stay split-ordered
// (ADR-0002); this only decides which session sits next to which.
describe("adjacency ordering (backlog #10, M6)", () => {
  const sched = (days: number[]) =>
    [0, 1, 2, 3, 4, 5, 6].map((d) => ({
      day: d,
      type: days.includes(d) ? "lift" : "rest",
    }));
  const gen = (
    n: number,
    schedule?: ReadonlyArray<{ day: number; type: string }>,
    existing?: WorkoutDay[]
  ) =>
    generateProgram(n, existing, "hypertrophy", undefined, schedule).workouts;

  it("changes nothing for a spread-out week", () => {
    // Mon/Wed/Fri — no two sessions are back-to-back, so there is nothing
    // adjacency can improve. This is the case the rule MUST leave alone.
    const plain = gen(3).map((d) => d.dayName);
    const spread = gen(3, sched([1, 3, 5])).map((d) => d.dayName);
    expect(spread).toEqual(plain);
  });

  it("changes nothing when no schedule is supplied", () => {
    expect(gen(6, undefined).map((d) => d.dayName)).toEqual(
      gen(6, undefined).map((d) => d.dayName)
    );
  });

  it("separates posterior-heavy days on a fully consecutive week", () => {
    const before = gen(6);
    const after = gen(6, sched([1, 2, 3, 4, 5, 6]));
    const posterior = (w: WorkoutDay[]) =>
      w.map((d) =>
        d.exercises.reduce(
          (n, e) =>
            n +
            (e.movementCategory === "hip_dominant" ||
            e.movementCategory === "horizontal_pull" ||
            e.movementCategory === "vertical_pull"
              ? e.sets
              : 0),
          0
        )
      );
    const cost = (w: WorkoutDay[]) => {
      const p = posterior(w);
      let c = 0;
      for (let i = 0; i + 1 < p.length; i += 1) c += Math.min(p[i], p[i + 1]);
      return c;
    };
    expect(cost(after)).toBeLessThanOrEqual(cost(before));
  });

  it("keeps the push/pull/legs rotation intact", () => {
    // The worry that kept this unbuilt: a GENERIC overlap metric reorders PPL
    // out of its rotation. Scoring only the posterior chain does not — a
    // 6-day week stays a clean two-cycle rotation, just possibly starting on
    // a different day.
    const names = gen(6, sched([1, 2, 3, 4, 5, 6])).map(
      (d) => d.dayName.split(" ")[0]
    );
    expect(names.slice(0, 3)).toEqual(names.slice(3, 6));
  });

  it("keeps the order stable across regenerates", () => {
    const S = sched([1, 2, 3, 4, 5, 6]);
    const established = gen(6, S);
    let current = established;
    for (let i = 0; i < 3; i += 1) {
      current = gen(6, S, current);
      expect(current.map((d) => d.dayName)).toEqual(
        established.map((d) => d.dayName)
      );
    }
  });

  it("carries every exercise to the RIGHT day after reordering", () => {
    // The bug this feature was blocked on, now a regression pin. The builders
    // carry saved exercises by POSITION, which assumed saved order == builder
    // order. Reordering broke that silently: with saved Pull,Push,Legs and
    // builder Push,Pull,Legs, a logged pull-up weight landed on bench press.
    // `alignToCanonical` makes the carry key on day NAME instead.
    const S = sched([1, 2, 3, 4, 5, 6]);
    const established = gen(6, S);
    // Logged at 61 kg, so the carry keeps the load (an untrained lift is
    // re-seeded on a rebuild).
    const trained = established.map((d) => ({
      ...d,
      exercises: d.exercises.map((e) => ({
        ...e,
        weight: 61,
        performanceHistory: [
          { date: "2026-01-01", weight: 61, repsCompleted: 8, repsTarget: 8 },
        ],
      })),
    }));
    const again = gen(6, S, trained);

    again.forEach((d, di) => {
      expect(d.dayName).toBe(trained[di].dayName);
      d.exercises.forEach((e, ei) => {
        const before = trained[di].exercises[ei];
        if (!before) return;
        expect(e.exerciseId, `d${di}/e${ei} (${d.dayName})`).toBe(
          before.exerciseId
        );
        expect(e.weight, `d${di}/e${ei}`).toBe(61);
      });
    });
  });

  it("aligns by name even when the saved plan is in a different order", () => {
    // Directly: hand the engine a saved plan whose days are shuffled and
    // confirm each day's content follows its NAME, not its index.
    const S = sched([1, 2, 3, 4, 5, 6]);
    const base = gen(6, S);
    const shuffled = [...base].reverse().map((d) => ({
      ...d,
      exercises: d.exercises.map((e) => ({ ...e, weight: 77 })),
    }));
    const out = gen(6, S, shuffled);
    out.forEach((d) => {
      const source = shuffled.find((x) => x.dayName === d.dayName);
      expect(source).toBeDefined();
      d.exercises.forEach((e, ei) => {
        const before = source!.exercises[ei];
        if (before) expect(e.exerciseId).toBe(before.exerciseId);
      });
    });
  });
});

// A regenerate must never drop a logged load, on ANY split. This is the guard
// for the whole class rather than for one slot: the builders carry saved
// exercises through hand-written `findExisting(dayIdx, exIdx)` calls, and a
// single wrong index silently rebuilds that lift from defaults every time the
// user changes a setting. One such off-by-one (the PPL legs day's core slot,
// calling findExisting(2, 4) into a four-slot day) survived until this test
// existed.
//
// CORRECTED 2026-07-28. This test used to stamp `weight: 61` on EVERY
// exercise and then assert every exercise still read 61 — so any permutation
// of the carry passed it, including the one an audit found shipping
// (`Bench Press@100 [from Barbell Squat]`). It also computed a `before` and
// never compared against it. Distinct per-slot weights are the whole point:
// they make a swap visible.
describe("regenerate preserves every logged load (all splits)", () => {
  it.each([1, 2, 3, 4, 5, 6])("%i-day split", (days) => {
    const first = generateProgram(days, undefined, "hypertrophy").workouts;
    // A unique load per LIFT, so a mis-carry names its own source.
    const loadFor = new Map<string, number>();
    first
      .flatMap((d) => d.exercises)
      .forEach((e, i) => {
        if (!loadFor.has(e.exerciseId)) loadFor.set(e.exerciseId, 100 + i);
      });
    const trained = first.map((d) => ({
      ...d,
      exercises: d.exercises.map((e) => {
        const w = loadFor.get(e.exerciseId) as number;
        return {
          ...e,
          weight: w,
          performanceHistory: [
            { date: "2026-01-01", weight: w, repsCompleted: 8, repsTarget: 8 },
          ],
        };
      }),
    }));
    const again = generateProgram(days, trained, "hypertrophy").workouts;

    const sourceOf = (w: number) =>
      [...loadFor.entries()].find(([, v]) => v === w)?.[0] ?? "unknown";

    again.forEach((d) =>
      d.exercises.forEach((e, ei) => {
        const expected = loadFor.get(e.exerciseId);
        expect(
          expected,
          `${d.dayName} / slot ${ei}: ${e.exerciseId} was not in the saved plan`
        ).toBeDefined();
        expect(
          e.weight,
          `${d.dayName} / slot ${ei}: ${e.exerciseId} carried ${sourceOf(e.weight)}'s load`
        ).toBe(expected);
        expect(
          e.performanceHistory?.length,
          `${d.dayName} / slot ${ei} (${e.exerciseId})`
        ).toBe(1);
      })
    );
  });
});

// The owner-reported defect: a default 3-day programme prescribed Barbell
// Squat x3/week and a 4-day prescribed Barbell Curl x3 — on every goal, i.e.
// the two most common configurations in the app. Helms's literal
// counter-example, shipped. Guarded across every split and goal.
describe("no lift is prescribed more than twice a week", () => {
  const GOALS = ["hypertrophy", "strength", "fat_loss", "general"] as const;
  it.each(GOALS)("%s, every split", (goal) => {
    for (const days of [1, 2, 3, 4, 5, 6]) {
      const { workouts } = generateProgram(days, undefined, goal);
      const counts = new Map<string, number>();
      for (const ex of workouts.flatMap((d) => d.exercises)) {
        counts.set(ex.name, (counts.get(ex.name) ?? 0) + 1);
      }
      const over = [...counts.entries()].filter(([, n]) => n > 2);
      expect(over, `${goal} / ${days}-day`).toEqual([]);
    }
  });

  it("leaves no duplicate exercise within any single day", () => {
    // The end-to-end guarantee: the repeat cap must not undo what
    // dedupeDayExercises did earlier in the pipeline.
    for (const days of [1, 2, 3, 4, 5, 6]) {
      const { workouts } = generateProgram(days, undefined, "hypertrophy");
      workouts.forEach((d) => {
        const ids = d.exercises.map((e) => e.exerciseId);
        expect(new Set(ids).size, `${days}-day / ${d.dayName}`).toBe(
          ids.length
        );
      });
    }
  });

  it("still trains the muscle at the split's promised frequency", () => {
    // The cap must change WHICH variation fills a slot, never how often the
    // muscle is trained — that frequency is what splitRationale promises.
    const { workouts } = generateProgram(3, undefined, "hypertrophy");
    const kneeDays = workouts.filter((d) =>
      d.exercises.some((e) => e.movementCategory === "knee_dominant")
    );
    expect(kneeDays).toHaveLength(3);
  });
});

// ── Coach-read audit pins (2026-08-03) ──────────────────
// The audit read every goal × day-count programme as a training programme
// (split, lifts, frequency, intensity) against the frequency and volume
// literature the engine already cites. Three defects were confirmed and
// fixed; these tests pin the PROPERTIES, not the prose, so reverting any
// one of them fails loudly rather than silently degrading the programmes.
describe("coach-read audit pins (2026-08-03)", () => {
  const GOALS = [
    "hypertrophy",
    "strength",
    "fat_loss",
    "general",
    "running",
  ] as const;

  // 2-day trained every muscle ONCE a week (upper/lower pair) while the
  // user-facing rationale claimed "about twice". Full-body A/B is what the
  // 2-day literature actually prescribes — and what chooseSplit's own
  // 3-day comment argues (Schoenfeld 2016, frequency at matched volume).
  it("a 2-day week is full-body: every trained muscle is touched on BOTH days", async () => {
    const { weeklyVolumeByJudgementMuscle } = await import("../volumeModel");
    for (const goal of GOALS) {
      // An intermediate's: a beginner's lower ceilings can stop the second
      // lateral raise, since it counts toward the upper back as well
      // (`weeklyFrequency.ts`).
      const { splitType, workouts } = generateProgram(
        2,
        undefined,
        goal,
        undefined,
        undefined,
        "intermediate"
      );
      expect(splitType).toBe("full_body");
      expect(workouts).toHaveLength(2);

      const weekly = weeklyVolumeByJudgementMuscle(workouts);
      const perDay = workouts.map(
        (d) =>
          new Set(
            weeklyVolumeByJudgementMuscle([d]).map((r) => r.muscle as string)
          )
      );
      // The small muscles (calves, side delts, abs and arms) legitimately
      // sit on one day: a lift of their own once a week is their rule
      // (Eng1 call 5). Every big trained muscle must appear in BOTH
      // sessions — the entire point of the split flip.
      const { DIRECT_ONCE_MUSCLES } = await import("../weeklyFrequency");
      for (const { muscle } of weekly) {
        if (DIRECT_ONCE_MUSCLES.has(muscle)) continue;
        const days = perDay.filter((s) => s.has(muscle)).length;
        expect(days, `${goal}: ${muscle} trained on ${days}/2 days`).toBe(2);
      }
    }
  });

  it("the 2-day rationale no longer claims a frequency the split doesn't deliver", () => {
    expect(splitRationale(2)).toMatch(/full-body/i);
  });

  // Side delts measured ZERO direct sets across all 25 goal × day-count
  // programmes: presses credit the front delt, the bank has no raise
  // pattern, and the balancer is add-only with no slot to grow — the exact
  // no-slot failure the calf slots fixed. Every 4d+ plan now carries at
  // least one pinned lateral-raise slot (the hand-authored templates always
  // did).
  it("every 4d/5d/6d plan prescribes direct side-delt work", async () => {
    const { weeklyVolumeByJudgementMuscle } = await import("../volumeModel");
    for (const goal of GOALS) {
      for (const days of [4, 5, 6]) {
        const { workouts } = generateProgram(days, undefined, goal);
        const raises = workouts
          .flatMap((d) => d.exercises)
          .filter((e) => e.exerciseId === "lateral-raise");
        expect(
          raises.length,
          `${goal} × ${days}d has no lateral-raise slot`
        ).toBeGreaterThan(0);
        const sideDelts = weeklyVolumeByJudgementMuscle(workouts).find(
          (r) => (r.muscle as string) === "SideDelts"
        );
        expect(
          sideDelts?.sets ?? 0,
          `${goal} × ${days}d side-delt volume`
        ).toBeGreaterThan(0);
      }
    }
  });

  // The raise is categorised vertical_push; without the pin, meso rotation
  // would swap it into a shoulder press and the slot's purpose vanishes.
  it("lateral-raise is rotation-pinned", async () => {
    const { CATALOGUE_PINNED_ACCESSORY_IDS } = await import("../variationBank");
    expect(CATALOGUE_PINNED_ACCESSORY_IDS.has("lateral-raise")).toBe(true);
  });

  // Calves are the one judgement group nothing credits secondarily, so the
  // generic big-muscle floor (12 at hypertrophy) flagged every real 8-10
  // set calf prescription sub-MEV. The band is RP's calf table, not a
  // discount. A 2-day week works them directly on both days; how many sets
  // is the time's and the 18-set session ceiling's to decide (Lift4 (5):
  // the bands are a ceiling now, not a floor the plan chases).
  it("calf landmark is direct-work priced and a 2-day week works them twice", async () => {
    const { judgementLandmark, primaryJudgementForExercise } =
      await import("../volumeModel");
    expect(judgementLandmark("hypertrophy", "Calves")).toEqual({
      mv: 6,
      low: 8,
      high: 20,
    });
    const { workouts } = generateProgram(
      2,
      undefined,
      "hypertrophy",
      undefined,
      undefined,
      "intermediate"
    );
    for (const day of workouts) {
      expect(
        day.exercises.some((e) => primaryJudgementForExercise(e) === "Calves"),
        day.dayName
      ).toBe(true);
    }
  });
});

// Eng1 call 5 (replacing Lift4 (5)'s every muscle twice): the big muscles
// on two days a week, and calves, side delts, abs and arms a lift of their
// own once, as far as the time allows (`weeklyFrequency.ts`). Since Lift21
// time takes lifts off the end of a day, and the added lifts go first: the
// big muscles keep their two days from 45 minutes. A six-day week at 75
// minutes still works every muscle twice, from the builders' own lifts.
describe("big muscles on two days a week (Eng1 call 5)", () => {
  const plan = (
    days: number,
    minutes: number,
    experience: "intermediate" | "advanced",
    existing?: WorkoutDay[]
  ) =>
    generateProgram(
      days,
      existing,
      "hypertrophy",
      { bodyweightKg: 80, experience },
      undefined,
      experience,
      minutes
    ).workouts;

  it("works every muscle twice in a six-day week at 75 minutes", async () => {
    // Four and five days leave the side delts their one raise: the first
    // upper day's six lifts are two presses, two pulls and the arms.
    const { daysPerMuscle } = await import("../weeklyFrequency");
    const { JUDGEMENT_MUSCLE_ORDER } = await import("../volumeModel");
    for (const experience of ["intermediate", "advanced"] as const) {
      for (const days of [6]) {
        const counts = daysPerMuscle(plan(days, 75, experience));
        for (const muscle of JUDGEMENT_MUSCLE_ORDER) {
          expect(
            counts.get(muscle) ?? 0,
            `${experience} ${days}d/75m: ${muscle}`
          ).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  it("works every big muscle twice from three days at 45 minutes", async () => {
    const { daysPerMuscle } = await import("../weeklyFrequency");
    const { JUDGEMENT_MUSCLE_ORDER } = await import("../volumeModel");
    const small = new Set(["SideDelts", "Calves", "Abs"]);
    for (const experience of ["intermediate", "advanced"] as const) {
      for (const days of [3, 4, 5, 6]) {
        for (const minutes of [45, 60, 75]) {
          const counts = daysPerMuscle(plan(days, minutes, experience));
          for (const muscle of JUDGEMENT_MUSCLE_ORDER) {
            if (small.has(muscle)) continue;
            expect(
              counts.get(muscle) ?? 0,
              `${experience} ${days}d/${minutes}m: ${muscle}`
            ).toBeGreaterThanOrEqual(2);
          }
        }
      }
    }
  });

  it("keeps an added lift's load and history across a regenerate", () => {
    const first = plan(3, 75, "intermediate");
    const raises = first
      .flatMap((d) => d.exercises)
      .filter((e) => e.exerciseId === "lateral-raise");
    // The deadlift day's raise: its list is one short of the others', so
    // the lift added for the side delts fits.
    expect(raises.length).toBeGreaterThanOrEqual(1);
    const trained = first.map((d) => ({
      ...d,
      exercises: d.exercises.map((e) =>
        e.exerciseId === "lateral-raise"
          ? {
              ...e,
              weight: 14,
              performanceHistory: [
                {
                  date: "2026-09-01",
                  weight: 14,
                  repsCompleted: 15,
                  repsTarget: 12,
                },
              ],
            }
          : e
      ),
    }));
    const again = plan(3, 75, "intermediate", trained)
      .flatMap((d) => d.exercises)
      .filter((e) => e.exerciseId === "lateral-raise");
    expect(again.map((e) => e.instanceId).sort()).toEqual(
      raises.map((e) => e.instanceId).sort()
    );
    again.forEach((e) => {
      expect(e.weight).toBe(14);
      expect(e.performanceHistory).toHaveLength(1);
    });
  });
});

// Lift4 (11): a plan the generator builds outside the plan builder (a reset,
// a first plan with none saved) keeps the person's equipment and injuries.
describe("generateProgram with the person's limits", () => {
  it("swaps what the injury names and the equipment can't do, before the numbers", async () => {
    const { contraindicatedFor } = await import("../injurySubstitutions");
    const { getExerciseById } = await import("@/lib/exercises");
    const home = new Set(["Dumbbells", "Bodyweight", "Kettlebell"]);
    const { workouts } = generateProgram(
      4,
      undefined,
      "hypertrophy",
      { bodyweightKg: 80, experience: "intermediate" },
      undefined,
      "intermediate",
      60,
      { equipment: "home_gym", injuries: ["knee"] }
    );
    for (const ex of workouts.flatMap((d) => d.exercises)) {
      expect(
        contraindicatedFor(ex.exerciseId, ["knee"]),
        ex.exerciseId
      ).toEqual([]);
      expect(
        home.has(getExerciseById(ex.exerciseId)?.equipment ?? "Bodyweight"),
        ex.exerciseId
      ).toBe(true);
      // Every lift carries its own role's numbers, the swapped ones too.
      if (ex.repUnit !== "seconds") {
        const row = roleRepsFor("hypertrophy", ex, "intermediate");
        expect(ex.progressionType, ex.exerciseId).toBe(
          row.top === undefined ? "linear" : "double"
        );
      }
    }
  });
});

describe("Full Body — the named lift leads, one heavy deadlift (Lift8)", () => {
  const leads = (days: number, experience?: "beginner" | "intermediate") =>
    generateProgram(
      days,
      undefined,
      "hypertrophy",
      undefined,
      undefined,
      experience
    ).workouts.map((d) => [d.dayName, d.exercises[0].exerciseId]);

  it("opens the squat day with the squat and the deadlift day with the deadlift", () => {
    expect(leads(2, "intermediate")).toEqual([
      ["Full Body — Squat Focus", "squat"],
      ["Full Body — Deadlift Focus", "deadlift"],
    ]);
  });

  it("starts the posterior day on the Romanian deadlift past a beginner", () => {
    expect(leads(3, "intermediate")[2]).toEqual([
      "Full Body — Posterior Focus",
      "romanian-deadlift",
    ]);
  });

  it("keeps a beginner's deadlift on both of its days (L7)", () => {
    expect(leads(3, "beginner")[2]).toEqual([
      "Full Body — Posterior Focus",
      "deadlift",
    ]);
  });

  it("keeps the deadlift a stored posterior day already has", () => {
    const beginner = generateProgram(
      3,
      undefined,
      "hypertrophy",
      undefined,
      undefined,
      "beginner"
    ).workouts;
    const again = generateProgram(
      3,
      beginner,
      "hypertrophy",
      undefined,
      undefined,
      "intermediate"
    ).workouts;
    expect(again[2].exercises[0].exerciseId).toBe("deadlift");
    expect(again[2].exercises[0].instanceId).toBe(
      beginner[2].exercises[0].instanceId
    );
  });
});
