import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

/**
 * Why a day's calorie target is not the person's usual one. Only a race and
 * a long run on a cut move a single day's calories (`useEffectiveTargets`).
 */
export interface CalorieMove {
  /** This day's target less the usual one, never 0. */
  kcal: number;
  /** The target the day would have had. */
  usual: number;
  reason: "taper" | "deficit_paused" | "carb_load" | "long_run";
}

const WHY: Record<CalorieMove["reason"], string> = {
  taper: ", because you run less in the taper.",
  deficit_paused: ". The deficit is paused until after the race.",
  carb_load: ", to load carbs for the race.",
  long_run: ", to fuel the long run.",
};

/** The one line under the calories in Food's Details. */
export function calorieMoveWords({ kcal, usual, reason }: CalorieMove): string {
  const gap = `${formatCalories(Math.abs(kcal))} ${CALORIE_UNIT}`;
  const side = kcal < 0 ? "under" : "over";
  return `${gap} ${side} the usual ${formatCalories(usual)} ${CALORIE_UNIT}${WHY[reason]}`;
}
