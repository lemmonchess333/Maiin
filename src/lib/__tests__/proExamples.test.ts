/**
 * The person's own numbers on the Pro offer. Each is worked out by the code
 * that does the job for Pro, so what these hold is that the offer says the
 * number Pro would give, and says nothing where Pro would do nothing.
 */
import { describe, expect, it } from "vitest";
import type { UserProfile } from "@/lib/auth";
import type { ProgramState } from "@/features/program/programTypes";
import type { Workout } from "@/lib/savedWorkouts";
import { MAX_WEEKLY_STEP_KCAL, resolveAdaptiveTarget } from "../adaptiveTarget";
import { goalCalorieOffset } from "../goalWeightPlan";
import { addLocalDays, localDateString } from "../dateHelpers";
import {
  FREE_CHART_DAYS,
  liftExample,
  raceExample,
  targetExample,
  trainingDayMacros,
} from "../proExamples";

const NOW = new Date(2026, 8, 28);
const day = (ago: number) => localDateString(addLocalDays(NOW, -ago));

const profile = (over: Record<string, unknown> = {}) =>
  ({
    uid: "u1",
    primaryGoal: "general_fitness",
    sex: "male",
    age: 32,
    heightCm: 180,
    weightKg: 82,
    targetCalories: 2600,
    targetProtein: 150,
    ...over,
  }) as unknown as UserProfile;

/** Three weeks of eating `kcal` at a steady weight. */
const steady = (kcal: number) => ({
  intakeByDay: Array.from({ length: 21 }, (_, i) => ({
    dateKey: day(i + 1),
    kcal,
  })),
  weighIns: Array.from({ length: 21 }, (_, i) => ({
    dateKey: day(i),
    weightKg: 82,
  })),
  loaded: true,
  now: NOW,
});

describe("targetExample", () => {
  it("says where the logs point, and how Pro would get there", () => {
    const example = targetExample({ profile: profile(), ...steady(2200) })!;
    expect(example.now).toBe(2600);
    expect(example.personal).toBeGreaterThan(2100);
    expect(example.personal).toBeLessThan(2300);
    expect(example.gathered).toBe(1);
    // Each week no further than the cap, and never past where it is going.
    [example.now, ...example.weeks].reduce((from, to) => {
      expect(Math.abs(to - from)).toBeLessThanOrEqual(MAX_WEEKLY_STEP_KCAL);
      expect(to).toBeGreaterThanOrEqual(Math.round(example.personal!));
      return to;
    });
    expect(example.weeks[0]).toBe(2600 - MAX_WEEKLY_STEP_KCAL);
  });

  it("stops at the week it arrives, and after four at the most", () => {
    const near = targetExample({ profile: profile(), ...steady(2500) })!;
    expect(near.weeks.length).toBeLessThan(3);
    expect(near.weeks.at(-1)).toBe(Math.round(near.personal!));
    const far = targetExample({ profile: profile(), ...steady(1900) })!;
    expect(far.weeks).toHaveLength(4);
  });

  it("offers no target read off days that were only part logged", () => {
    // 82 kg, 180 cm and 32 uses about 1,790 kcal lying still.
    const example = targetExample({ profile: profile(), ...steady(1200) })!;
    expect(example.personal).toBeNull();
    expect(example.weeks).toEqual([]);
    expect(example.gathered).toBeLessThan(1);
  });

  it("carries on from where Pro left the target, for someone who had it", () => {
    const back = profile({
      targetCalories: 2500,
      adaptiveCapState: {
        lastApplied: 2050,
        lastAppliedAt: addLocalDays(NOW, -40).toISOString(),
      },
    });
    const example = targetExample({ profile: back, ...steady(2000) })!;
    // The same account with Pro on, today.
    const asPro = resolveAdaptiveTarget({
      hasUser: true,
      isPro: true,
      isManualOverride: false,
      formulaTarget: 2500,
      goalOffset: goalCalorieOffset(back),
      ...steady(2000),
      capPrev: back.adaptiveCapState!,
      latched: 0,
    });
    expect(example.weeks[0]).toBe(asPro.view.value);
    expect(example.weeks[0]).toBeLessThan(2100);
    // The formula is still what they follow now.
    expect(example.now).toBe(2500);
  });

  it("starts again from the formula where Pro left one read off part-logged days", () => {
    // 82 kg, 180 cm and 32 uses about 1,790 kcal lying still, not 1,000.
    const back = profile({
      adaptiveCapState: {
        lastApplied: 1450,
        lastAppliedAt: addLocalDays(NOW, -40).toISOString(),
        maintenance: 1000,
      },
    });
    expect(targetExample({ profile: back, ...steady(2200) })!.weeks[0]).toBe(
      2600 - MAX_WEEKLY_STEP_KCAL
    );
  });

  it("before there is enough to go on, gives the target now and no other", () => {
    const example = targetExample({
      profile: profile(),
      intakeByDay: [],
      weighIns: [],
      loaded: true,
      now: NOW,
    })!;
    expect(example).toMatchObject({
      now: 2600,
      personal: null,
      weeks: [],
      gathered: 0,
    });
  });

  it("has nothing for a target set by hand, which Pro never moves, or for none", () => {
    expect(
      targetExample({
        profile: profile({ customCalorieTarget: 2000 }),
        ...steady(2200),
      })
    ).toBeNull();
    expect(
      targetExample({
        profile: profile({ targetCalories: undefined }),
        ...steady(2200),
      })
    ).toBeNull();
    expect(targetExample({ profile: null, ...steady(2200) })).toBeNull();
  });
});

