/**
 * What fits the rest of today (owner, 18 December 2026).
 *
 * Late in a day's eating the question is "what can I still have?", and
 * the person has already answered it many times over: with the foods
 * they log. Once a week of food is logged, Food offers up to three of
 * the person's own foods, each at a portion that fits the calories the
 * day has left and closes as much of the protein as it can.
 *
 * It is arithmetic on the person's own diary, on the phone. No model
 * picks the foods and nothing is sent anywhere; a food the person has
 * never logged is never offered.
 *
 * Not annoying, by rule rather than by tuning:
 *  - no notification, ever, and no card: one line on Food;
 *  - nothing until FINISH_MIN_FOOD_DAYS food days are logged, so the
 *    foods offered are habits and not the first week's one-offs;
 *  - nothing until the day is well under way (FINISH_MAX_GAP_SHARE) and
 *    nothing once it is all but done (FINISH_MIN_GAP_KCAL);
 *  - never a portion that takes the day over its target.
 */
import type { MealKey } from "@/components/food/mealConstants";
import { MEAL_ORDER } from "@/components/food/mealConstants";
import type { Meal } from "@/hooks/useMeals";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { isFoodDay } from "@/lib/foodDay";
import { foodKey, mealAsQuickAdd } from "@/lib/mealAsQuickAdd";
import { describePortion } from "@/lib/mealPortion";
import { mealLoggedAt, mealSlotFor } from "@/lib/mealSlots";
import { isActiveMealDoc } from "@/lib/mealTotals";
import type { DayBudget } from "@/lib/portionLeft";
import type { QuickAddItem } from "@/lib/quickAddOrder";
import { isQuickAddName } from "@/lib/quickAddName";
import {
  CALORIE_UNIT,
  formatCalories,
  formatMacro,
} from "@/utils/formatNutrition";

/** Food days (800 kcal or more, `foodDay.ts`) logged before anything is
 *  offered: a week of logging, the owner's call. */
export const FINISH_MIN_FOOD_DAYS = 7;
/** How far back the food days and the foods are read. Food holds 30
 *  days of meals, and a habit older than a month may not be one now. */
export const FINISH_WINDOW_DAYS = 28;
/** Days a food was logged on before it is offered: twice is a food the
 *  person goes back to, once is a meal out. */
export const FINISH_MIN_REPEAT_DAYS = 2;
/** Below this the day is done; a snack-sized remainder needs no help. */
export const FINISH_MIN_GAP_KCAL = 150;
/** Above this share of the target still to eat, the day has hardly
 *  begun: "the rest of today" would be most of it. */
export const FINISH_MAX_GAP_SHARE = 0.6;
/** The portions a food is tried at. */
export const FINISH_PORTIONS: readonly number[] = [0.5, 1, 1.5, 2];
/** A portion has to cover this share of the calories left to be worth
 *  offering: a black coffee does not finish a day. */
export const FINISH_MIN_COVER = 0.25;
export const FINISH_MAX_SUGGESTIONS = 3;

/* How the fit is weighed. Calories left over and protein left over count
   the same, since the page shows both. A food usually eaten at this time
   of day, and one logged on more days, is preferred between close fits,
   and so is the portion the person normally has. */
const SLOT_BONUS = 0.15;
const REPEAT_BONUS = 0.02;
const REPEAT_BONUS_DAYS = 5;
const OFF_PORTION_PENALTY = 0.05;

const finite = (n: number) => (Number.isFinite(n) ? n : 0);

/** What the day has left to eat. */
export interface FinishGap {
  calories: number;
  /** Grams of protein left; 0 when the target is met or there is none. */
  protein: number;
}

/**
 * What is left of the day, or null when "what fits" has nothing to say:
 * no target, the day hardly begun, or the day all but done or over.
 */
export function finishGap(day: DayBudget | null | undefined): FinishGap | null {
  if (!day) return null;
  const target = finite(day.calorieTarget);
  if (target <= 0) return null;
  const calories = Math.round(target - finite(day.calories));
  if (calories < FINISH_MIN_GAP_KCAL) return null;
  if (calories > target * FINISH_MAX_GAP_SHARE) return null;
  const proteinTarget = finite(day.proteinTarget);
  const protein =
    proteinTarget > 0
      ? Math.max(0, Math.round(proteinTarget - finite(day.protein)))
      : 0;
  return { calories, protein };
}

/** One of the person's foods, at a portion that fits. */
export interface FinishSuggestion {
  /** The food as it was last logged, at one portion. */
  food: QuickAddItem;
  /** How many of that portion fit. */
  portions: number;
  /** The figures at that many portions. */
  calories: number;
  protein: number;
}

interface FoodGroup {
  days: Set<string>;
  latest: Meal;
  slots: Map<MealKey, number>;
}

function isNewer(a: Meal, b: Meal): boolean {
  if (a.date !== b.date) return a.date > b.date;
  return (
    (mealLoggedAt(a.createdAt)?.getTime() ?? 0) >
    (mealLoggedAt(b.createdAt)?.getTime() ?? 0)
  );
}

/** The slot a food is most often logged in; the earlier slot on a tie. */
function usualSlot(slots: Map<MealKey, number>): MealKey | null {
  let best: MealKey | null = null;
  for (const slot of MEAL_ORDER) {
    const count = slots.get(slot) ?? 0;
    if (count > 0 && (best === null || count > (slots.get(best) ?? 0)))
      best = slot;
  }
  return best;
}

