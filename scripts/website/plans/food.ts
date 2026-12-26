/**
 * Friday's food, from the code that reads a typed meal on the phone
 * (`parseFoodText`), so a line on the site is what the app logs for it.
 */
import { parseFoodText } from "@/lib/nlFoodParser";
import { finishSuggestions, FINISH_SOURCE } from "@/lib/finishMyDay";
import { calculateTDEE, type ActivityLevel } from "@/lib/tdee";
import { activityLevelForPlan } from "@/lib/trainingActivityLevel";
import { plannedTraining } from "@/features/program/plannedTraining";
import { calculateEMA } from "@/utils/weightTrend";
import type { Meal } from "@/hooks/useMeals";
import type { SiteMacros, SiteMeal } from "@/website/data/types";
import { RUNNER, START } from "./runner";
import { dayAfter } from "./dates";
import type { PrintedSeason } from "./season";

const DAY = "2027-02-12";

const BODY = {
  weightKg: RUNNER.weightKg,
  heightCm: RUNNER.heightCm,
  age: RUNNER.age,
  sex: "female",
} as const;

/** The activity level setup saves for the runner: the plan's own lifts and
 *  kilometres, as `setupActivityLevel` reads them (G1). */
export function foodActivity(season: PrintedSeason): ActivityLevel {
  const morning = season.mornings.get(START);
  const planned =
    morning &&
    plannedTraining({
      profile: morning.profile,
      programState: morning.state,
      today: START,
    });
  if (!planned || planned.runKm === 0)
    throw new Error("the plan has no ordinary week to eat for");
  return activityLevelForPlan(BODY, planned);
}

/** The runner's day of food, at the level above. */
export function foodTarget(season: PrintedSeason): SiteMacros {
  const t = calculateTDEE(
    BODY.weightKg,
    BODY.heightCm,
    BODY.age,
    foodActivity(season),
    "recomp",
    BODY.sex
  );
  return {
    kcal: t.targetCalories,
    protein: t.protein,
    carbs: t.carbs,
    fat: t.fat,
  };
}

/** A typed line as the phone reads it. Fails on a food it does not know: the
 *  site shows no meal the app would ask about. */
export function meal(
  typed: string,
  name: string,
  slot: SiteMeal["slot"],
  time: string
): SiteMeal {
  const items = parseFoodText(typed).map((food) => {
    if (food.unrecognized || food.calories <= 0)
      throw new Error(`the phone does not read "${typed}"`);
    return {
      name: food.name,
      kcal: Math.round(food.calories),
      protein: Math.round(food.protein),
      carbs: Math.round(food.carbs),
      fat: Math.round(food.fat),
    };
  });
  return { typed, name, slot, time, items, ...total(items) };
}

export const total = (rows: readonly SiteMacros[]): SiteMacros => ({
  kcal: rows.reduce((sum, r) => sum + r.kcal, 0),
  protein: rows.reduce((sum, r) => sum + r.protein, 0),
  carbs: rows.reduce((sum, r) => sum + r.carbs, 0),
  fat: rows.reduce((sum, r) => sum + r.fat, 0),
});

export const foodDay = () => [
  meal(
    "porridge with a banana, a coffee with milk",
    "Porridge, banana and a coffee",
    "Breakfast",
    "07:40"
  ),
  meal(
    "150g chicken breast and 150g cooked rice",
    "Chicken and rice",
    "Lunch",
    "13:13"
  ),
  meal(
    "greek yoghurt with berries, 30g almonds",
    // Named by its first food, as the pictures of the app have it: the app
    // draws a row from its name, and "almonds" draws biscuits.
    "Greek yoghurt with berries",
    "Snacks",
    "16:20"
  ),
  meal(
    "150g salmon, 150g rice and 100g broccoli",
    "Salmon, rice and broccoli",
    "Dinner",
    "19:31"
  ),
];

/** Lines to try in the food page's composer. */
export const typedExamples = () => [
  meal("2 eggs on toast", "2 eggs on toast", "Breakfast", "08:10"),
  meal(
    "jacket potato with beans and cheese",
    "Jacket potato, beans and cheese",
    "Lunch",
    "12:45"
  ),
  meal("tuna pasta", "Tuna pasta", "Dinner", "18:50"),
  meal("an apple and a banana", "An apple and a banana", "Snacks", "16:20"),
];

/** "What fits", asked of the app on Friday evening for someone who has
 *  logged these foods over the eight days before. */
export function whatFits(target: SiteMacros, day: SiteMacros) {
  const usual: [string, Meal["meal"]][] = [
    ["peanut butter toast", "snacks"],
    ["turkey sandwich", "lunch"],
    ["tuna pasta", "dinner"],
  ];
  const meals: Meal[] = Array.from({ length: 8 }, (_, i) => {
    const date = dayAfter(DAY, -1 - i);
    return usual.map(([typed, slot], n): Meal => {
      const read = meal(typed, typed, "Snacks", "20:00");
      return {
        id: `${date}-${String(n)}`,
        date,
        foodName: read.items[0].name,
        items: [],
        totalCalories: read.kcal,
        totalProtein: read.protein,
        totalCarbs: read.carbs,
        totalFat: read.fat,
        meal: slot,
        confidence: "high",
        createdAt: null,
      };
    });
  }).flat();
  return {
    source: FINISH_SOURCE,
    foods: finishSuggestions(
      meals,
      DAY,
      {
        calories: day.kcal,
        protein: day.protein,
        calorieTarget: target.kcal,
        proteinTarget: target.protein,
      },
      "snacks"
    ).map((s) => ({
      name: s.food.name,
      portions: s.portions,
      kcal: s.calories,
      protein: s.protein,
    })),
  };
}

/** Six weeks of mornings on the scales and the trend the app draws through
 *  them. The weights are made up, steady at the runner's own; the line is the
 *  app's. */
export function weightTrend() {
  // Tenths of a kilogram, written out: a rule would show its pattern.
  const wobble = [
    2, -3, -1, 4, 6, 1, -5, -2, 3, 0, -4, 5, 8, 3, -1, -6, -3, 1, 2, 7, 4, -2,
    0, -5, -7, 1, 3, 6, 2, -1, 4, -3, -4, 0, 5, 3, -2, -6, 1, -1, 4, 2,
  ];
  const entries = wobble.map((tenths, i) => ({
    date: dayAfter(START, i),
    weight: Math.round((RUNNER.weightKg + tenths / 10) * 10) / 10,
  }));
  return calculateEMA(entries).map((day) => ({
    date: day.date,
    kg: day.actual,
    trend: day.trend,
  }));
}
