/**
 * A weight the plan sets or lowers is one the kit holds: a barbell lift
 * never goes under the empty bar (Pgm8 L15, which held it only for the plan
 * as built, and for Easier today), and any other loaded lift never comes
 * down to nothing. A bodyweight lift's added load still comes down to none,
 * the body alone (Pgm8 L6). The engine audit of 30 November 2026 found the
 * paths that missed it: two misses, Ease back in, race week's lighter legs
 * and a swap's ratio (docs/training-engine-2026-11, items 3 and 4).
 */
import { describe, it, expect } from "vitest";
import {
  applySessionSets,
  easeBackIn,
  raceWeekSession,
} from "../programEngine";
import { readSessionSets } from "../sessionSets";
import { weightAfterExerciseSwap } from "../startingLoads";
import { applyInjuryFiltersToWorkouts } from "../matchTemplate";
import { barWeight } from "../warmupRamp";
import { getExerciseById } from "@/lib/exercises";
import type {
  ProgramExercise,
  ProgramState,
  WorkoutDay,
} from "../programTypes";
import type { LiftUnit } from "@/lib/liftLoad";

const LB_BAR = barWeight("lbs");

function lift(over: Partial<ProgramExercise>): ProgramExercise {
  return {
    name: "Barbell Squat",
    exerciseId: "squat",
    instanceId: "squat",
    movementCategory: "knee_dominant",
    sets: 3,
    reps: 8,
    baseReps: 8,
    repRangeMax: 12,
    weight: 20,
    progressionType: "double",
    lastSuccessfulWeight: 20,
    lastAttemptedWeight: 20,
    consecutiveFailures: 1,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
    ...over,
  };
}

const day = (exercises: ProgramExercise[]): WorkoutDay => ({
  dayName: "Full body",
  dayType: "full_body",
  completed: false,
  exercises,
});

/** The second miss in a row: every set two reps short, at the plan's weight. */
function secondMiss(ex: ProgramExercise, unit: LiftUnit = "kg") {
  const read = readSessionSets(
    Array.from({ length: ex.sets }, () => ({
      completed: true,
      type: "working",
      weight: ex.weight,
      reps: ex.reps - 2,
    })),
    ex.sets
  );
  if (!read) throw new Error("no working set");
  return applySessionSets(ex, read, false, 1, "2026-12-01", unit);
}

describe("two misses in a row", () => {
  it("lower a barbell lift to the empty bar, and no further", () => {
    const out = secondMiss(lift({ weight: 22.5, lastSuccessfulWeight: 22.5 }));
    expect(out.weight).toBe(20);
    expect(out.lowered?.from).toBe(22.5);
  });

  it("hold a barbell lift already at the bar, and record the stall", () => {
    const out = secondMiss(lift({}));
    expect(out.weight).toBe(20);
    expect(out.lowered).toBeUndefined();
    expect(out.consecutiveFailures).toBe(0);
    expect(out.plateauCount).toBe(1);
  });

  it("hold a barbell lift at the bar in lb, 45 lb", () => {
    const press = lift({
      name: "Overhead Press",
      exerciseId: "overhead-press",
      instanceId: "press",
      movementCategory: "vertical_push",
      weight: LB_BAR,
      lastSuccessfulWeight: LB_BAR,
    });
    const out = secondMiss(press, "lbs");
    expect(out.weight).toBeCloseTo(LB_BAR, 6);
    expect(out.lowered).toBeUndefined();
  });

  it("hold a dumbbell lift at the rack's lightest, never 0 kg", () => {
    const kickback = lift({
      name: "Tricep Kickback",
      exerciseId: "tricep-kickback",
      instanceId: "kickback",
      movementCategory: "arms_triceps",
      reps: 10,
      baseReps: 10,
      repRangeMax: 15,
      weight: 1,
      lastSuccessfulWeight: 1,
    });
    const out = secondMiss(kickback);
    expect(out.weight).toBe(1);
    expect(out.lowered).toBeUndefined();
  });

  it("still take a bodyweight lift's added load down to none", () => {
    const pullUps = lift({
      name: "Pull-Ups",
      exerciseId: "pull-ups",
      instanceId: "pull",
      movementCategory: "vertical_pull",
      weight: 2.5,
      lastSuccessfulWeight: 2.5,
    });
    const out = secondMiss(pullUps);
    expect(out.weight).toBe(0);
    expect(out.lowered?.from).toBe(2.5);
  });
});

