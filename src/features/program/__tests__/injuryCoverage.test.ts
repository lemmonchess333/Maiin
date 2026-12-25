/**
 * Every plan the generator builds keeps the injury promises (Lift4 (11)).
 *
 * The injury options promise what changes, and `PROMISED` below spells out,
 * from each option's words, the lifts the generator can give that the
 * promise covers. Across the goals, day counts and equipment a plan can be
 * built for, with each injury and with all five: none of those lifts stays
 * in the plan; nothing in it needs equipment the person said they don't
 * have; no day holds a lift twice; and the next save swaps nothing more,
 * since no substitute is itself named for the injury it was chosen for.
 * Every pair of injuries is covered the same way, across the session
 * lengths and levels (H1). The list is written here, not read from `CONTRAINDICATED`, so the
 * table can't drop a lift without this failing.
 *
 * It replaces the sweep that ran the same checks over the hand-written
 * templates, which no longer build plans.
 */
import { describe, it, expect } from "vitest";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { getExerciseById } from "@/lib/exercises";
import type { PrimaryGoal, WorkoutDay } from "../programTypes";

/** What a home gym and a minimal setup train with (`matchTemplate.ts`). */
const OWNED: Record<string, ReadonlySet<string> | undefined> = {
  home_gym: new Set(["Dumbbells", "Bodyweight", "Kettlebell"]),
  minimal: new Set(["Dumbbells", "Bodyweight"]),
};

/** The generator's lifts each injury option's words name. */
const PROMISED: Record<string, readonly string[]> = {
  // "Avoids heavy loads on your spine"
  lower_back: [
    "deadlift",
    "db-rdl",
    "barbell-row",
    "squat",
    "front-squat",
    "overhead-press",
  ],
  // "Adjusts squat and lunge variations"
  knee: ["squat", "front-squat", "hack-squat", "leg-press"],
  // "Adjusts pressing movements"
  shoulder: [
    "overhead-press",
    "db-shoulder-press",
    "arnold-press",
    "bench-press",
    "tricep-dips",
    "pull-ups",
  ],
  // "Swaps heavy curls and dips for cable work"
  elbow: [
    "barbell-curl",
    "db-curl",
    "chin-ups",
    "pull-ups",
    "tricep-dips",
    "skull-crushers",
    "overhead-extension",
  ],
  // "Picks neutral-grip and machine variants"
  wrist: [
    "bench-press",
    "overhead-press",
    "barbell-curl",
    "front-squat",
    "skull-crushers",
    "tricep-dips",
  ],
};

const GOALS: PrimaryGoal[] = [
  "strength",
  "hypertrophy",
  "fat_loss",
  "general",
  "running",
];
const EQUIPMENT = ["full_gym", "home_gym", "minimal"] as const;
const INJURY_SETS = [
  ["lower_back"],
  ["knee"],
  ["shoulder"],
  ["elbow"],
  ["wrist"],
  ["lower_back", "knee", "shoulder", "elbow", "wrist"],
];

function input(
  primaryGoal: PrimaryGoal,
  liftDays: number,
  equipment: (typeof EQUIPMENT)[number],
  injuries: string[]
): PlanBuilderInput {
  return {
    primaryGoal,
    nutritionPhase: "recomp",
    experience: "intermediate",
    bodyweightKg: 80,
    sex: "male",
    liftDays,
    preferredSplit: "auto",
    runMode: "freeform",
    weeklyRunDays: 0,
    equipment,
    injuries,
    currentDate: "2026-03-08",
  } as PlanBuilderInput;
}

const ids = (workouts: WorkoutDay[]) =>
  workouts.map((d) => d.exercises.map((e) => e.exerciseId));

