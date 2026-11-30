/**
 * Swap for today moves the new exercise's last weight to the slot's reps,
 * as Add exercise and Train's Replace do (`lastLoadFor`). It took the last
 * weight at the slot's reps as it was: a deadlift last done 3 x 5 at
 * 105 kg in a Romanian deadlift's 3 x 8 slot started at 105 kg x 8, and in
 * a leg curl's 10-rep slot at 105 kg x 10 (engine audit, 30 November 2026,
 * S2).
 */
import { describe, it, expect } from "vitest";
import { swappedForToday } from "../sessionSwap";
import { scaleLoadForReps } from "../represcribe";
import { normalizeExercise, type ProgramExercise } from "../programTypes";

const slot = (over: Partial<ProgramExercise>): ProgramExercise =>
  normalizeExercise({
    name: "Romanian Deadlift",
    exerciseId: "romanian-deadlift",
    instanceId: "rdl",
    movementCategory: "hip_dominant",
    sets: 3,
    reps: 8,
    baseReps: 8,
    repRangeMax: 12,
    weight: 67.5,
    progressionType: "double",
    ...over,
  } as ProgramExercise);
const deadliftLastTime = [5, 5, 5].map((reps) => ({ weight: 105, reps }));

describe("Swap for today", () => {
  it("moves the last weight to the slot's reps", () => {
    const swapped = swappedForToday(slot({}), "deadlift", {
      lastWeight: 105,
      lastSets: deadliftLastTime,
    });
    expect(swapped.reps).toBe(8);
    expect(swapped.weight).toBe(scaleLoadForReps(105, 5, 8));
    expect(swapped.weight).toBeLessThan(105);
    const curlSlot = swappedForToday(
      slot({ exerciseId: "seated-leg-curl", reps: 10, baseReps: 10 }),
      "deadlift",
      { lastWeight: 105, lastSets: deadliftLastTime }
    );
    expect(curlSlot.weight).toBe(scaleLoadForReps(105, 5, 10));
  });

  it("never adds load for fewer reps than last time", () => {
    const swapped = swappedForToday(
      slot({ reps: 3, baseReps: 3 }),
      "deadlift",
      {
        lastWeight: 105,
        lastSets: deadliftLastTime,
      }
    );
    expect(swapped.weight).toBe(105);
  });

  it("keeps a bodyweight lift's added load as it was last lifted", () => {
    const swapped = swappedForToday(slot({}), "pull-ups", {
      lastWeight: 10,
      lastSets: [5, 5, 5].map((reps) => ({ weight: 10, reps })),
    });
    expect(swapped.weight).toBe(10);
  });
});
