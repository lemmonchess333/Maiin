import type { Meal } from "@/hooks/useMeals";
import type { QuickAddItem } from "@/lib/quickAddOrder";

/** The key a food is grouped and found by: its name, lowercased, trimmed. */
export function foodKey(name: string): string {
  return name.toLowerCase().trim();
}

/**
 * A logged meal as something to log again: its name, its portion and
 * figures as they were last logged, and its foods when it had several.
 * "Your usual" and "What fits" both offer a meal this way, so a meal
 * logged from either is the same entry.
 */
export function mealAsQuickAdd(meal: Meal): QuickAddItem {
  return {
    key: foodKey(meal.foodName),
    name: meal.foodName,
    cal: meal.totalCalories,
    pro: meal.totalProtein,
    carb: meal.totalCarbs,
    fat: meal.totalFat,
    ...(meal.totalFiber != null ? { fiber: meal.totalFiber } : {}),
    ...(meal.totalSugar != null ? { sugar: meal.totalSugar } : {}),
    ...(meal.totalSodium != null ? { sodium: meal.totalSodium } : {}),
    ...(meal.totalMicros && Object.keys(meal.totalMicros).length > 0
      ? { micros: meal.totalMicros }
      : {}),
    portionSize:
      meal.items.length === 1
        ? meal.items[0].portionSize || "1 serving"
        : "1 meal",
    bundle:
      meal.items.length > 1
        ? { foodName: meal.foodName, items: meal.items }
        : undefined,
  };
}
