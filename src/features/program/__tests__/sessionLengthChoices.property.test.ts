import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assertProperty } from "@/test/property";
import { MIN_MINUTES_SAVED, sessionLengthChoices } from "../expressSession";
import type { ProgramExercise, WorkoutDay } from "../programTypes";

/** A day of main lifts, then accessories, each of two to six sets. */
const days = fc
  .array(
    fc.record({
      sets: fc.integer({ min: 2, max: 6 }),
      reps: fc.integer({ min: 3, max: 15 }),
      isAccessory: fc.boolean(),
    }),
    { minLength: 1, maxLength: 9 }
  )
  .map((lifts): WorkoutDay => ({
    dayName: "Full body",
    dayType: "full",
    completed: false,
    exercises: [...lifts]
      .sort((a, b) => Number(a.isAccessory) - Number(b.isAccessory))
      .map((lift, i): ProgramExercise => ({
        ...lift,
        name: `Lift ${i}`,
        exerciseId: `lift-${i}`,
        instanceId: `slot-${i}`,
        weight: 0,
        movementCategory: "horizontal_push",
        progressionType: "double",
        lastSuccessfulWeight: 0,
        lastAttemptedWeight: 0,
        consecutiveFailures: 0,
        plateauCount: 0,
        performanceHistory: [],
        lastPerformance: null,
      })),
  }));

describe("sessionLengthChoices", () => {
  it("offers a shorter plan only when it saves about 10 minutes on the one before", () => {
    assertProperty(
      fc.property(days, fc.integer({ min: 45, max: 240 }), (day, fixedRest) => {
        const minutes = sessionLengthChoices(day, { fixedRest }, null).map(
          (choice) => choice.estimatedMinutes
        );
        for (let i = 1; i < minutes.length; i++)
          expect(minutes[i - 1] - minutes[i]).toBeGreaterThanOrEqual(
            MIN_MINUTES_SAVED
          );
      })
    );
  });
});