function state(exercises: ProgramExercise[]): ProgramState {
  return {
    goal: "recomp",
    currentPhase: "progression",
    weekNumber: 3,
    splitType: "full_body",
    updatedAt: 0,
    workouts: [day(exercises)],
  } as ProgramState;
}

describe("Ease back in", () => {
  it("takes a barbell lift to the bar, not under it", () => {
    const out = easeBackIn(
      state([lift({ weight: 22.5, consecutiveFailures: 0 })]),
      0.2
    );
    expect(out.workouts[0].exercises[0].weight).toBe(20);
  });

  it("keeps a barbell lift at the bar", () => {
    const out = easeBackIn(state([lift({ consecutiveFailures: 0 })]), 0.1);
    const squat = out.workouts[0].exercises[0];
    expect(squat.weight).toBe(20);
    expect(squat.lowered).toBeUndefined();
  });

  it("brings race week's stashed weight down to the bar, not under it", () => {
    const out = easeBackIn(
      state([
        lift({ weight: 12.5, preDeloadWeight: 22.5, consecutiveFailures: 0 }),
      ]),
      0.2
    );
    expect(out.workouts[0].exercises[0].preDeloadWeight).toBe(20);
  });
});

describe("race week's lighter legs", () => {
  it("halve a leg lift down to the bar, not under it", () => {
    const [session] = raceWeekSession(
      [day([lift({ weight: 35 })])],
      false,
      "kg"
    );
    expect(session.exercises[0].weight).toBe(20);
    expect(session.exercises[0].preDeloadWeight).toBe(35);
  });

  it("leave a leg lift already at the bar as it is", () => {
    const [session] = raceWeekSession([day([lift({})])], false, "kg");
    expect(session.exercises[0].weight).toBe(20);
    expect(session.exercises[0].preDeloadWeight).toBeUndefined();
  });
});

describe("a swap to a barbell lift", () => {
  it("starts it at the bar when the ratio lands under it", () => {
    const swapped = weightAfterExerciseSwap(
      lift({
        name: "Dumbbell Shoulder Press",
        exerciseId: "db-shoulder-press",
        movementCategory: "vertical_push",
        weight: 5,
      }),
      "overhead-press"
    );
    expect(swapped.weight).toBe(20);
  });

  it("starts it at the lb bar for an lb lifter", () => {
    const swapped = weightAfterExerciseSwap(
      lift({
        name: "Dumbbell Shoulder Press",
        exerciseId: "db-shoulder-press",
        movementCategory: "vertical_push",
        weight: 5,
      }),
      "overhead-press",
      { bodyweightKg: 80, experience: "beginner", sex: "male", unit: "lbs" }
    );
    expect(swapped.weight).toBeCloseTo(LB_BAR, 6);
  });

  it("keeps an uncalibrated lift at 0 kg", () => {
    const swapped = weightAfterExerciseSwap(
      lift({ exerciseId: "push-ups", weight: 0 }),
      "bench-press"
    );
    expect(swapped.weight).toBe(0);
  });

  it("an injury's lighter start never lands under the bar", () => {
    const [out] = applyInjuryFiltersToWorkouts(
      [
        day([
          lift({
            name: "Overhead Press",
            exerciseId: "overhead-press",
            movementCategory: "vertical_push",
            weight: 25,
            isAccessory: false,
          }),
        ]),
      ],
      ["shoulder"],
      "full_gym",
      { bodyweightKg: 60, experience: "beginner", sex: "female" }
    );
    const swapped = out.exercises[0];
    expect(swapped.exerciseId).not.toBe("overhead-press");
    if (getExerciseById(swapped.exerciseId)?.equipment === "Barbell")
      expect(swapped.weight).toBeGreaterThanOrEqual(20);
  });
});