describe("trainingDayMacros", () => {
  it("gives more carbs on the training day, at the same calories", () => {
    const { training, rest } = trainingDayMacros(profile(), null, NOW)!;
    expect(training.carbs).toBeGreaterThan(rest.carbs);
    expect(training.fat).toBeLessThan(rest.fat);
    const kcal = (d: { carbs: number; fat: number }) => d.carbs * 4 + d.fat * 9;
    expect(Math.abs(kcal(training) - kcal(rest))).toBeLessThan(12);
  });

  it("is null where there is no fat to move, so nobody is sold a shift of nothing", () => {
    expect(
      trainingDayMacros(
        profile({ targetCalories: 1500, targetProtein: 170 }),
        null,
        NOW
      )
    ).toBeNull();
    expect(trainingDayMacros(null)).toBeNull();
  });
});

const workout = (ago: number, weightKg: number, name = "Bench Press") =>
  ({
    id: `w${String(ago)}${name}`,
    date: day(ago),
    totalCalories: 0,
    exercises: [
      {
        exerciseId: name.toLowerCase().replace(" ", "-"),
        exerciseName: name,
        category: "Chest",
        caloriesBurned: 0,
        sets: [{ setNumber: 1, reps: 5, weightKg }],
      },
    ],
  }) as unknown as Workout;

describe("liftExample", () => {
  const year = [200, 170, 140, 100, 60, 20].map((ago, i) =>
    workout(ago, 60 + i * 5)
  );

  it("draws a lift from before the free 3 months to now, each point on its day", () => {
    const lift = liftExample(year, NOW)!;
    expect(lift.name).toBe("Bench Press");
    expect(lift.first).toMatchObject({ weight: 60, date: day(200) });
    expect(lift.latest).toMatchObject({ weight: 85, date: day(20) });
    expect(lift.points.map((p) => p.day)).toEqual(
      [200, 170, 140, 100, 60, 20].map(day)
    );
    expect(lift.freeFrom).toBe(day(FREE_CHART_DAYS));
  });

  it("is null until enough of the line is older than free charts reach", () => {
    expect(liftExample(year.slice(2), NOW)).toBeNull();
    expect(liftExample([], NOW)).toBeNull();
  });
});

describe("raceExample", () => {
  const goal = {
    distance: "half",
    targetDate: "2026-12-06",
    eventName: " Bath Half ",
  };
  const program = (over: Record<string, unknown> = {}) =>
    ({
      runPlan: {
        mode: "race_prep",
        currentWeek: 2,
        totalWeeks: 14,
        raceGoal: goal,
        ...over,
      },
    }) as unknown as ProgramState;

  it("says the week they are in, counted from 1", () => {
    expect(raceExample(profile({ raceGoal: goal }), program())).toEqual({
      race: "half marathon",
      eventName: "Bath Half",
      targetDate: "2026-12-06",
      week: 3,
      totalWeeks: 14,
    });
    expect(raceExample(profile(), program({ currentWeek: 20 }))!.week).toBe(14);
  });

  it("is null for a race that is free, no race, or a plan not read", () => {
    expect(
      raceExample(
        profile({ raceGoal: { ...goal, distance: "10k" } }),
        program()
      )
    ).toBeNull();
    expect(raceExample(profile(), program({ mode: "freeform" }))).toBeNull();
    expect(raceExample(profile({ raceGoal: goal }), null)).toBeNull();
  });
});
