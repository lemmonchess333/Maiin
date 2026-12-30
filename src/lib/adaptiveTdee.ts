/**
 * Adaptive TDEE estimator — learns a user's true maintenance expenditure from
 * the two signals they already log: calorie intake and a body-weight trend.
 *
 * The MacroFactor mechanic, stated as energy balance: over a window,
 *   intake − TDEE = energy stored = Δweight × ~7700 kcal/kg
 * so, rearranged for the unknown,
 *   learnedTDEE = avgIntake − (Δweight_per_day × 7700)
 *
 * Robustness decisions (all locked in the #976 grill — read before changing):
 *
 * - SLOPE, not endpoints. Δweight is the SLOPE of the weigh-ins in kg/DAY
 *   against real date offsets — NOT `end − start`, which is endpoint-sensitive
 *   and was the naive trap. The fit IS the de-noiser: over the window,
 *   symmetric water/glycogen noise averages out of it. (We deliberately do NOT
 *   also EWMA-smooth first — empirically the EWMA warmup lag attenuates the
 *   fitted slope ~35% and biases the estimate toward intake. `calculateEMA`
 *   stays the DISPLAY trend for the chart; the SLOPE uses the raw weigh-ins.)
 * - ROBUST to one bad weigh-in (Nutr5). The slope is the median of the
 *   pairwise slopes (Theil-Sen), not least squares. Least squares gives the
 *   window's first and last weigh-ins all the leverage: one reading 2 kg high
 *   at the end of a minimum window takes a 2,000 kcal maintenance to 1,358
 *   under it. The median reads 2,000, for a slightly wider spread on ordinary
 *   noise (`adaptiveTdeeRobustness.test.ts` has both).
 * - WARMUP GATE. Returns `ready: false` (and `learnedTDEE: null`) until there is
 *   enough data — a min trusted-intake-day count, a min weigh-in count, and a min
 *   elapsed span. Below the gate the caller shows the static formula target; we
 *   never surface an under-data regression (the early water-weight artifact).
 * - TRUSTED DAYS / self-correction. `avgIntake` is the mean over TRUSTED days only
 *   (a day clears a low gross-error plausibility floor); broken/zero days are
 *   EXCLUDED, not counted as low. We deliberately do NOT try to detect moderate
 *   under-logging: the target is set in the user's own logged units, so a
 *   *consistent* bias cancels behaviourally (consistency, not accuracy).
 *   The one limit is resting burn (`restingBurn`): a day cannot use less than
 *   the body does lying still, so an estimate under it is not returned. Lunch
 *   and dinner alone, 950 kcal a day at a steady weight, read as a 1,000 kcal
 *   burn and walked a 2,300 kcal target down to it.
 * - MAINTENANCE by construction. Because the estimate reconciles intake against
 *   the real weight change, it returns the user's MAINTENANCE TDEE even while they
 *   are in a deficit — never their (lower) deficit intake.
 *
 * Pure function — no I/O, no clock. Table-tested like `raceGoalPlanner`.
 * Recency-weighting is a documented v2 refinement (this is an even-weighted fit).
 */
import { FOOD_DAY_KCAL } from "./foodDay";

export interface AdaptiveTdeeInput {
  /** Days that have a logged intake total, within the trailing window. Missing/zero days are simply absent. */
  intakeByDay: { dateKey: string; kcal: number }[];
  /** Raw weigh-ins within the window — may be sparse / irregularly spaced. */
  weighIns: { dateKey: string; weightKg: number }[];
  /** Gross-error plausibility floor — intake days below this are excluded as broken logs. */
  plausibilityFloorKcal?: number;
  /** Minimum trusted intake-days before an estimate is produced. */
  minTrustedDays?: number;
  /** Minimum weigh-ins required to fit a trend. */
  minWeighIns?: number;
  /** Minimum elapsed span (days, first→last weigh-in) before trusting the slope. */
  minSpanDays?: number;
  /** Energy density of body-mass change. */
  kcalPerKg?: number;
  /** What this body uses at rest in a day, where it is known
   *  (`knownRestingBurn`): an estimate under it is held back. */
  restingBurn?: number | null;
}

export interface AdaptiveTdeeResult {
  /** True only when every data gate is cleared. */
  ready: boolean;
  /** Maintenance TDEE in the user's logged-calorie units; null when not ready. */
  learnedTDEE: number | null;
  /** Number of intake days that cleared the plausibility floor. */
  trustedDays: number;
  /** Number of weigh-ins considered. */
  weighInCount: number;
  /** Elapsed span in days, first→last weigh-in (0 if <2). Always present — drives the warmup bar pre-gate. */
  spanDays: number;
  /** The fitted weight slope in kg/day; null when not ready. */
  slopeKgPerDay: number | null;
  /** Set when there is enough data and it came out under resting burn, so
   *  some of the days are probably only part logged. */
  partLogged?: true;
}

