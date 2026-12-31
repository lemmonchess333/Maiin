import { formatDayMonth, formatDayMonthYear } from "@/utils/formatters";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  startOfLocalWeek,
} from "@/lib/dateHelpers";
import { attestedWeeklyRateKg } from "@/lib/goalWeightPlan";
import { computeDataConfidence } from "@/lib/dataConfidence";

/** Movement of the trend under this prints as nothing beside a weight. */
export const STEADY_KG = 0.05;

const DAY_MS = 86_400_000;

/** Whole days between two "YYYY-MM-DD" days. */
export const daysBetween = (from: string, to: string) =>
  Math.round(
    (parseLocalDate(to).getTime() - parseLocalDate(from).getTime()) / DAY_MS
  );

/**
 * Which way the trend went, where words are all that is said of it. A steady
 * weight wanders: 0.2 kg over the week between a daily weigher's first and
 * last points, more between points weeks apart, which share fewer weigh-ins,
 * and no more than 0.6 kg however far apart. Less than that is steady. These
 * are Tropos heuristics: with half a kilo of swing from day to day, a steady
 * weight reads as steady four times in five however often it is weighed.
 */
export function trendDirection(
  changeKg: number,
  days: number
): "up" | "down" | "flat" {
  const wander = Math.min(0.6, Math.max(0.2, (0.15 * days) / 7));
  // Both to the tenth the trend is held to.
  if (Math.round(Math.abs(changeKg) * 10) < Math.round(wander * 10))
    return "flat";
  return changeKg > 0 ? "up" : "down";
}

/**
 * Exponential moving average smoothing for the body-weight trend
 * chart. Used by TrendWeight (Progress page).
 *
 * Returns one row per input entry, sorted ascending by date, with:
 *   - `actual`: the raw weight as logged.
 *   - `trend`:  the smoothed value (one-decimal rounded).
 *
 * The smoothing factor (default 0.1) is intentionally low — body-
 * weight is a noisy signal (water, glycogen, food in transit) and
 * a lower α produces a trend line that reads the underlying signal
 * rather than tracking day-to-day noise. Used by both Renpho and
 * Happy Scale at similar α values, per their published methodology.
 *
 * It is a day's step, so a weigh-in after a gap moves the trend by as many
 * steps as days went by. Taken once per weigh-in, the trend of someone who
 * weighs weekly showed 0.3 kg of the 1.8 they lost in three weeks, and had
 * them kilos from a goal they had passed.
 *
 * Empty input returns []; single entry returns that entry as both
 * actual and trend (no smoothing possible).
 */
export function calculateEMA(
  weights: { date: string; weight: number }[],
  factor = 0.1
): { date: string; actual: number; trend: number }[] {
  if (weights.length === 0) return [];

  const sorted = [...weights].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );

  let trend = sorted[0].weight;
  return sorted.map((w, i) => {
    const days = i === 0 ? 1 : daysBetween(sorted[i - 1].date, w.date);
    const step = 1 - (1 - factor) ** Math.max(1, days);
    trend = trend + step * (w.weight - trend);
    return {
      date: w.date,
      actual: w.weight,
      trend: Math.round(trend * 10) / 10,
    };
  });
}

/** The weigh-ins Home's weight tile draws a line across. */
const TILE_WEIGH_INS = 7;

export interface TileTrend {
  /** The trend at each of the last weigh-ins, in kg, oldest first. */
  line: number[];
  /** The last less the first, in kg. */
  changeKg: number;
  direction: "up" | "down" | "flat";
  from: string;
  to: string;
}

/**
 * What Home's weight tile says beside the last weigh-in: the line, the change
 * across it and which way that is, all three from the trend Progress draws.
 *
 * They were read off the weigh-ins themselves, and one morning's water
 * outweighs a week's change. Someone losing 0.4 kg a week was told they were
 * up on a quarter of days, in words where the figure is hidden because it
 * upsets them, and someone who weighs in weekly always read "Steady", since
 * the average it was held against was that same weigh-in. The change is what
 * the figure prints; the direction is for the words, and lets a weight that
 * only wanders read as steady (`trendDirection`).
 *
 * Null for fewer than two weigh-ins, which have no direction.
 */
export function tileTrend(
  weighIns: readonly { date: string; weight: number }[]
): TileTrend | null {
  // Smoothed over all of them, then cut: a trend started at the first one
  // drawn would sit on it.
  const points = calculateEMA([...weighIns]).slice(-TILE_WEIGH_INS);
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const changeKg = last.trend - first.trend;
  return {
    line: points.map((p) => p.trend),
    changeKg,
    direction: trendDirection(changeKg, daysBetween(first.date, last.date)),
    from: first.date,
    to: last.date,
  };
}

