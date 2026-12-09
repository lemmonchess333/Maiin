import type { FoodWeekDay } from "@/lib/foodWeek";
import { isFoodDay } from "@/lib/foodDay";

export type WeeklyCalorieBankStatus = "on-track" | "under" | "over";

export interface WeeklyCalorieBank {
  /** Number of full food days in the calendar week with a valid target. */
  loggedDays: number;
  /** Sum of calories eaten across the logged days (rounded). */
  eatenTotal: number;
  /** Sum of each logged day's calorie target (rounded). */
  targetTotal: number;
  /** Net calories vs. target across logged days (`< 0` under, `> 0` over). */
  delta: number;
  /** Average daily variance across logged days (`Math.round(delta / loggedDays)`). */
  dailyAvgDelta: number;
  /** Calm pacing bucket: within +/-50 kcal/day across logged days reads as on-track. */
  status: WeeklyCalorieBankStatus;
  /** Share of the logged-week target eaten, clamped to [0, 1]. */
  fillRatio: number;
}

/** Daily tolerance band (+/-50 kcal/day) so tiny natural noise reads as on track. */
const ON_TRACK_DAILY_TOLERANCE_KCAL = 50;

/**
 * Rolling calendar-week calorie bank across full food days (MacroFactor /
 * Copilot pacing pattern). Refuses to judge unlogged gap days, partial/coffee
 * days below the canonical `isFoodDay` floor, future days, or days before the
 * account began as a deficit, and returns null until at least two full food
 * days exist in the week (a single day is already shown by the main ring).
 */
export function computeWeeklyCalorieBank(
  days: readonly FoodWeekDay[]
): WeeklyCalorieBank | null {
  let loggedDays = 0;
  let eatenSum = 0;
  let targetSum = 0;

  for (const day of days) {
    if (day.isFuture || day.beforeJoined) continue;
    if (
      day.target === null ||
      !Number.isFinite(day.target) ||
      day.target <= 0
    ) {
      continue;
    }
    if (!isFoodDay(day.eaten)) continue;
    loggedDays += 1;
    eatenSum += day.eaten;
    targetSum += day.target;
  }

  if (loggedDays < 2 || targetSum <= 0) return null;

  const eatenTotal = Math.round(eatenSum);
  const targetTotal = Math.round(targetSum);
  const delta = eatenTotal - targetTotal;
  const dailyAvgDelta = Math.round(delta / loggedDays);
  const tolerance = loggedDays * ON_TRACK_DAILY_TOLERANCE_KCAL;
  const status: WeeklyCalorieBankStatus =
    Math.abs(delta) <= tolerance ? "on-track" : delta > 0 ? "over" : "under";

  return {
    loggedDays,
    eatenTotal,
    targetTotal,
    delta,
    dailyAvgDelta,
    status,
    fillRatio: Math.min(1, Math.max(0, eatenTotal / targetTotal)),
  };
}
