import type { ParsedFood } from "@/lib/nlFoodParser";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

/* What the page says about a typed meal the phone read by itself: the
   question before a guess is saved, and the line after a save. */

const kcal = (calories: number) =>
  `${formatCalories(calories)} ${CALORIE_UNIT}`;

function quotedList(words: string[]): string {
  const quoted = words.map((word) => `“${word}”`);
  return quoted.length < 2
    ? quoted.join("")
    : `${quoted.slice(0, -1).join(", ")} and ${quoted[quoted.length - 1]}`;
}

/** The question for a meal with a guess in it, or null when every row was
 *  read whole. It names what each guess was read as, and its calories: a
 *  count of a food with no weight of its own, or a food named beside words
 *  nothing here knows, used to be saved as if it were sure. */
export function typedMealQuestion(
  items: readonly ParsedFood[]
): { title: string; description: string } | null {
  const guesses = items.filter((item) => item.check);
  if (guesses.length === 0) return null;
  return {
    title: "Is this right?",
    description: guesses
      .map(({ name, calories, check }) => {
        const read = `“${name}” was read as ${check!.readAs}, ${kcal(calories)}.`;
        const { unread } = check!;
        return unread.length === 0
          ? read
          : `${read} ${quotedList(unread)} ${unread.length === 1 ? "wasn’t" : "weren’t"} recognised.`;
      })
      .join(" "),
  };
}

/** What was logged, for the toast: the food by name, or how many, and the
 *  calories either way, so a wrong reading is seen while Undo is there.
 *  `typed` is how many foods were written, before repeats were added up. */
export function typedMealLogged(
  items: readonly ParsedFood[],
  typed: number
): string {
  const total = kcal(items.reduce((sum, item) => sum + item.calories, 0));
  if (items.length === 1 && typed <= 1)
    return `Logged ${items[0].name}, ${total}`;
  const combined = typed - items.length;
  return `${items.length} ${items.length === 1 ? "item" : "items"} logged${
    combined > 0 ? ` (${combined} combined)` : ""
  }, ${total}`;
}