/**
 * The goal weight the USER set (Settings → Nutrition), or none.
 *
 * The weight chart and the Weekly Review derived one instead:
 * the programme's start weight less 5 kg for a cut, plus 3 kg for a lean
 * bulk, the start weight itself otherwise. The user's own target has been
 * stored since the goal-weight plan shipped (`goalWeightKg`, written with
 * its signed `weeklyRateKg` and the phase by `buildGoalWeightPersistPayload`)
 * and owns the nutrition direction, but neither surface read it: someone
 * cutting from 90 kg to 78 kg was told they were "7 kg to goal" at 82 kg,
 * against a goal of 85 they never set.
 *
 * A goal counts when the user is travelling toward it: a rate the phase
 * agrees with (`attestedWeeklyRateKg`). Onboarding stores the signup
 * weight as the target with a rate of 0, which is maintenance, not a
 * goal, and a maintainer is shown none.
 */
export function userGoalWeightKg(
  profile:
    | {
        goalWeightKg?: number | null;
        weeklyRateKg?: number | null;
        program?: { goal?: string } | null;
      }
    | null
    | undefined
): number | undefined {
  const goal = profile?.goalWeightKg;
  if (typeof goal !== "number" || !Number.isFinite(goal) || goal <= 0)
    return undefined;
  if (attestedWeeklyRateKg(profile) === null) return undefined;
  return goal;
}

/**
 * Whether the trend is at the goal the user set, or past it, the way they
 * were going. The gap to the goal has no sign of its own: someone who set
 * 54 kg and is at 51 was told they had 3 kg to go, and more each week.
 */
export function goalWeightMet(
  profile: Parameters<typeof userGoalWeightKg>[0],
  trendKg: number
): boolean {
  const goal = userGoalWeightKg(profile);
  const rate = attestedWeeklyRateKg(profile);
  if (goal === undefined || rate === null || !Number.isFinite(trendKg))
    return false;
  // Under half a tenth left prints as nothing left.
  return (rate < 0 ? trendKg - goal : goal - trendKg) < STEADY_KG;
}

/** The rate the person set, in signed kg a week, until the trend has met the
 *  goal it was for. */
export function rateToGoal(
  profile: Parameters<typeof userGoalWeightKg>[0],
  points: readonly { trend: number }[]
): number | null {
  const last = points[points.length - 1];
  return last && goalWeightMet(profile, last.trend)
    ? null
    : attestedWeeklyRateKg(profile);
}

export interface GoalProjection {
  /** e.g. "24 Jul" or "24 Jul 2027" when it crosses a year boundary. */
  date: string;
  weeks: number;
}

/**
 * Projected goal-reach date. Linear extrapolation from the trend slope —
 * not a prediction engine, just a motivational "at this rate, about X
 * weeks away." Extracted verbatim from TrendWeight (Rev1) so the Weekly
 * Review reuses the SAME projection incl. its honest self-suppression:
 * returns null unless (1) a goal exists, (2) the caller's confidence
 * gate passed (T3 / computeDataConfidence), (3) the trend is actually
 * moving toward the goal, and (4) the ETA is under ~2 years (otherwise
 * it's demotivating noise). `now` is injected for testability.
 */
export function projectGoalDate(args: {
  trendSeries: { date: string; trend: number }[];
  goalWeight: number | undefined;
  hasProjection: boolean;
  now?: Date;
}): GoalProjection | null {
  const { trendSeries, goalWeight, hasProjection } = args;
  const now = args.now ?? new Date();
  if (!goalWeight || !Number.isFinite(goalWeight)) return null;
  if (!hasProjection) return null;
  if (trendSeries.length < 2) return null;

  const last = trendSeries[trendSeries.length - 1];
  const today = parseLocalDate(localDateString(now));
  const measuredOn = parseLocalDate(last.date);
  if (measuredOn > today) return null;
  // The CURRENT rate, the one the Body page states beside this date: a
  // year that held a bulk and then a cut is not moving at its average.
  const rate = recentWeeklyRate(trendSeries);
  if (!rate) return null;
  const slope = rate.kgPerWeek / 7; // kg/day
  const remaining = goalWeight - last.trend; // +ve if goal is higher
  if (slope === 0) return null;
  // Directions mismatch → not on track for goal, suppress.
  if (remaining > 0 !== slope > 0) return null;
  const daysToGoal = remaining / slope;
  if (!Number.isFinite(daysToGoal) || daysToGoal <= 0) return null;
  if (daysToGoal > 730) return null;

  // Remaining weight was measured on this date, not on the day the chart
  // happens to be opened. Reopening without a weigh-in must not move the ETA.
  const eta = addLocalDays(measuredOn, Math.round(daysToGoal));
  if (eta < today) return null;
  const remainingDays = Math.round((eta.getTime() - today.getTime()) / DAY_MS);
  const dateLabel =
    eta.getFullYear() !== now.getFullYear()
      ? formatDayMonthYear(eta)
      : formatDayMonth(eta);
  return { date: dateLabel, weeks: Math.round(remainingDays / 7) };
}

