import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "./dateHelpers";
import { weekDays } from "./trainingWeek";

/** How far back Food's diary reads its suggestions from. */
const RECENT_MEAL_DAYS = 30;

/**
 * The one window of meals the app opens on: the last month, to the end of
 * this week. Food's diary, Home's week, today's reminders and the days the
 * energy target learns from all lie inside it, so they share its listener
 * (`mealsStreamFor`, useMeals.ts).
 */
export function recentMealsWindow(today: string): { from: string; to: string } {
  const day = parseLocalDate(today);
  return {
    from: localDateString(addLocalDays(day, -RECENT_MEAL_DAYS)),
    to: weekDays(localWeekKey(day))[6],
  };
}