export const ADAPTIVE_TDEE_DEFAULTS = {
  /**
   * The trailing window, in days — applied by the CALLER, not by
   * `estimateAdaptiveTDEE`. The estimator windows nothing: it consumes
   * whatever `intakeByDay` / `weighIns` it is handed and gates on their
   * counts and span. `useAdaptiveEvidence` is what makes the window real,
   * as the lower bound of its two Firestore queries.
   *
   * This used to ALSO exist as an optional `windowDays` on
   * `AdaptiveTdeeInput`, documented as "Trailing window length in days.
   * Single tunable constant" — and nothing in the function body ever read
   * it. Passing `windowDays: 60` widened nothing and reported no error.
   * Nothing did pass it, so no behaviour was wrong; the option was an
   * invitation. Removed rather than implemented: re-windowing inside the
   * estimator would give two owners to one decision, and the caller has to
   * bound its query anyway.
   */
  windowDays: 21,
  /** A trusted intake day is a food day (`foodDay.ts`), the one rule. */
  plausibilityFloorKcal: FOOD_DAY_KCAL,
  minTrustedDays: 10,
  minWeighIns: 8,
  minSpanDays: 14,
  kcalPerKg: 7700,
} as const;

export const MIN_LEARNED_TDEE_KCAL = 1000;
export const MAX_LEARNED_TDEE_KCAL = 6500;

/** Parse a "YYYY-MM-DD" key to a deterministic UTC-midnight epoch (date-only, tz-neutral). */
function dayEpoch(dateKey: string): number {
  return Date.parse(`${dateKey}T00:00:00Z`);
}

/** Theil-Sen slope of y against day-offset x: the median of the slopes
 *  between every two points on different days. Returns 0 when no two
 *  points are on different days. */
function slopePerDay(points: { dateKey: string; value: number }[]): number {
  const xs = points.map((p) => dayEpoch(p.dateKey) / 86_400_000);
  const slopes: number[] = [];
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const dx = xs[j] - xs[i];
      if (dx !== 0) slopes.push((points[j].value - points[i].value) / dx);
    }
  }
  if (slopes.length === 0) return 0;
  slopes.sort((a, b) => a - b);
  const mid = slopes.length >> 1;
  return slopes.length % 2 === 1
    ? slopes[mid]
    : (slopes[mid - 1] + slopes[mid]) / 2;
}

export function estimateAdaptiveTDEE(
  input: AdaptiveTdeeInput
): AdaptiveTdeeResult {
  const floor =
    input.plausibilityFloorKcal ?? ADAPTIVE_TDEE_DEFAULTS.plausibilityFloorKcal;
  const minTrustedDays =
    input.minTrustedDays ?? ADAPTIVE_TDEE_DEFAULTS.minTrustedDays;
  const minWeighIns = input.minWeighIns ?? ADAPTIVE_TDEE_DEFAULTS.minWeighIns;
  const minSpanDays = input.minSpanDays ?? ADAPTIVE_TDEE_DEFAULTS.minSpanDays;
  const kcalPerKg = input.kcalPerKg ?? ADAPTIVE_TDEE_DEFAULTS.kcalPerKg;

  // Trusted intake days only — gross-error days are excluded, never counted as low.
  const trusted = input.intakeByDay.filter((d) => d.kcal >= floor);
  const trustedDays = trusted.length;
  const weighInCount = input.weighIns.length;

  // Span is computed ALWAYS (even below the gate) so the warmup bar can show
  // span progress pre-gate. 0 when fewer than 2 weigh-ins (no span to measure).
  const sortedWeighIns = [...input.weighIns].sort(
    (a, b) => dayEpoch(a.dateKey) - dayEpoch(b.dateKey)
  );
  const spanDays =
    weighInCount >= 2
      ? (dayEpoch(sortedWeighIns[weighInCount - 1].dateKey) -
          dayEpoch(sortedWeighIns[0].dateKey)) /
        86_400_000
      : 0;

  const notReady: AdaptiveTdeeResult = {
    ready: false,
    learnedTDEE: null,
    trustedDays,
    weighInCount,
    spanDays,
    slopeKgPerDay: null,
  };

  if (trustedDays < minTrustedDays || weighInCount < minWeighIns)
    return notReady;

  if (spanDays < minSpanDays) return notReady;

  // Align intake strictly to the weigh-in span [firstWeighIn, lastWeighIn] so
  // days logged before the first weigh-in or after the last weigh-in cannot
  // skew the energy balance against a trend measured over a narrower interval.
  const firstWeighEpoch = dayEpoch(sortedWeighIns[0].dateKey);
  const lastWeighEpoch = dayEpoch(sortedWeighIns[weighInCount - 1].dateKey);
  const alignedTrusted = trusted.filter((d) => {
    const epoch = dayEpoch(d.dateKey);
    return epoch >= firstWeighEpoch && epoch <= lastWeighEpoch;
  });
  if (alignedTrusted.length < minTrustedDays) {
    return {
      ...notReady,
      trustedDays: alignedTrusted.length,
    };
  }

  // Theil-Sen slope of the raw weigh-ins (the fit is the de-noiser; see
  // header — EWMA-then-fit biases the slope via warmup lag).
  const slopeKgPerDay = slopePerDay(
    sortedWeighIns.map((w) => ({ dateKey: w.dateKey, value: w.weightKg }))
  );

  const avgIntake =
    alignedTrusted.reduce((s, d) => s + d.kcal, 0) / alignedTrusted.length;

  // Energy balance: TDEE = intake − (Δweight/day × kcal/kg).
  // Losing weight (negative slope) → TDEE > intake; returns maintenance even mid-deficit.
  // Bound to physiologically plausible adult expenditure (1000–6500 kcal/day) so
  // acute water/creatine weight jumps cannot drive learnedTDEE negative or absurd.
  const rawLearnedTDEE = Math.round(avgIntake - slopeKgPerDay * kcalPerKg);
  const learnedTDEE = Math.max(
    MIN_LEARNED_TDEE_KCAL,
    Math.min(MAX_LEARNED_TDEE_KCAL, rawLearnedTDEE)
  );

  if (input.restingBurn != null && learnedTDEE < input.restingBurn) {
    return {
      ...notReady,
      trustedDays: alignedTrusted.length,
      partLogged: true,
    };
  }

  return {
    ready: true,
    learnedTDEE,
    trustedDays: alignedTrusted.length,
    weighInCount,
    spanDays,
    slopeKgPerDay,
  };
}