/**
 * Up to three of the person's own foods that fit what `date` has left,
 * best fit first; none when the day has no gap worth filling or the
 * diary does not yet hold a week of food.
 *
 * `meals` is the diary Food holds (the last 30 days). A food already
 * logged on `date` is left out: the person knows they could have more
 * of it. `slot` is the meal the page would log to now.
 */
export function finishSuggestions(
  meals: readonly Meal[],
  date: string,
  day: DayBudget | null | undefined,
  slot: MealKey
): FinishSuggestion[] {
  const gap = finishGap(day);
  if (!gap) return [];
  // Exclusive of `date`, so the window holds exactly FINISH_WINDOW_DAYS dates.
  const from = localDateString(
    addLocalDays(parseLocalDate(date), -FINISH_WINDOW_DAYS)
  );
  const dayCalories = new Map<string, number>();
  const loggedToday = new Set<string>();
  const groups = new Map<string, FoodGroup>();
  for (const meal of meals) {
    if (!isActiveMealDoc(meal)) continue;
    const named = meal.foodName.trim() !== "" && !isQuickAddName(meal.foodName);
    if (meal.date === date) {
      if (named) loggedToday.add(foodKey(meal.foodName));
      continue;
    }
    if (meal.date > date || meal.date < from) continue;
    dayCalories.set(
      meal.date,
      (dayCalories.get(meal.date) ?? 0) + finite(meal.totalCalories)
    );
    if (!named) continue;
    const key = foodKey(meal.foodName);
    const mealSlot = mealSlotFor(meal);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, {
        days: new Set([meal.date]),
        latest: meal,
        slots: new Map([[mealSlot, 1]]),
      });
    } else {
      group.days.add(meal.date);
      group.slots.set(mealSlot, (group.slots.get(mealSlot) ?? 0) + 1);
      if (isNewer(meal, group.latest)) group.latest = meal;
    }
  }
  let foodDays = 0;
  for (const calories of dayCalories.values())
    if (isFoodDay(calories)) foodDays++;
  if (foodDays < FINISH_MIN_FOOD_DAYS) return [];

  const ranked: {
    suggestion: FinishSuggestion;
    score: number;
    days: number;
    latest: string;
  }[] = [];
  for (const [key, group] of groups) {
    if (group.days.size < FINISH_MIN_REPEAT_DAYS || loggedToday.has(key))
      continue;
    const food = mealAsQuickAdd(group.latest);
    const perPortion = finite(food.cal);
    if (perPortion <= 0) continue;
    let best: { portions: number; score: number } | null = null;
    for (const portions of FINISH_PORTIONS) {
      const calories = perPortion * portions;
      if (calories > gap.calories) continue;
      if (calories < gap.calories * FINISH_MIN_COVER) continue;
      const caloriesOver = (gap.calories - calories) / gap.calories;
      const proteinOver =
        gap.protein > 0
          ? Math.max(0, gap.protein - finite(food.pro) * portions) / gap.protein
          : 0;
      const score =
        caloriesOver +
        proteinOver +
        OFF_PORTION_PENALTY * Math.abs(portions - 1);
      if (!best || score < best.score) best = { portions, score };
    }
    if (!best) continue;
    ranked.push({
      suggestion: {
        food,
        portions: best.portions,
        calories: Math.round(perPortion * best.portions),
        protein: Math.round(finite(food.pro) * best.portions),
      },
      score:
        best.score -
        (usualSlot(group.slots) === slot ? SLOT_BONUS : 0) -
        REPEAT_BONUS * Math.min(group.days.size, REPEAT_BONUS_DAYS),
      days: group.days.size,
      latest: group.latest.date,
    });
  }
  ranked.sort(
    (a, b) =>
      a.score - b.score ||
      b.days - a.days ||
      b.latest.localeCompare(a.latest) ||
      a.suggestion.food.key.localeCompare(b.suggestion.food.key)
  );
  return ranked.slice(0, FINISH_MAX_SUGGESTIONS).map((r) => r.suggestion);
}

/** The line on Food that opens the list. */
export const FINISH_LINK = "What fits the rest of today";
/** The list's title. */
export const FINISH_TITLE = "What fits";
/** Under the list: where the foods came from. */
export const FINISH_SOURCE = "From foods you’ve logged before.";

/** The row's second line: how many foods the list holds, and whose. The
 *  wheel above the row already says what is left, so the row does not. */
export function finishCountText(count: number): string {
  return count === 1
    ? "1 food you’ve logged before"
    : `${count} foods you’ve logged before`;
}

/** What is left, in the food surface's words: "620 kcal and 45g protein
 *  left", or "620 kcal left" once the protein is in. */
export function finishGapText(gap: FinishGap): string {
  const calories = `${formatCalories(gap.calories)} ${CALORIE_UNIT}`;
  return gap.protein > 0
    ? `${calories} and ${formatMacro(gap.protein)}g protein left`
    : `${calories} left`;
}

/** The portion as the diary's row says it once logged ("1.5 bowls",
 *  `describePortion`), not the "1.5 × 1 bowl" it is stored as. A whole meal of several foods
 *  at one portion has none to show. */
export function finishPortionText(suggestion: FinishSuggestion): string | null {
  const { food, portions } = suggestion;
  if (portions === 1 && food.bundle) return null;
  return describePortion(`${portions} × ${food.portionSize}`);
}

/** A row's figures: "420 kcal · 32g protein · 1.5 bowls". */
export function finishRowText(suggestion: FinishSuggestion): string {
  const portion = finishPortionText(suggestion);
  return [
    `${formatCalories(suggestion.calories)} ${CALORIE_UNIT}`,
    `${formatMacro(suggestion.protein)}g protein`,
    ...(portion ? [portion] : []),
  ].join(" · ");
}
