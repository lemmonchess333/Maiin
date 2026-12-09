import { describe, it, expect } from "vitest";
import { buildSessionMuscleMap } from "../sessionMuscleMap";
import { workoutExerciseComparisons } from "../workoutBests";
import type { Workout } from "../savedWorkouts";

describe("buildSessionMuscleMap", () => {
  it("aggregates working sets, excludes warm-ups and timed tonnage, and assigns relative share tiers", () => {
    const model = buildSessionMuscleMap([
      {
        name: "Barbell Bench Press",
        exerciseId: "bench-press",
        movementCategory: "horizontal_push",
        sets: [
          { reps: 10, weightKg: 40, type: "warmup" },
          { reps: 6, weightKg: 90, type: "working" },
          { reps: 6, weightKg: 92.5, type: "working" },
          { reps: 6, weightKg: 92.5, type: "working" },
        ],
        hasBest: true,
      },
      {
        name: "Cable Triceps Pushdown",
        exerciseId: "triceps-pushdown",
        movementCategory: "arms_triceps",
        sets: [{ reps: 12, weightKg: 30, type: "working" }],
      },
      {
        name: "Weighted Plank",
        exerciseId: "plank",
        movementCategory: "core",
        repUnit: "seconds",
        sets: [{ reps: 60, weightKg: 20, type: "working" }],
      },
    ]);

    expect(model.totalSets).toBe(5);
    // Plank timed hold contributes 0 tonnage; bench (540 + 555 + 555) + pushdown (360) = 2010
    expect(model.totalVolumeKg).toBe(2010);
    expect(model.groups.map((g) => g.group)).toEqual([
      "Chest",
      "Triceps",
      "Core",
    ]);

    const chest = model.groups[0];
    expect(chest.sets).toBe(3);
    expect(chest.sharePct).toBe(60);
    expect(chest.tier).toBe("high");
    expect(chest.hasBest).toBe(true);
    expect(chest.topSet?.weightKg).toBe(92.5);
    expect(chest.topSet?.reps).toBe(6);

    const core = model.groups[2];
    expect(core.volumeKg).toBe(0);
    expect(core.topSet?.timed).toBe(true);
    expect(core.topSet?.reps).toBe(60);

    expect(model.muscleToGroup.get("chest")).toBe("Chest");
    expect(model.muscleToGroup.get("triceps")).toBe("Triceps");
    expect(model.exerciseGroupByIndex).toEqual(["Chest", "Triceps", "Core"]);
  });

  it("infers movement categories when category field is absent or coarse", () => {
    const model = buildSessionMuscleMap([
      {
        name: "Pull-Ups",
        movementCategory: "pull",
        sets: [{ reps: 8, weightKg: 0, type: "working" }],
      },
    ]);
    expect(model.groups).toHaveLength(1);
    expect(model.groups[0].group).toBe("Lats");
    expect(model.groups[0].muscles).toContain("upper-back");
  });
});

describe("workoutExerciseComparisons", () => {
  const makeWorkout = (
    id: string,
    date: string,
    exercises: Workout["exercises"]
  ): Workout => ({
    id,
    date,
    notes: "",
    createdAt: null as unknown as Workout["createdAt"],
    durationMinutes: 45,
    totalCalories: 250,
    exercises,
  });

  it("compares each lift against the most recent earlier workout and ignores later ones", () => {
    const earlier = makeWorkout("w1", "2026-10-01", [
      {
        exerciseId: "bench-press",
        exerciseName: "Barbell Bench Press",
        category: "horizontal_push",
        caloriesBurned: 0,
        sets: [{ setNumber: 1, reps: 6, weightKg: 85, type: "working" }],
      },
    ]);
    const current = makeWorkout("w2", "2026-10-08", [
      {
        exerciseId: "bench-press",
        exerciseName: "Barbell Bench Press",
        category: "horizontal_push",
        caloriesBurned: 0,
        sets: [
          { setNumber: 1, reps: 10, weightKg: 40, type: "warmup" },
          { setNumber: 2, reps: 6, weightKg: 90, type: "working" },
        ],
      },
    ]);
    const future = makeWorkout("w3", "2026-10-15", [
      {
        exerciseId: "bench-press",
        exerciseName: "Barbell Bench Press",
        category: "horizontal_push",
        caloriesBurned: 0,
        sets: [{ setNumber: 1, reps: 6, weightKg: 100, type: "working" }],
      },
    ]);

    const comparisons = workoutExerciseComparisons(current, [
      earlier,
      current,
      future,
    ]);
    const bench = comparisons.get(0);
    expect(bench).toBeDefined();
    expect(bench?.weightDeltaKg).toBe(5);
    expect(bench?.repsDelta).toBe(0);
    expect(bench?.currentPct).toBe(100);
    expect(bench?.previousPct).toBeLessThan(100);
  });
});
