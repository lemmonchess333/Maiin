/**
 * A load moved to new reps, or to another lift, lands on the lift's own kit
 * and never under the bar (engine audit, 30 November 2026, S6 to S8;
 * Lift4 (6), Lift18 call 3, Pgm8 L15). A single 2.5 kg or 5 lb step put a
 * lateral raise at 7.5 kg where the rack has 7 and 8, an lb lifter's added
 * lifts on kg steps, and a bench last done at the empty bar back under it.
 */
import { describe, expect, it } from "vitest";
import { lbToKg } from "@/lib/weightUnits";
import { addedLiftWeight, lastLoadFor, withLastLoads } from "../carriedLoads";
import { barWeight, lighterOnTheKit, loadGridFor } from "../loadSteps";
import { represcribeWorkouts, withRoleNumbers } from "../represcribe";
import { exerciseAddedToday } from "../sessionAdd";
import {
  addedExerciseWeight,
  loadContextFrom,
  weightAfterExerciseSwap,
} from "../startingLoads";
import type { ProgramExercise, WorkoutDay } from "../programTypes";

const sets = (id: string, weightKg: number, reps: number) =>
  new Map([[id, [1, 2, 3].map(() => ({ weightKg, reps }))]]);
const onKit = (id: string, kg: number, unit: "kg" | "lbs") =>
  Math.abs(loadGridFor(id, false, unit).nearest(kg) - kg) < 1e-6;

describe("lighterOnTheKit", () => {
  it("puts a dumbbell on the rack and a bell on its sizes", () => {
    expect(lighterOnTheKit("lateral-raise", 8, 7.4)).toBe(7);
    expect(lighterOnTheKit("kettlebell-swing", 16, 15.1)).toBe(16);
    expect(lighterOnTheKit("kettlebell-swing", 16, 14.6)).toBe(14);
  });

  it("never makes a weight heavier, nor a loaded lift nothing", () => {
    expect(lighterOnTheKit("lateral-raise", 2, 2.4)).toBe(2);
    expect(lighterOnTheKit("lat-pulldown", 5, 0.8)).toBe(2.5);
  });

  it("keeps a barbell on the bar of the lifter's kit", () => {
    expect(lighterOnTheKit("bench-press", 20, 17.8)).toBe(20);
    expect(lighterOnTheKit("bench-press", barWeight("lbs"), 18, "lbs")).toBe(
      barWeight("lbs")
    );
    // Already under it, it stays where it was.
    expect(lighterOnTheKit("bench-press", 15, 12)).toBe(15);
  });
});

describe("a load moved to new reps (S7)", () => {
  it("carries a light dumbbell onto the rack", () => {
    // 8 kg for 8 to 12 reps: 7.26 kg by Epley, 7 on the rack (was 7.5).
    expect(
      lastLoadFor(
        { exerciseId: "lateral-raise" },
        12,
        sets("lateral-raise", 8, 8)
      )
    ).toBe(7);
    expect(
      lastLoadFor(
        { exerciseId: "kettlebell-swing" },
        15,
        sets("kettlebell-swing", 16, 10)
      )
    ).toBe(14);
  });

  it("puts a training block's dumbbells on the rack, both sides", () => {
    const day: WorkoutDay = {
      dayName: "Upper",
      dayType: "upper",
      completed: false,
      exercises: [
        {
          name: "Lateral Raise",
          exerciseId: "lateral-raise",
          instanceId: "raise",
          isAccessory: true,
          sets: 3,
          reps: 8,
          baseReps: 8,
          weight: 8,
        } as ProgramExercise,
      ],
    };
    const raise = represcribeWorkouts([day], "hypertrophy", "intermediate")[0]
      .exercises[0];
    expect(raise.reps).toBeGreaterThan(8);
    expect(onKit("lateral-raise", raise.weight, "kg")).toBe(true);
  });

  it("swaps a barbell lift for dumbbells on the rack", () => {
    const swapped = weightAfterExerciseSwap(
      {
        exerciseId: "bench-press",
        weight: 22.5,
        movementCategory: "horizontal_push",
        reps: 8,
      },
      "db-bench"
    );
    expect(swapped.weight).toBeGreaterThan(0);
    expect(onKit("db-bench", swapped.weight, "kg")).toBe(true);
  });
});

