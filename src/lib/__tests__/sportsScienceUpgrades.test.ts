import { describe, it, expect } from "vitest";
import { plannedQualityRunDays } from "@/features/program/runPlacement";
import {
  orderForAdjacency,
  sessionsBeforeLongRuns,
  sessionsBeforeQualityRuns,
} from "@/features/program/overlapModel";
import {
  heatHoldsBenchmark,
  marathonDurabilityRange,
  predictedRaceTimesFromFitness,
} from "@/lib/runPaces";
import {
  benchmarkEffortOf,
  HILLY_BENCHMARK_GAIN_PER_KM,
} from "@/lib/benchmarkEfforts";
import {
  judgementCreditsFor,
  weeklyVolumeByJudgementMuscle,
} from "@/features/program/volumeModel";
import { performedWeeklyVolume } from "@/lib/performedVolume";
import type { WorkoutDay } from "@/features/program/programTypes";

function makeWorkoutDay(
  dayName: string,
  exercises: Array<{
    exerciseId: string;
    name: string;
    movementCategory: WorkoutDay["exercises"][number]["movementCategory"];
    sets: number;
  }>
): WorkoutDay {
  return {
    dayName,
    dayType: "strength",
    completed: false,
    exercises: exercises.map((ex) => ({
      ...ex,
      reps: 8,
      weight: 60,
      progressionType: "double",
      lastSuccessfulWeight: 60,
      lastAttemptedWeight: 60,
      consecutiveFailures: 0,
      plateauCount: 0,
      performanceHistory: [],
      lastPerformance: null,
    })),
  };
}

