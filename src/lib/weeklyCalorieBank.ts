import type { FoodWeekDay } from "@/lib/foodWeek";
import { isFoodDay } from "@/lib/foodDay";

export type WeeklyCalorieBankStatus = "on-track" | "under" | "over";

export interface WeeklyCalorieBank {
  /** Number of completed full food days in the calendar week with a valid target. */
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
  /** Today + future days still left in this calendar week. */
  remainingDaysInWeek: number;
  /** Calm daily intake across remaining days to land on weekly pace (null if week finished or off-track <= tolerance). */
  suggestedRemainingDailyKcal: number | null;
}

/** Daily tolerance band (+/-50 kcal/day) so tiny natural noise reads as on track. */
const ON_TRACK_DAILY_TOLERANCE_KCAL = 50;
/** Safe daily floor for rollover pacing suggestions (never recommend starvation). */
const MIN_SUGGESTED_DAILY_KCAL = 1200;

/**
 * Rolling calendar-week calorie bank across completed full food days
 * (MacroFactor / Copilot pacing pattern). Excludes today (still in progress,
 * so a morning log never reads as a deficit), unlogged gap days, partial/coffee
 * days below the canonical `isFoodDay` floor, explicitly marked partial days,
 * future days, and pre-join days. Returns null until at least two completed
 * full food days exist in the week.
 */
export function computeWeeklyCalorieBank(
  days: readonly FoodWeekDay[],
  incompleteDates?: ReadonlySet<string> | readonly string[]
): WeeklyCalorieBank | null {
  const incompleteSet =
    incompleteDates instanceof Set
      ? incompleteDates
      : incompleteDates
        ? new Set(incompleteDates)
        : null;

  let loggedDays = 0;
  let eatenSum = 0;
  let targetSum = 0;
  let remainingDaysInWeek = 0;
  let referenceDailyTarget = 0;

  for (const day of days) {
    if (day.isFuture || day.isToday) {
      remainingDaysInWeek += 1;
      if (
        day.target !== null &&
        Number.isFinite(day.target) &&
        day.target > 0
      ) {
        referenceDailyTarget = day.target;
      }
      continue;
    }
    if (day.beforeJoined) continue;
    if (incompleteSet?.has(day.key)) continue;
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

  const baseDailyTarget =
    referenceDailyTarget > 0 ? referenceDailyTarget : targetSum / loggedDays;
  const maxDailyRollover = 300;
  const rawAdjustment =
    remainingDaysInWeek > 0 && status !== "on-track"
      ? -delta / remainingDaysInWeek
      : null;
  const clampedAdjustment =
    rawAdjustment !== null
      ? Math.max(-maxDailyRollover, Math.min(maxDailyRollover, rawAdjustment))
      : null;
  const rawSuggested =
    clampedAdjustment !== null
      ? Math.round(baseDailyTarget + clampedAdjustment)
      : null;
  const suggestedRemainingDailyKcal =
    rawSuggested !== null
      ? Math.max(MIN_SUGGESTED_DAILY_KCAL, rawSuggested)
      : null;

  return {
    loggedDays,
    eatenTotal,
    targetTotal,
    delta,
    dailyAvgDelta,
    status,
    fillRatio: Math.min(1, Math.max(0, eatenTotal / targetTotal)),
    remainingDaysInWeek,
    suggestedRemainingDailyKcal,
  };
}