describe("an lb lifter's added lift (S6)", () => {
  const lb = loadContextFrom({
    weightKg: 80,
    gender: "male",
    experience: "beginner",
    liftingWeightUnit: "lbs",
  } as never);

  it("starts a barbell lift at the 45 lb bar", () => {
    const weight = addedExerciseWeight("barbell-curl", lb ?? undefined);
    expect(weight).toBeGreaterThanOrEqual(lbToKg(45) - 1e-9);
  });

  it("lands on the lb kit, never heavier at more reps", () => {
    for (const id of [
      "lateral-raise",
      "cable-crunch",
      "standing-calf-raise",
      "cable-woodchopper",
    ]) {
      const added = exerciseAddedToday(id, {
        instanceId: "x",
        goal: "hypertrophy",
        experience: "beginner",
        ...(lb ? { loadContext: lb } : {}),
        unit: "lbs",
      });
      expect(onKit(id, added.weight, "lbs"), `${id} ${added.weight}`).toBe(
        true
      );
    }
    const last = exerciseAddedToday("lateral-raise", {
      instanceId: "x",
      goal: "hypertrophy",
      experience: "beginner",
      unit: "lbs",
      lastSets: sets("lateral-raise", lbToKg(5), 10),
    });
    expect(last.weight).toBeLessThanOrEqual(lbToKg(5) + 1e-9);
  });

  it("takes its role's numbers on the lb kit on Train", () => {
    const weight = addedLiftWeight("cable-crunch", {
      loadContext: lb ?? undefined,
    });
    const day: WorkoutDay = {
      dayName: "Upper",
      dayType: "upper",
      completed: false,
      exercises: [
        {
          name: "Cable Crunch",
          exerciseId: "cable-crunch",
          instanceId: "c",
          sets: 3,
          reps: 10,
          weight,
        } as ProgramExercise,
      ],
    };
    const after = withRoleNumbers(
      [day],
      0,
      "c",
      "hypertrophy",
      "beginner",
      undefined,
      "lbs"
    )[0].exercises[0];
    expect(onKit("cable-crunch", after.weight, "lbs")).toBe(true);
  });
});

/* Audit H18 (1 December 2026): the load context carries the lifter's unit
   only with a body weight known, and Add read last time's weight on kg
   steps without one: an lb lifter's bench last done 135 lb x 5 came in at
   60 kg, 132.3 lb, off their bar. */
describe("an lb lifter's added lift with no body weight known", () => {
  const last = sets("bench-press", lbToKg(135), 5);
  const reps = 6;

  it("lands on the lb kit, added in a session", () => {
    const added = exerciseAddedToday("bench-press", {
      instanceId: "x",
      goal: "general",
      experience: "intermediate",
      unit: "lbs",
      lastSets: last,
    });
    expect(onKit("bench-press", added.weight, "lbs"), `${added.weight}`).toBe(
      true
    );
    expect(added.weight).toBeLessThanOrEqual(lbToKg(135) + 1e-9);
  });

  it("lands on the lb kit, added on Train", () => {
    const weight = addedLiftWeight("bench-press", {
      lastSets: last,
      reps,
      unit: "lbs",
    });
    expect(onKit("bench-press", weight, "lbs"), `${weight}`).toBe(true);
  });
});

describe("a barbell carried from its last session (S8)", () => {
  it("stays on the bar at more reps", () => {
    expect(
      lastLoadFor({ exerciseId: "bench-press" }, 8, sets("bench-press", 20, 5))
    ).toBe(20);
    expect(
      lastLoadFor(
        { exerciseId: "bench-press" },
        12,
        sets("bench-press", barWeight("lbs"), 5),
        "lbs"
      )
    ).toBe(barWeight("lbs"));
  });

  it("starts Add lifting's plan at the bar", () => {
    const day: WorkoutDay = {
      dayName: "Upper",
      dayType: "upper",
      completed: false,
      exercises: [
        {
          name: "Bench Press",
          exerciseId: "bench-press",
          instanceId: "b",
          sets: 3,
          reps: 8,
          baseReps: 8,
          weight: 40,
        } as ProgramExercise,
      ],
    };
    const [carried] = withLastLoads([day], sets("bench-press", 20, 5));
    expect(carried.exercises[0].weight).toBe(20);
  });

  it("adds an exercise last done at the bar at the bar", () => {
    const added = exerciseAddedToday("bench-press", {
      instanceId: "x",
      goal: "strength",
      experience: "beginner",
      lastSets: sets("bench-press", 20, 5),
    });
    expect(added.weight).toBeGreaterThanOrEqual(20);
  });
});