describe("quality-run eves, from the plan's real quality runs (Pgm9 STATUS)", () => {
  // weekSchedule and dayIndex are 0 (Sun) .. 6 (Sat)
  const run = (dayIndex: number, templateId: string, over = {}) => ({
    dayIndex,
    templateId,
    ...over,
  });
  const legs = (name = "Lower") =>
    makeWorkoutDay(name, [
      {
        exerciseId: "squat",
        name: "Back Squat",
        movementCategory: "knee_dominant",
        sets: 4,
      },
      {
        exerciseId: "romanian-deadlift",
        name: "Romanian Deadlift",
        movementCategory: "hip_dominant",
        sets: 4,
      },
    ]);
  const upper = (name = "Upper") =>
    makeWorkoutDay(name, [
      {
        exerciseId: "bench-press",
        name: "Bench Press",
        movementCategory: "horizontal_push",
        sets: 4,
      },
    ]);

  it("reads the quality days off the runs, by the session each day holds now", () => {
    expect(
      plannedQualityRunDays([
        run(0, "long_14k"),
        run(3, "fartlek_30"),
        run(1, "easy_30"),
        run(5, "easy_30", { userOverride: "tempo_20" }),
        run(4, "tempo_20", { status: "skipped" }),
      ])
    ).toEqual([3, 5]);
    expect(plannedQualityRunDays([run(2, "easy_30_strides")])).toEqual([]);
    expect(plannedQualityRunDays(undefined)).toEqual([]);
  });

  it("names the eve of a real quality run, and none for a plan with no quality run", () => {
    const schedule = [
      { day: 0, type: "run" }, // Sun (long)
      { day: 1, type: "lift" }, // Mon
      { day: 2, type: "run" }, // Tue
      { day: 3, type: "lift" }, // Wed
      { day: 4, type: "run" }, // Thu
      { day: 5, type: "rest" }, // Fri
      { day: 6, type: "lift" }, // Sat (eve of Sun long)
    ];
    expect(sessionsBeforeLongRuns(schedule, 3)).toEqual([2]);
    // Thursday's tempo: Wednesday's lift is its eve.
    expect(sessionsBeforeQualityRuns(schedule, 3, [4])).toEqual([1]);
    // Tuesday's: Monday's.
    expect(sessionsBeforeQualityRuns(schedule, 3, [2])).toEqual([0]);
    // No quality run that week, or none given: nothing is weighed.
    expect(sessionsBeforeQualityRuns(schedule, 3, [])).toEqual([]);
    expect(sessionsBeforeQualityRuns(schedule, 3, undefined)).toEqual([]);
    // The long run's eve is not counted twice.
    expect(sessionsBeforeQualityRuns(schedule, 3, [0])).toEqual([]);
  });

  it("moves heavy legs off a real quality run's eve, and leaves the order alone without one", () => {
    const twoDaySchedule = [
      { day: 0, type: "run" }, // Sun long
      { day: 1, type: "rest" },
      { day: 2, type: "lift" }, // Tue (index 0)
      { day: 3, type: "rest" },
      { day: 4, type: "lift" }, // Thu (index 1)
      { day: 5, type: "run" }, // Fri
      { day: 6, type: "rest" },
    ];
    const week = [upper(), legs()];
    const withQuality = orderForAdjacency(week, twoDaySchedule, false, {
      qualityRunDays: [5],
    });
    expect(withQuality.map((d) => d.dayName)).toEqual(["Lower", "Upper"]);
    // Friday's run is easy this week: the plan's order stands.
    expect(orderForAdjacency(week, twoDaySchedule, false, {})).toBe(week);
    expect(
      orderForAdjacency(week, twoDaySchedule, false, { qualityRunDays: [] })
    ).toBe(week);
  });

  it("a six-and-six week with its quality run on Wednesday keeps the squat off Tuesday", () => {
    // The evaluation's D: lifts Monday to Saturday, the long run Sunday and
    // the scheduler's one quality run on Wednesday (it holds a second one by
    // default only where both are clear of lifting). The guess from the
    // week's shape said Tuesday and Thursday, and so put the squat day on
    // Tuesday, the eve of the real one.
    const sixAndSix = [
      { day: 0, type: "run" },
      { day: 1, type: "both" },
      { day: 2, type: "both" },
      { day: 3, type: "both" },
      { day: 4, type: "both" },
      { day: 5, type: "both" },
      { day: 6, type: "lift" },
    ];
    const week = [
      upper("Pull A"),
      legs("Legs Squat"),
      upper("Push A"),
      legs("Legs Deadlift"),
      upper("Push B"),
      upper("Pull B"),
    ];
    const ordered = orderForAdjacency(week, sixAndSix, false, {
      qualityRunDays: [3],
    });
    // Index 1 is Tuesday, the eve of Wednesday's quality run.
    expect(ordered[1].dayName.startsWith("Legs")).toBe(false);
    // Saturday (index 5) is the long run's eve: no leg day there either.
    expect(ordered[5].dayName.startsWith("Legs")).toBe(false);
  });
});

describe("mileage-based marathon durability range", () => {
  const fitness = {
    benchmark: { distanceM: 5000, timeS: 1500 }, // 25:00 5K
    vdot: null,
    source: "derived" as const,
  };

  it("widens durability range on low mileage, caps at +12%, and narrows/clears on high mileage", () => {
    const times = predictedRaceTimesFromFitness(fitness)!;
    const lowMileage = marathonDurabilityRange(fitness, 20);
    const medMileage = marathonDurabilityRange(fitness, 55);
    const highMileage = marathonDurabilityRange(fitness, 110);

    expect(lowMileage).not.toBeNull();
    expect(lowMileage!.fastS).toBe(times.marathon);
    expect(lowMileage!.slowS).toBeLessThanOrEqual(
      Math.round(times.marathon * 1.12)
    );
    expect(medMileage).not.toBeNull();
    expect(medMileage!.slowS).toBeLessThan(lowMileage!.slowS);
    expect(highMileage).toBeNull();
  });

  it("falls back to +5% when recentWeeklyKm is absent for VDOT < 55 and null for >= 55", () => {
    const times = predictedRaceTimesFromFitness(fitness)!;
    expect(marathonDurabilityRange(fitness, null)).toEqual({
      fastS: times.marathon,
      slowS: Math.round(times.marathon * 1.05),
    });

    const elite = {
      benchmark: { distanceM: 5000, timeS: 1050 }, // 17:30 5K (VDOT > 55)
      vdot: null,
      source: "race" as const,
    };
    expect(marathonDurabilityRange(elite, null)).toBeNull();
  });
});