describe("injury coverage over the generator's plans", () => {
  it.each(INJURY_SETS.map((s) => [s.join("+"), s] as const))(
    "%s: swapped, once, with nothing left that the promise names",
    (_label, injuries) => {
      const issues: string[] = [];
      for (const goal of GOALS) {
        for (const liftDays of [2, 3, 4, 6]) {
          for (const equipment of EQUIPMENT) {
            const config = `${goal}/${liftDays}d/${equipment}`;
            const plan = buildPlan(
              input(goal, liftDays, equipment, [...injuries])
            ).programState;
            for (const day of plan.workouts) {
              const seen = new Set<string>();
              for (const ex of day.exercises) {
                if (seen.has(ex.exerciseId))
                  issues.push(`${config} ${day.dayName}: ${ex.exerciseId} x2`);
                seen.add(ex.exerciseId);
                const kit = getExerciseById(ex.exerciseId)?.equipment;
                if (kit && OWNED[equipment] && !OWNED[equipment]!.has(kit))
                  issues.push(
                    `${config} ${day.dayName}: ${ex.exerciseId} needs ${kit}`
                  );
                const named = injuries.filter((i) =>
                  PROMISED[i].includes(ex.exerciseId)
                );
                if (named.length > 0)
                  issues.push(
                    `${config} ${day.dayName}: ${ex.exerciseId} [${named.join(",")}]`
                  );
              }
            }
            const again = buildPlan({
              ...input(goal, liftDays, equipment, [...injuries]),
              existingState: plan,
              preserveHistory: true,
            }).programState;
            if (
              JSON.stringify(ids(again.workouts)) !==
              JSON.stringify(ids(plan.workouts))
            )
              issues.push(`${config}: the next save swapped again`);
          }
        }
      }
      expect(issues).toEqual([]);
    }
  );
});

const AREAS = Object.keys(PROMISED);
const PAIRS = AREAS.flatMap((a, i) => AREAS.slice(i + 1).map((b) => [a, b]));
const LEVELS = ["beginner", "intermediate", "advanced"] as const;

describe("two sore areas at once (H1)", () => {
  // Shoulder with lower back or wrist left a landmine press or a shoulder
  // press machine in every home plan of four days at 45 minutes or more.
  it.each(PAIRS.map((p) => [p.join("+"), p] as const))(
    "%s: every lift fits the kit and both areas, at any length",
    (_label, injuries) => {
      const issues: string[] = [];
      for (const experience of LEVELS)
        for (const equipment of EQUIPMENT)
          for (const liftDays of [2, 3, 4, 5, 6])
            for (const sessionMinutes of [30, 45, 60, 75]) {
              const { workouts } = buildPlan({
                ...input("hypertrophy", liftDays, equipment, [...injuries]),
                experience,
                sessionMinutes,
              }).programState;
              for (const day of workouts) {
                const at = `${experience}/${equipment}/${liftDays}d/${sessionMinutes} ${day.dayName}`;
                if (day.exercises.length < 2) issues.push(`${at}: too few`);
                for (const ex of day.exercises) {
                  const kit = getExerciseById(ex.exerciseId)?.equipment ?? "";
                  const owned = OWNED[equipment];
                  if (
                    (owned && !owned.has(kit)) ||
                    ex.notes?.includes("needs equipment") ||
                    injuries.some((i) => PROMISED[i].includes(ex.exerciseId))
                  )
                    issues.push(`${at}: ${ex.exerciseId}`);
                }
              }
            }
      expect(issues).toEqual([]);
    }
  );
});

describe("a beginner with a sore knee (H1)", () => {
  const plans = (injuries: string[], experience: string) =>
    EQUIPMENT.flatMap((equipment) =>
      [2, 3, 4, 5, 6].flatMap((liftDays) =>
        [30, 45, 60, 75].map(
          (sessionMinutes) =>
            buildPlan({
              ...input("general", liftDays, equipment, injuries),
              experience: experience as PlanBuilderInput["experience"],
              sessionMinutes,
            }).programState.workouts
        )
      )
    );

  it("squats to a bench, and never opens a day on a Bulgarian split squat", () => {
    for (const workouts of plans(["knee"], "beginner")) {
      const all = ids(workouts);
      expect(all.flat()).toContain("goblet-box-squat");
      expect(all.map((day) => day[0])).not.toContain("bulgarian-split");
    }
  });

  it("keeps the split squat for a lifter past their first months", () => {
    for (const workouts of plans(["knee"], "intermediate")) {
      expect(ids(workouts).flat()).toContain("bulgarian-split");
      expect(ids(workouts).flat()).not.toContain("goblet-box-squat");
    }
  });
});