/**
 * Warmup progress (0..1) for the "personalizing your metabolism" bar (Nutr2).
 *
 * Derived from the gate's OWN conditions, so it reaches 1.0 if-and-only-if the
 * gate is `ready` — it can never promise an unlock the multi-condition gate
 * won't honor. Below the gate it's clamped to ≤0.99. The high-water latch and
 * the "fallen behind the window" stall detection are stateful and live in the
 * `useAdaptiveTdee` hook; this pure fn returns the instantaneous fraction.
 */
export interface WarmupProgress {
  /** 0..1 gate-completeness. Exactly 1 iff `ready`; otherwise ≤0.99. */
  fraction: number;
  /** Mirrors the estimator's gate. */
  ready: boolean;
}

export function computeWarmupProgress(
  result: Pick<
    AdaptiveTdeeResult,
    "ready" | "trustedDays" | "weighInCount" | "spanDays"
  >,
  opts?: {
    minTrustedDays?: number;
    minWeighIns?: number;
    minSpanDays?: number;
  }
): WarmupProgress {
  const minTrustedDays =
    opts?.minTrustedDays ?? ADAPTIVE_TDEE_DEFAULTS.minTrustedDays;
  const minWeighIns = opts?.minWeighIns ?? ADAPTIVE_TDEE_DEFAULTS.minWeighIns;
  const minSpanDays = opts?.minSpanDays ?? ADAPTIVE_TDEE_DEFAULTS.minSpanDays;

  const raw = Math.min(
    result.trustedDays / minTrustedDays,
    result.weighInCount / minWeighIns,
    result.spanDays / minSpanDays
  );
  const clamped = Math.max(0, Math.min(raw, 1));
  // Honest-by-construction: only hit 1.0 when the gate has actually cleared.
  const fraction = result.ready ? 1 : Math.min(clamped, 0.99);
  return { fraction, ready: result.ready };
}

/**
 * What the gate is furthest from having, for the warmup bar's one line: a
 * first weigh-in in the window, more weigh-ins, more days with food logged,
 * whole days of it (`partLogged`), or only the two weeks to pass. Someone who logs every meal and never
 * weighs in sat at 0% with nothing to say why (audit, 23 December 2026).
 *
 * It names the thing and never a count of it: the window slides, so "3 of 8
 * weigh-ins" would go down by itself (Nutr2 Q2, the numberless bar). Null
 * once the gate is clear.
 */
export type WarmupNeed =
  "firstWeighIn" | "weighIns" | "food" | "wholeDays" | "time";

export function warmupNeed(
  result: Pick<
    AdaptiveTdeeResult,
    "ready" | "trustedDays" | "weighInCount" | "spanDays" | "partLogged"
  >
): WarmupNeed | null {
  if (result.ready) return null;
  if (result.partLogged) return "wholeDays";
  if (result.weighInCount === 0) return "firstWeighIn";
  const { minTrustedDays, minWeighIns, minSpanDays } = ADAPTIVE_TDEE_DEFAULTS;
  const food = result.trustedDays / minTrustedDays;
  const weighIns = result.weighInCount / minWeighIns;
  // One weigh-in spans no time at all, so until there are two the span's
  // zero is a weigh-in short, not time.
  const time =
    result.weighInCount < 2 ? weighIns : result.spanDays / minSpanDays;
  if (food < Math.min(weighIns, time)) return "food";
  return weighIns <= time ? "weighIns" : "time";
}