describe("hill-protected VDOT benchmarks", () => {
  it("stamps hillyRun when elevation gain per km reaches HILLY_BENCHMARK_GAIN_PER_KM", () => {
    const flat = benchmarkEffortOf({
      distance: 5000,
      duration: 1500,
      avgPace: 300,
      activityType: "race",
      elevationGain: 40, // 8 m/km
    });
    const hilly = benchmarkEffortOf({
      distance: 5000,
      duration: 1650,
      avgPace: 330,
      activityType: "race",
      elevationGain: HILLY_BENCHMARK_GAIN_PER_KM * 5, // 15 m/km
    });

    expect(flat?.hillyRun).toBeUndefined();
    expect(hilly?.hillyRun).toBe(true);
  });

  it("holds benchmark VDOT on a slower hilly effort while still allowing faster hilly efforts to raise it", () => {
    const hillyEffort = benchmarkEffortOf({
      distance: 5000,
      duration: 1650,
      avgPace: 330,
      activityType: "race",
      elevationGain: 100,
    })!;
    expect(heatHoldsBenchmark({ effort: hillyEffort, vdot: 35 }, 42)).toBe(
      true
    );
    expect(heatHoldsBenchmark({ effort: hillyEffort, vdot: 45 }, 42)).toBe(
      false
    );
  });
});

describe("fractional (0.5×) synergist volume counting", () => {
  it("keeps ADR-0010 1:1 default and halves secondary muscle credits at 0.5×", () => {
    const bench = {
      exerciseId: "bench-press",
      movementCategory: "horizontal_push" as const,
    };
    const fullCredits = judgementCreditsFor(bench)!;
    const fractionalCredits = judgementCreditsFor(bench, 0.5)!;

    expect(fullCredits.get("Chest")).toBe(1);
    expect(fullCredits.get("Triceps")).toBe(1);
    expect(fractionalCredits.get("Chest")).toBe(1);
    expect(fractionalCredits.get("Triceps")).toBe(0.5);

    const day = [{ exercises: [{ ...bench, sets: 4 }] }];
    const fullVol = weeklyVolumeByJudgementMuscle(day);
    const fracVol = weeklyVolumeByJudgementMuscle(day, 0.5);
    expect(fullVol.find((r) => r.muscle === "Triceps")?.sets).toBe(4);
    expect(fracVol.find((r) => r.muscle === "Triceps")?.sets).toBe(2);
  });

  it("propagates secondaryWeight through performedWeeklyVolume", () => {
    const workouts = [
      {
        date: "2026-11-16",
        exercises: [
          {
            exerciseId: "bench-press",
            exerciseName: "Bench Press",
            sets: [{ reps: 8 }, { reps: 8 }, { reps: 8 }, { reps: 8 }],
          },
        ],
      },
    ];
    const opts = {
      weekKeys: ["2026-11-16"],
      primaryGoal: "hypertrophy",
    };
    const full = performedWeeklyVolume(workouts, opts);
    const frac = performedWeeklyVolume(workouts, {
      ...opts,
      secondaryWeight: 0.5,
    });
    expect(full.find((r) => r.muscle === "Chest")?.setsPerWeek).toBe(4);
    expect(full.find((r) => r.muscle === "Triceps")?.setsPerWeek).toBe(4);
    expect(frac.find((r) => r.muscle === "Chest")?.setsPerWeek).toBe(4);
    expect(frac.find((r) => r.muscle === "Triceps")?.setsPerWeek).toBe(2);
  });
});
