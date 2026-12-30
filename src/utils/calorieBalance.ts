import { THEME } from "@/lib/theme";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

export interface DayBalance {
  date: string;
  day: string;
  consumed: number;
  burned: number;
  balance: number;
}

/**
 * Daily energy balance. `expenditure` is the user's MAINTENANCE TDEE
 * (BMR × activity multiplier) — expenditure-inclusive per the Nutr1 model, so
 * logged exercise is NOT added on top (the multiplier already accounts for it;
 * adding it again double-counts and, with a bare-BMR baseline, understated
 * expenditure by ~20-40% — showing a "surplus" to someone eating at
 * maintenance, NUTR-H1).
 *
 * Eaten less burned, the way a balance is read: under maintenance is below
 * the line. It ran the other way round, so 448 kcal under read as "+448 kcal"
 * on a bar going up.
 */
export function calcDayBalance(
  date: string,
  day: string,
  consumed: number,
  expenditure: number
): DayBalance {
  return {
    date,
    day,
    consumed,
    burned: expenditure,
    balance: consumed - expenditure,
  };
}

/** A balance in words, since a sign alone does not say which way it runs:
 *  "448 kcal under maintenance", or "448 kcal a day …" for an average. */
export function balanceWords(balance: number, { aDay = false } = {}): string {
  const kcal = Math.round(balance);
  if (kcal === 0) return "At maintenance";
  return `${formatCalories(Math.abs(kcal))} ${CALORIE_UNIT}${
    aDay ? " a day" : ""
  } ${kcal < 0 ? "under" : "over"} maintenance`;
}

/**
 * A day's bar: the food orange when the day went the goal's way, the
 * muted grey when it did not. Above or below the line says deficit or
 * surplus. Neither is an error or a success, so neither is red or green
 * (DS10 call 4), and the bars sit apart from the fat bar on Progress ›
 * Food.
 */
export function getBalanceColor(
  balance: number,
  goal: string | undefined,
  nutritionColor: string = THEME.semantic.nutrition
): string {
  const isDeficit = balance <= 0;
  const towardGoal = goal === "lean bulk" ? !isDeficit : isDeficit;
  return towardGoal ? nutritionColor : THEME.chrome.grey;
}