/** The span a "current" rate is read over: four weeks, long enough that a
 *  week of water weight does not swing it, short enough to be now. */
export const RATE_WINDOW_DAYS = 28;

/** Under this many kg a week the trend reads as holding. */
export const STEADY_RATE_KG = 0.05;

/**
 * How fast the trend weight is moving, in kg a week: from the trend at the
 * newest point to the trend at the latest point `days` or more before it,
 * or the first point when the history is shorter. The goal projection and
 * the Body page's rate both read this, so "at this rate" names the rate
 * the page states. Null without two points on different days.
 */
export function recentWeeklyRate(
  points: readonly { date: string; trend: number }[],
  days: number = RATE_WINDOW_DAYS
): { kgPerWeek: number; fromDate: string; toDate: string } | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const cutoff = localDateString(
    addLocalDays(parseLocalDate(last.date), -days)
  );
  let from = points[0];
  for (const p of points) {
    if (p.date > cutoff) break;
    from = p;
  }
  const spanDays = daysBetween(from.date, last.date);
  if (spanDays <= 0) return null;
  return {
    kgPerWeek: ((last.trend - from.trend) / spanDays) * 7,
    fromDate: from.date,
    toDate: last.date,
  };
}

/**
 * The rate, when the history can carry one: the weight chart's own gate
 * for a projection (T3, a month of history and five weigh-ins), since
 * below it a rate is two noisy mornings. The Body page's card and the
 * overview's Body tile both read this, so neither states a rate the other
 * would not.
 */
export function currentWeightRate(
  points: readonly { date: string; trend: number }[]
): { kgPerWeek: number; fromDate: string; toDate: string } | null {
  if (points.length < 2) return null;
  const windowDays = daysBetween(
    points[0].date,
    points[points.length - 1].date
  );
  const { hasProjection } = computeDataConfidence({
    pointsInWindow: points.length,
    pointsInPriorWindow: 0,
    windowDays,
  });
  return hasProjection ? recentWeeklyRate(points) : null;
}

export interface WeekAverage {
  /** The week's Monday, "YYYY-MM-DD". */
  weekKey: string;
  /** The mean of the week's weigh-ins, in kg. */
  averageKg: number;
  weighIns: number;
  /** Against the week before's average, when that week had weigh-ins. */
  changeKg: number | null;
  /** The week holding today, still going. */
  current: boolean;
}

/**
 * The weigh-ins averaged by Monday week, newest first: the number a
 * weekly weigher and a daily one can both compare, since a single morning
 * swings by more than a week's real change. Weeks without a weigh-in are
 * left out rather than shown as zero, and a week's change is against the
 * week before only when that week was weighed.
 */
export function weeklyWeightAverages(
  weighIns: readonly { date: string; actual: number }[],
  { today, limit = 6 }: { today: Date; limit?: number }
): WeekAverage[] {
  const byWeek = new Map<string, number[]>();
  for (const w of weighIns) {
    if (!(w.actual > 0) || !Number.isFinite(w.actual)) continue;
    const key = localWeekKey(parseLocalDate(w.date));
    const list = byWeek.get(key) ?? [];
    list.push(w.actual);
    byWeek.set(key, list);
  }
  const currentKey = localWeekKey(today);
  const keys = [...byWeek.keys()].sort().reverse().slice(0, limit);
  return keys.map((key) => {
    const list = byWeek.get(key)!;
    const averageKg = list.reduce((a, b) => a + b, 0) / list.length;
    const previousKey = localWeekKey(
      addLocalDays(startOfLocalWeek(parseLocalDate(key)), -7)
    );
    const previous = byWeek.get(previousKey);
    return {
      weekKey: key,
      averageKg,
      weighIns: list.length,
      changeKg: previous
        ? averageKg - previous.reduce((a, b) => a + b, 0) / previous.length
        : null,
      current: key === currentKey,
    };
  });
}
