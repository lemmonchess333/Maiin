/**
 * Reference targets for the "other" nutrients surfaced in the Nutrition
 * breakdown — fiber, sugar, sodium. These are NOT the same KIND:
 *
 *   - fiber  → a GOAL: aim to reach it (more is good). IOM adequate intake
 *              is ~38 g/day (men) / ~25 g/day (women); with no sex stored
 *              it is the midpoint, 31.5 rounded to 32 g (`figureForSex`,
 *              the one rule for a figure that differs by sex).
 *   - sodium → a LIMIT: stay under it. FDA/AHA upper limit is 2300 mg/day.
 *   - sugar  → a soft LIMIT scaled to calories (see resolveMicroTargets):
 *              total-sugar data has no health cap, so it's a proportional
 *              15%-of-calories allowance (the MyFitnessPal standard), not a
 *              fixed added-sugar cap.
 *
 * The `kind` drives the UI: a goal fills toward 100% (good), a limit flags
 * a warning register once exceeded (over is the caution state, not the win).
 */
import { figureForSex, type Sex } from "./sex";

export type MicroKind = "goal" | "limit";

export interface MicroTarget {
  key: "fiber" | "sugar" | "sodium";
  label: string;
  target: number;
  unit: "g" | "mg";
  kind: MicroKind;
}

/** IOM adequate intake, grams a day. */
const FIBRE_GOAL_G: Readonly<Record<Sex, number>> = { male: 38, female: 25 };

// Sugar is 15% of the calorie target (4 kcal/g). Health guidance caps
// ADDED/free sugar (WHO <10% cal, AHA 25–36 g), but Gemini/barcode give us
// TOTAL sugar — and there is NO health limit for total sugar (fruit/dairy
// sugars aren't meant to be capped). So a fixed added-sugar cap would
// unfairly flag fruit eaters; the honest approach for total-sugar data is a
// proportional allowance, and 15%-of-calories is the established standard
// (MyFitnessPal's default). It scales with intake, sits between WHO's 10%
// (too strict for total) and Cal AI's lenient ~18%, and stays a soft "guide"
// (amber when over), not a health verdict. Falls back to a 2000-cal
// reference (~75 g) when no calorie target is known.
const SUGAR_CALORIE_FRACTION = 0.15;
const SUGAR_FALLBACK_CALORIES = 2000;

export function resolveMicroTargets(
  sex?: "male" | "female",
  calorieTarget?: number
): MicroTarget[] {
  const fiberGoal = Math.round(figureForSex(FIBRE_GOAL_G, sex));
  const cals =
    typeof calorieTarget === "number" && calorieTarget > 0
      ? calorieTarget
      : SUGAR_FALLBACK_CALORIES;
  const sugarGuide = Math.round((SUGAR_CALORIE_FRACTION * cals) / 4);
  return [
    {
      key: "fiber",
      label: "Fibre",
      target: fiberGoal,
      unit: "g",
      kind: "goal",
    },
    {
      key: "sugar",
      label: "Sugar",
      target: sugarGuide,
      unit: "g",
      kind: "limit",
    },
    { key: "sodium", label: "Sodium", target: 2300, unit: "mg", kind: "limit" },
  ];
}

export type AthleteMicroKey =
  | "potassium"
  | "calcium"
  | "iron"
  | "magnesium"
  | "vitaminC"
  | "vitaminD"
  | "saturatedFat"
  | "caffeine";

export const ATHLETE_MICRO_KEYS: readonly AthleteMicroKey[] = [
  "potassium",
  "calcium",
  "iron",
  "magnesium",
  "vitaminC",
  "vitaminD",
  "saturatedFat",
  "caffeine",
];

export interface AthleteMicroTarget {
  key: AthleteMicroKey;
  label: string;
  target: number;
  unit: "g" | "mg" | "mcg";
  kind: MicroKind;
  group: "electrolytes" | "vitamins" | "limits";
}

/** IOM / NIH adult daily reference intakes relevant to endurance and strength athletes. */
const POTASSIUM_GOAL_MG: Readonly<Record<Sex, number>> = {
  male: 3400,
  female: 2600,
};
const IRON_GOAL_MG: Readonly<Record<Sex, number>> = { male: 8, female: 18 };
const MAGNESIUM_GOAL_MG: Readonly<Record<Sex, number>> = {
  male: 400,
  female: 310,
};
const VITAMIN_C_GOAL_MG: Readonly<Record<Sex, number>> = {
  male: 90,
  female: 75,
};
/** WHO / AHA saturated-fat ceiling: 10% of daily calories (9 kcal/g). */
const SAT_FAT_CALORIE_FRACTION = 0.1;

/**
 * Reference targets for athlete micronutrients & electrolytes shown inside
 * the Nutrition breakdown sheet's expandable "Vitamins & electrolytes" panel.
 * Kept separate from `resolveMicroTargets` so the core three-row breakdown
 * (fibre, sugar, sodium) stays untouched.
 */
export function resolveAthleteMicroTargets(
  sex?: "male" | "female",
  calorieTarget?: number
): AthleteMicroTarget[] {
  const cals =
    typeof calorieTarget === "number" && calorieTarget > 0
      ? calorieTarget
      : SUGAR_FALLBACK_CALORIES;
  const satFatLimit = Math.round((SAT_FAT_CALORIE_FRACTION * cals) / 9);
  return [
    {
      key: "potassium",
      label: "Potassium",
      target: Math.round(figureForSex(POTASSIUM_GOAL_MG, sex)),
      unit: "mg",
      kind: "goal",
      group: "electrolytes",
    },
    {
      key: "calcium",
      label: "Calcium",
      target: 1000,
      unit: "mg",
      kind: "goal",
      group: "electrolytes",
    },
    {
      key: "magnesium",
      label: "Magnesium",
      target: Math.round(figureForSex(MAGNESIUM_GOAL_MG, sex)),
      unit: "mg",
      kind: "goal",
      group: "electrolytes",
    },
    {
      key: "iron",
      label: "Iron",
      target: Math.round(figureForSex(IRON_GOAL_MG, sex)),
      unit: "mg",
      kind: "goal",
      group: "vitamins",
    },
    {
      key: "vitaminC",
      label: "Vitamin C",
      target: Math.round(figureForSex(VITAMIN_C_GOAL_MG, sex)),
      unit: "mg",
      kind: "goal",
      group: "vitamins",
    },
    {
      key: "vitaminD",
      label: "Vitamin D",
      target: 15,
      unit: "mcg",
      kind: "goal",
      group: "vitamins",
    },
    {
      key: "saturatedFat",
      label: "Saturated fat",
      target: satFatLimit,
      unit: "g",
      kind: "limit",
      group: "limits",
    },
    {
      key: "caffeine",
      label: "Caffeine",
      target: 400,
      unit: "mg",
      kind: "limit",
      group: "limits",
    },
  ];
}
