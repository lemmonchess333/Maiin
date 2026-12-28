/**
 * What is left of the day after a portion, for the portion sheets: in one
 * line for a reader ("1,240 kcal and 62g protein left after this"), and in
 * the parts `AfterLogging` sets beside the small wheel.
 *
 * It counts the way the Food hero does (Food10, call 1): what is left in
 * the left view, what is logged in the logged view, so the line under a
 * portion and the ring above the diary never read one number two ways.
 * MacroFactor, MyFitnessPal, Noom and Garmin all show a portion against
 * the day's targets.
 */
import type { CalorieRingMode } from "@/components/food/CalorieRing";
import {
  CALORIE_UNIT,
  formatCalories,
  formatMacro,
} from "@/utils/formatNutrition";

/** The day as it stands without the portion in question. */
export interface DayBudget {
  /** Calories logged on the day, not counting this portion. */
  calories: number;
  /** Protein logged on the day, in grams, not counting this portion. */
  protein: number;
  calorieTarget: number;
  proteinTarget: number;
}

export interface PortionFigures {
  calories: number;
  protein: number;
}

const finite = (n: number) => (Number.isFinite(n) ? n : 0);

/** The day's calories as the wheel would say them, at one amount logged. */
function calorieSaid(logged: number, target: number, mode: CalorieRingMode) {
  if (mode === "eaten")
    return { figure: formatCalories(logged), word: "logged" };
  const left = Math.round(target - logged);
  return {
    figure: formatCalories(Math.abs(left)),
    word: left < 0 ? "over" : "left",
  };
}

export interface PortionAfter {
  /** What the wheel would say with the portion in: "1,010". */
  figure: string;
  /** "1,190 → 1,010 kcal left"; the word is said on both sides only where
   *  the portion changes it ("90 left → 120 kcal over"). */
  calories: string;
  /** "62g protein left"; null once there is none to say. */
  protein: string | null;
}

/** The same reading in parts, or null with no calorie target. `from` leaves
 *  out where the day stood before: an entry being edited is in the day the
 *  person sees, so the day without it is a figure they never had. */
export function portionAfter(
  day: DayBudget,
  portion: PortionFigures,
  mode: CalorieRingMode,
  from = true
): PortionAfter | null {
  const target = finite(day.calorieTarget);
  if (target <= 0) return null;
  const logged = finite(day.calories);
  const before = calorieSaid(logged, target, mode);
  const after = calorieSaid(logged + finite(portion.calories), target, mode);
  const start =
    before.word === after.word
      ? before.figure
      : `${before.figure} ${before.word}`;
  const end = `${after.figure} ${CALORIE_UNIT} ${after.word}`;
  const protein = finite(day.protein) + finite(portion.protein);
  const proteinTarget = finite(day.proteinTarget);
  const proteinLeft = Math.round(proteinTarget - protein);
  return {
    figure: after.figure,
    calories: from ? `${start} → ${end}` : end,
    protein:
      mode === "eaten"
        ? `${formatMacro(protein)}g protein logged`
        : proteinTarget > 0 && proteinLeft > 0
          ? `${formatMacro(proteinLeft)}g protein left`
          : null,
  };
}

/**
 * The line, or null when there is no calorie target to count against
 * (a day the targets have not loaded for, or an account without one).
 * Protein is named only while some is still to eat, or in the logged
 * view; grams stay unspaced, the food surface's house style.
 */
export function portionLeftText(
  day: DayBudget,
  portion: PortionFigures,
  mode: CalorieRingMode
): string | null {
  const calorieTarget = finite(day.calorieTarget);
  if (calorieTarget <= 0) return null;
  const calories = finite(day.calories) + finite(portion.calories);
  const protein = finite(day.protein) + finite(portion.protein);
  const proteinTarget = finite(day.proteinTarget);

  if (mode === "eaten") {
    return `${formatCalories(calories)} ${CALORIE_UNIT} and ${formatMacro(protein)}g protein logged with this`;
  }

  const caloriesLeft = Math.round(calorieTarget - calories);
  const caloriePart =
    caloriesLeft >= 0
      ? `${formatCalories(caloriesLeft)} ${CALORIE_UNIT}`
      : `${formatCalories(-caloriesLeft)} ${CALORIE_UNIT} over`;
  const proteinLeft = Math.round(proteinTarget - protein);
  const proteinPart =
    proteinTarget > 0 && proteinLeft > 0
      ? `${formatMacro(proteinLeft)}g protein left`
      : null;

  if (caloriesLeft >= 0) {
    return proteinPart
      ? `${caloriePart} and ${proteinPart} after this`
      : `${caloriePart} left after this`;
  }
  return proteinPart
    ? `${caloriePart} and ${proteinPart} after this`
    : `${caloriePart} after this`;
}
