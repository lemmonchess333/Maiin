/**
 * Adaptive Paces — the pure pace engine.
 *
 * One per-user fitness BENCHMARK (a representative race/effort) → a VDOT
 * (Jack Daniels) → personalized training paces for every run intensity. This
 * module is the single source of truth for that math (design:
 * docs/adaptive-paces-design.md).
 *
 * PURE + MIRROR-READY (Principle 4): no React/DOM/clock/Firebase. If a server
 * mirror is ever needed (e.g. pace-aware Performance Index), this becomes a
 * copy + parity test, not a rewrite — exactly like performanceEngine.ts↔.js.
 *
 * Units: every pace is **sec/km** (matches the RunConfig contract — zero unit
 * translation downstream). Distances in **metres**, times in **seconds**.
 */

import type { RoadRaceDistance } from "@/features/program/programTypes";
import type { RepeatsAt } from "./workoutTemplates";

export type RunIntensity =
  "easy" | "marathon" | "threshold" | "interval" | "repetition";

/** [faster, slower] sec/km — a band, like Runna shows. */
export type PaceBand = [number, number];

export type RaceDistanceKey = RoadRaceDistance;

export interface PaceTable {
  vdot: number;
  easy: PaceBand;
  marathon: PaceBand;
  threshold: PaceBand;
  interval: PaceBand;
  repetition: PaceBand;
  /** Predicted race pace (sec/km) per distance, via Riegel off the benchmark. */
  race: Record<RaceDistanceKey, number>;
}

/** Structural shape of `profile.runFitness` — kept local so this module stays
 *  decoupled from the React `auth.tsx` (Principle 4). */
export interface RunFitnessInput {
  benchmark: { distanceM: number; timeS: number } | null;
  vdot: number | null;
  /** RUN-EV-08 two-tier consent (owner decision 2026-08-09): true while an
   *  AUTO-derived benchmark awaits the user's explicit acceptance. A pending
   *  benchmark informs measurement surfaces (predictions, the fitness
   *  section) but must NOT change a prescription — use
   *  `prescriptivePaceTableFromFitness` at prescription call sites. A race
   *  the person typed that is over three months old waits the same way
   *  (C2, `isOldRace`). */
  pendingConfirmation?: boolean;
  /** How the benchmark was set (`UserProfile.runFitness.source`). */
  source?: string;
}

/** C2: whether the benchmark is a race the person typed as over three months
 *  old. It sets goals and predictions, never a training pace, and any newer
 *  effort takes its place. */
export function isOldRace(
  fitness:
    Pick<RunFitnessInput, "source" | "pendingConfirmation"> | null | undefined
): boolean {
  return fitness?.source === "manual" && fitness.pendingConfirmation === true;
}

const RACE_DISTANCES_M: Record<RaceDistanceKey, number> = {
  "5k": 5000,
  "10k": 10000,
  half: 21097.5,
  marathon: 42195,
};

// Daniels/Gilbert running-formula coefficients (the standard model).
const VO2_A = 0.000104;
const VO2_B = 0.182258;
const VO2_C = -4.6;

/** Oxygen cost (ml/kg/min) of running at velocity `v` (metres/min). */
function vo2AtVelocity(v: number): number {
  return VO2_C + VO2_B * v + VO2_A * v * v;
}

/** Invert vo2AtVelocity: velocity (m/min) that costs `vo2`. Positive root. */
function velocityForVo2(vo2: number): number {
  // VO2_A v^2 + VO2_B v + (VO2_C - vo2) = 0
  const c = VO2_C - vo2;
  const disc = VO2_B * VO2_B - 4 * VO2_A * c;
  if (disc <= 0) return 0;
  return (-VO2_B + Math.sqrt(disc)) / (2 * VO2_A);
}

/** Fraction of VO2max sustainable for a race of `tMin` minutes (drop-off). */
function pctMaxForDuration(tMin: number): number {
  return (
    0.8 +
    0.1894393 * Math.exp(-0.012778 * tMin) +
    0.2989558 * Math.exp(-0.1932605 * tMin)
  );
}

/**
 * VDOT from a race/time-trial. `distanceM` metres, `timeS` seconds.
 * Returns 0 for nonsensical inputs (caller treats 0 as "no benchmark").
 */
export function vdotFromRace(distanceM: number, timeS: number): number {
  if (
    !Number.isFinite(distanceM) ||
    !Number.isFinite(timeS) ||
    distanceM <= 0 ||
    timeS <= 0
  ) {
    return 0;
  }
  const tMin = timeS / 60;
  const velocity = distanceM / tMin; // m/min
  const vo2 = vo2AtVelocity(velocity);
  const pct = pctMaxForDuration(tMin);
  if (vo2 <= 0 || pct <= 0) return 0;
  return vo2 / pct;
}

/**
 * A2 — the ONE band scale for "goal VDOT vs current VDOT" gaps. Shared by
 * the feasibility verdict (raceGoalPlanner, display) and the goal-pace
 * enrichment gate (runPlanMetadata, prescription) so the surface that
 * TELLS the user "long shot" and the surface that declines to prescribe
 * that pace can never disagree on where the boundary sits.
 */
export type RaceTargetBand =
  "on_track" | "within_reach" | "stretch" | "long_shot";

export function raceTargetBand(gapVdot: number): RaceTargetBand {
  if (gapVdot <= 0) return "on_track";
  if (gapVdot <= 2) return "within_reach";
  if (gapVdot <= 4) return "stretch";
  return "long_shot";
}

/**
 * A2 — whether a goal's pace is held out of training: a long shot, or a
 * stretch whose pace is faster than the fast edge of the runner's own
 * threshold band. A tempo cannot be held there, and its "slow" verdicts
 * fed the easier-week nudge (engine audit 2026-11, running 5): a pace
 * faster than threshold belongs in interval work, which is why a 5K or 10K
 * goal never sets one. A half goal a stretch away is always past that
 * edge (2.5 to 21 s a km at VDOT 30 to 70); a marathon goal only near a
 * long shot. Within reach, a goal pace up to about 4 s past the edge is
 * held. Shared by the enrichment gate (`resolveRaceEnrichment`) and the
 * planner's verdict (`raceTargetVerdict`), from the same current VDOT, so
 * the sentence that says the paces stay and the gate that keeps them
 * cannot disagree.
 */
export function goalPaceHeldBack(
  currentVdot: number,
  targetVdot: number,
  goalPaceS: number
): boolean {
  const band = raceTargetBand(targetVdot - currentVdot);
  if (band === "long_shot") return true;
  if (band !== "stretch") return false;
  const threshold = paceTableFromFitness({
    benchmark: null,
    vdot: currentVdot,
  })?.threshold;
  return !!threshold && goalPaceS < threshold[0];
}

/** sec/km to run at a given fraction of VO2max for this VDOT. */
function paceForPctVo2max(vdot: number, pct: number): number {
  const targetVo2 = vdot * pct;
  const v = velocityForVo2(targetVo2); // m/min
  if (v <= 0) return 0;
  return 60000 / v; // (1000 m / v m·min⁻¹) × 60 s
}

function band(vdot: number, fastPct: number, slowPct: number): PaceBand {
  // higher %VO2max → faster → smaller sec/km, so [fast, slow] = [hiPct, loPct]
  return [
    Math.round(paceForPctVo2max(vdot, fastPct)),
    Math.round(paceForPctVo2max(vdot, slowPct)),
  ];
}

// Daniels training-intensity %VO2max bands.
const INTENSITY_PCT: Record<RunIntensity, [number, number]> = {
  easy: [0.72, 0.62], // [fast, slow]
  marathon: [0.85, 0.81],
  threshold: [0.88, 0.86],
  interval: [1.0, 0.97],
  repetition: [1.1, 1.05],
};

/** Parse a "mm:ss" or "h:mm:ss" finish time to seconds. Null when unparseable
 *  (UI benchmark entry). Minutes/seconds must be < 60; result must be > 0.
 *  A ".", a "," or a space divides the parts as a ":" does: the boxes open
 *  the iPhone's decimal pad, which has no ":" key, so "22.30" is 22:30. */
export function parseRaceTimeToSeconds(input: string): number | null {
  const parts = input.trim().split(/\s*[:.,]\s*|\s+/);
  if (parts.length < 2 || parts.length > 3) return null;
  if (parts.some((p) => !/^\d+$/.test(p))) return null;
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  let seconds: number;
  if (nums.length === 2) {
    if (nums[1] >= 60) return null;
    seconds = nums[0] * 60 + nums[1];
  } else {
    if (nums[1] >= 60 || nums[2] >= 60) return null;
    seconds = nums[0] * 3600 + nums[1] * 60 + nums[2];
  }
  return seconds > 0 ? seconds : null;
}

/** Why a typed race time can't be a benchmark: it doesn't read as a time,
 *  or no one could have run it. */
export type RaceTimeError = "format" | "implausible";

/** Faster than anyone has raced from 5K to the marathon (the world records
 *  sit at VDOT 85 to 87), and the server's sanitizer drops a VDOT over 90. */
const MAX_PLAUSIBLE_VDOT = 90;

/** Slower than this, seconds a km, a typed time is a slow walk, not a run
 *  to set paces from: about 4 km an hour, a 5K past 1:15:00. A 5K typed as
 *  3:00:00 read as VDOT 0.7, an easy pace of 36 minutes a km (engine audit,
 *  30 November 2026). A Tropos heuristic. */
const SLOWEST_PLAUSIBLE_S_PER_KM = 900;

/** A race or time trial the person typed ("22:30", "1:45:00"), read as a
 *  benchmark. Settings and setup's optional question (adaptive paces §10.2)
 *  both read it here, and store it with `manualRunFitness`. */
export function benchmarkFromRaceTime(
  distance: RaceDistanceKey,
  time: string
):
  | { benchmark: { distanceM: number; timeS: number }; vdot: number }
  | { error: RaceTimeError } {
  const timeS = parseRaceTimeToSeconds(time);
  if (timeS === null) return { error: "format" };
  const distanceM = RACE_DISTANCES_M[distance];
  const vdot = vdotFromRace(distanceM, timeS);
  if (vdot <= 0 || vdot > MAX_PLAUSIBLE_VDOT) return { error: "implausible" };
  if (timeS / (distanceM / 1000) > SLOWEST_PLAUSIBLE_S_PER_KM)
    return { error: "implausible" };
  return {
    benchmark: { distanceM, timeS },
    vdot: Math.round(vdot * 10) / 10,
  };
}

/** How a benchmark the person typed is stored. Consented by definition
 *  (RUN-EV-08), so `pendingConfirmation` is written out, never left off: a
 *  pending auto-derived benchmark can't survive the merge. It is true only
 *  for a race over three months old (C2, `isOldRace`), whose training paces
 *  wait for a newer run. */
export function manualRunFitness(
  entry: { benchmark: { distanceM: number; timeS: number }; vdot: number },
  now: Date,
  oldRace = false
): {
  benchmark: { distanceM: number; timeS: number };
  vdot: number;
  source: "manual";
  updatedAt: string;
  pendingConfirmation: boolean;
} {
  return {
    benchmark: entry.benchmark,
    vdot: entry.vdot,
    source: "manual",
    updatedAt: now.toISOString(),
    pendingConfirmation: oldRace,
  };
}

/** Riegel race-time prediction: T2 = T1 · (D2/D1)^1.06. */
export function predictRaceTimeS(
  benchmark: { distanceM: number; timeS: number },
  distanceM: number
): number {
  if (benchmark.distanceM <= 0 || benchmark.timeS <= 0) return 0;
  return benchmark.timeS * Math.pow(distanceM / benchmark.distanceM, 1.06);
}

function racePaces(benchmark: {
  distanceM: number;
  timeS: number;
}): Record<RaceDistanceKey, number> {
  const out = {} as Record<RaceDistanceKey, number>;
  for (const key of Object.keys(RACE_DISTANCES_M) as RaceDistanceKey[]) {
    const dM = RACE_DISTANCES_M[key];
    const t = predictRaceTimeS(benchmark, dM);
    out[key] = Math.round(t / (dM / 1000));
  }
  return out;
}

/** The five training-intensity bands for a VDOT (race paces need a benchmark,
 *  added by `paceTableFromFitness`). */
export function trainingBands(vdot: number): Omit<PaceTable, "vdot" | "race"> {
  return {
    easy: band(vdot, INTENSITY_PCT.easy[0], INTENSITY_PCT.easy[1]),
    marathon: band(vdot, INTENSITY_PCT.marathon[0], INTENSITY_PCT.marathon[1]),
    threshold: band(
      vdot,
      INTENSITY_PCT.threshold[0],
      INTENSITY_PCT.threshold[1]
    ),
    interval: band(vdot, INTENSITY_PCT.interval[0], INTENSITY_PCT.interval[1]),
    repetition: band(
      vdot,
      INTENSITY_PCT.repetition[0],
      INTENSITY_PCT.repetition[1]
    ),
  };
}

/**
 * Full paces table from a user's `runFitness`, or `null` when there's no usable
 * benchmark (→ callers fall back to template defaults; nothing breaks).
 *
 * Prefers the stored `benchmark` (so race paces use the real effort via
 * Riegel); falls back to a cached `vdot` with race paces synthesised from a
 * VDOT-equivalent 5K.
 */
export function paceTableFromFitness(
  fitness: RunFitnessInput | null | undefined
): PaceTable | null {
  const resolved = resolveFitnessVdot(fitness);
  if (!resolved) return null;
  const { vdot, benchmark } = resolved;

  return {
    vdot: Math.round(vdot * 10) / 10,
    ...trainingBands(vdot),
    race: racePaces(resolveRefBenchmark(benchmark, vdot)),
  };
}

/**
 * RUN-EV-08: the pace table for PRESCRIPTION consumers — anything that
 * writes a target pace into a run config, a plan prefill, or a scheduled
 * session. Identical to `paceTableFromFitness` except an unconfirmed
 * auto-derived benchmark yields null, so callers fall back to template
 * paces exactly as if no benchmark existed. The post-run verdict reads
 * this tier too: it judges a run against the paces the plan set it, and
 * its slow tone feeds the easier-week nudge (`plannedRunVerdict`).
 * Measurement consumers (predictions, the settings pace grid) keep
 * reading `paceTableFromFitness` — the two-tier split is by consequence,
 * not by field.
 */
export function prescriptivePaceTableFromFitness(
  fitness: RunFitnessInput | null | undefined
): PaceTable | null {
  if (fitness?.pendingConfirmation) return null;
  return paceTableFromFitness(fitness);
}

/**
 * Run17 — the easy pace the SCHEDULER plans long-run duration with: the
 * midpoint of the runner's easy band from the PRESCRIPTIVE table (so an
 * unconfirmed auto-derived benchmark yields null, RUN-EV-08), in seconds
 * per km. Null means "no confirmed benchmark — use the nominal tier table".
 */
export function planningEasyPaceSPerKm(
  fitness: RunFitnessInput | null | undefined
): number | null {
  const table = prescriptivePaceTableFromFitness(fitness);
  if (!table) return null;
  const [fast, slow] = table.easy;
  const mid = Math.round((fast + slow) / 2);
  return Number.isFinite(mid) && mid > 0 ? mid : null;
}

/**
 * What an easy run asks of this runner (F2).
 *
 * People change from walking to running at about 2.0 m/s: 2.03 m/s
 * (MacLeod 2014, doi 10.1123/jab.2013-0041, abstract), 8:13 /km. Where the
 * quick end of someone's easy band is slower than that, part of their easy
 * running is quicker to walk, so walk breaks belong to the run and it says
 * so. One speed tells walking from running for only about half of runners
 * (Chase 2023, doi 10.1016/j.humov.2023.103117, abstract), so it is a hint:
 * the paces and the verdict stay.
 *
 * Past 10:00 /km at the quick end (a 5K slower than 42:00) the band can only
 * be kept by walking, and "faster than easy" was said to anyone who ran. No
 * easy pace is given or judged there, and being able to talk is the target.
 * That line is a Tropos heuristic.
 */
export type EasyRunAdvice = "run" | "walk_breaks" | "by_feel";

/** 2.03 m/s in seconds a km: the walk-to-run change (`easyRunAdvice`). */
const WALK_TO_RUN_S = Math.round(1000 / 2.03);
/** A Tropos heuristic (`easyRunAdvice`). */
const EASY_BY_FEEL_S = 600;

/** What an easy run is given: the confirmed easy pace
 *  (`planningEasyPaceSPerKm`), s/km, or no pace at all for a runner whose
 *  easy band could only be walked (`easyRunAdvice`). Home said "About 12:15
 *  /km" where Train said to go by feel. */
export type HeroEasyPace = number | "by_feel" | null;

export function easyRunAdvice(
  table: Pick<PaceTable, "easy"> | null | undefined
): EasyRunAdvice {
  const fastEdge = table?.easy[0] ?? 0;
  if (fastEdge > EASY_BY_FEEL_S) return "by_feel";
  return fastEdge > WALK_TO_RUN_S ? "walk_breaks" : "run";
}

/** Shared vdot resolution: stored vdot wins, else derive from the benchmark;
 *  null when neither is usable. `benchmark` is echoed back only when valid. */
function resolveFitnessVdot(fitness: RunFitnessInput | null | undefined): {
  vdot: number;
  benchmark: { distanceM: number; timeS: number } | null;
} | null {
  if (!fitness) return null;
  const benchmark =
    fitness.benchmark &&
    fitness.benchmark.distanceM > 0 &&
    fitness.benchmark.timeS > 0
      ? fitness.benchmark
      : null;
  let vdot = 0;
  if (benchmark) {
    vdot =
      fitness.vdot && fitness.vdot > 0
        ? fitness.vdot
        : vdotFromRace(benchmark.distanceM, benchmark.timeS);
  } else if (fitness.vdot && fitness.vdot > 0) {
    vdot = fitness.vdot;
  }
  return Number.isFinite(vdot) && vdot > 0 && vdot <= MAX_PLAUSIBLE_VDOT
    ? { vdot, benchmark }
    : null;
}

/** The concrete effort Riegel projections run off: the real benchmark when
 *  one exists, else a 5K synthesised from the vdot. Shared by the paces table
 *  and the Analytics race predictions so the two can never disagree. */
function resolveRefBenchmark(
  benchmark: { distanceM: number; timeS: number } | null,
  vdot: number
): { distanceM: number; timeS: number } {
  return benchmark && benchmark.distanceM > 0 && benchmark.timeS > 0
    ? benchmark
    : { distanceM: 5000, timeS: vdotEquivalent5kTimeS(vdot) };
}

/**
 * Predicted finish TIMES (seconds) per race distance from a user's
 * `runFitness`, or `null` when there's no usable benchmark/vdot. Same
 * reference-benchmark rules as `paceTableFromFitness` (real effort preferred,
 * vdot-only synthesises an equivalent 5K), so the Analytics predictions and
 * the planner's race paces always come from the same effort.
 */
export function predictedRaceTimesFromFitness(
  fitness: RunFitnessInput | null | undefined
): Record<RaceDistanceKey, number> | null {
  const resolved = resolveFitnessVdot(fitness);
  if (!resolved) return null;

  const ref = resolveRefBenchmark(resolved.benchmark, resolved.vdot);
  const out = {} as Record<RaceDistanceKey, number>;
  for (const key of Object.keys(RACE_DISTANCES_M) as RaceDistanceKey[]) {
    out[key] = Math.round(predictRaceTimeS(ref, RACE_DISTANCES_M[key]));
  }
  return out;
}

/**
 * Mileage-adjusted marathon durability range (Vickers & Vertosick 2016,
 * Model 1). Uses the runner's recent weekly volume when available, capping the
 * slow bound at +12% over the Riegel prediction and suppressing gaps under
 * 2 minutes. When recent weekly mileage is unavailable, falls back to +5%
 * for runners under VDOT 55.
 */
export function marathonDurabilityRange(
  fitness: RunFitnessInput | null | undefined,
  recentWeeklyKm?: number | null
): { fastS: number; slowS: number } | null {
  const resolved = resolveFitnessVdot(fitness);
  if (!resolved) return null;
  // A runner with a confirmed marathon benchmark has already demonstrated
  // marathon durability directly; do not penalize their own marathon time.
  if (resolved.benchmark && resolved.benchmark.distanceM >= 40_000) {
    return null;
  }
  const times = predictedRaceTimesFromFitness(fitness);
  if (!times) return null;

  const fastS = times.marathon;
  if (
    typeof recentWeeklyKm === "number" &&
    Number.isFinite(recentWeeklyKm) &&
    recentWeeklyKm > 0
  ) {
    const halfS = times.half;
    const riegelSpeed = 42195 / (halfS * Math.pow(42195 / 21097.5, 1.07));
    const speed =
      0.16018617 +
      0.83076202 * riegelSpeed +
      0.06423826 * (recentWeeklyKm / 1.609 / 10);
    if (!(speed > 0)) return null;
    const vickersSlowS = Math.round(42195 / speed);
    // Vickers & Vertosick's linear intercept (+0.1602 m/s) can predict faster
    // than Riegel for slower runners (<2.0 m/s) even at very low weekly volume;
    // fall back to a bounded mileage-gap penalty in that low-mileage regime.
    const rawSlowS =
      vickersSlowS <= fastS && recentWeeklyKm < 50
        ? Math.round(
            fastS *
              (1 + Math.min(0.12, Math.max(0, (50 - recentWeeklyKm) / 400)))
          )
        : vickersSlowS;
    const slowS = Math.min(rawSlowS, Math.round(fastS * 1.12));
    return slowS - fastS >= 120 ? { fastS, slowS } : null;
  }

  if (resolved.vdot >= 55) return null;
  const slowS = Math.round(fastS * 1.05);
  return slowS - fastS >= 120 ? { fastS, slowS } : null;
}

/** Approximate the 5K time a VDOT predicts (for race-pace synthesis when only
 *  a cached vdot is available). Inverts the race relation numerically. */
function vdotEquivalent5kTimeS(vdot: number): number {
  // Find t where vo2(5000/(t/60)) / pctMax(t/60) == vdot, by bisection on t.
  let lo = 600; // 10:00 (very fast)
  let hi = 4500; // 75:00 (matches SLOWEST_PLAUSIBLE_S_PER_KM = 900 s/km)
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    const v = vdotFromRace(5000, mid);
    if (v > vdot) lo = mid;
    else hi = mid;
  }
  return Math.round((lo + hi) / 2);
}

/**
 * Resolve a run template's prescribed pace for a user. `type` is the template's
 * existing intensity proxy (`easy|tempo|intervals|long|race`); the template's
 * own hardcoded pace is the fallback when there's no benchmark.
 *
 * Returns the fields a prescription cares about:
 *  - `targetPace`  — single sec/km for `RunConfig.target` (tempo, race)
 *  - `workPace`    — single sec/km for interval work reps
 *  - `band`        — the [fast, slow] range for display
 * Any field is `undefined` when it doesn't apply (e.g. easy/long have no target
 * pace today — kept that way for non-breaking parity).
 */
export function resolveSessionPaces(
  type: "easy" | "tempo" | "intervals" | "long" | "race",
  paceTable: PaceTable | null,
  opts: { fallbackPace?: number; raceDistanceKey?: RaceDistanceKey } = {}
): { targetPace?: number; workPace?: number; band?: PaceBand } {
  if (!paceTable) {
    // No benchmark → today's behaviour exactly.
    return opts.fallbackPace ? { targetPace: opts.fallbackPace } : {};
  }
  switch (type) {
    case "tempo":
      return {
        targetPace: mid(paceTable.threshold),
        band: paceTable.threshold,
      };
    case "intervals":
      return { workPace: mid(paceTable.interval), band: paceTable.interval };
    case "race": {
      const key = opts.raceDistanceKey;
      return key
        ? { targetPace: paceTable.race[key] }
        : opts.fallbackPace
          ? { targetPace: opts.fallbackPace }
          : {};
    }
    case "easy":
    case "long":
      // Easy/long stay distance-led (no enforced target pace today); expose the
      // band for guidance/display without setting a target that would trip
      // pace alerts. None for a runner whose easy running goes by feel (F2).
      return easyRunAdvice(paceTable) === "by_feel"
        ? {}
        : { band: paceTable.easy };
    default:
      return {};
  }
}

function mid([fast, slow]: PaceBand): number {
  return Math.round((fast + slow) / 2);
}

/** Map a race template's target distance (km) to a PaceTable race key. Shared
 *  by the run surfaces that show a race session's predicted pace. */
export function raceDistanceKeyFromKm(
  distanceKm?: number
): RaceDistanceKey | undefined {
  if (distanceKm == null) return undefined;
  // Run26 (2): an ultra is run by effort, with no race pace to set.
  if (distanceKm > 43) return undefined;
  if (distanceKm <= 5) return "5k";
  if (distanceKm <= 10) return "10k";
  if (distanceKm <= 21.2) return "half";
  return "marathon";
}

/**
 * Pace Insights (Phase 2) — the adaptive recalibration signal. Compares
 * the VDOT the user's recent efforts IMPLY against their stored benchmark;
 * when the best recent effort diverges by a meaningful margin, returns a
 * suggestion to recalibrate (the user approves — we never silently change
 * the benchmark).
 *
 * Pure. `efforts` are the caller's recent ones (`benchmarkEfforts`): since
 * Pgm8 R1 a race, a time trial or a tempo's work, as for the benchmark the
 * app derives. Read as races, a base phase's easy runs told a fit runner
 * their paces were too quick every week (running-engine-audit §3). One
 * effort is enough, as it is for the derive: the person decides.
 * `direction` is relative to the stored benchmark: "faster" = improved (best
 * recent effort implies a higher VDOT); "slower" = even the best recent effort
 * is well below the stored mark (detrained / stale benchmark). Run27 (14):
 * never "slower" when that best effort was run on a hot or extreme day
 * (`heatHoldsBenchmark`); a hot effort that is faster still offers.
 */
export interface PaceInsight {
  currentVdot: number;
  suggestedVdot: number;
  /** What accepting it stores: the best effort's benchmark. */
  suggested: DerivedFitness;
  /** "first": a runner with no confirmed paces, offered their first from
   *  an effort (Run24 (4)); `currentVdot` is then 0 or the unconfirmed
   *  derived one. */
  direction: "faster" | "slower" | "first";
}

/**
 * Eng3 call 4 (running 12): the efforts a runner's first paces are read
 * from. A time trial run on a hot day whose weather the run kept is read
 * with the slowdown the heat model predicts for that weather taken off
 * (`heatSlowdown`): a 25:00 5K trial at a T+DP sum of 150 °F reads as about
 * 24:06. Held back until a cooler run, a runner whose second-week trial was
 * hot had no paces for about five weeks. Every other effort, and a hot
 * trial saved before the weather was kept, is read as run. Only first
 * paces: once a runner has a benchmark, Run27 (14) holds a hot run's
 * (`heatHoldsBenchmark`).
 */
export function firstPacesEfforts(
  efforts: readonly BenchmarkEffort[]
): BenchmarkEffort[] {
  return efforts.map((effort) =>
    effort.heatSlowdown && effort.heatSlowdown > 0
      ? { ...effort, timeS: effort.timeS / (1 + effort.heatSlowdown) }
      : effort
  );
}

/**
 * Run24 (4), deep dive D4: the run summary's one tap for a runner with no
 * confirmed paces (no benchmark, or one the app derived and they haven't
 * accepted): their best recent effort, whatever its distance from the
 * unconfirmed one, so the plan's week-2 time trial gives them paces. Null
 * with no effort, and where a hot day's run would come in under the
 * unconfirmed one (Run27 (14), `heatHoldsBenchmark`). An old race holds
 * nothing back (C2): it isn't today's fitness, so a hot trial under it is
 * still the newer reading. Accepting still writes the paces (RUN-EV-08).
 */
export function resolveFirstPaces(
  fitness: RunFitnessInput | null | undefined,
  efforts: readonly BenchmarkEffort[]
): PaceInsight | null {
  if (fitness && fitness.pendingConfirmation !== true) return null;
  const best = bestEffort(firstPacesEfforts(efforts));
  if (!best) return null;
  if (
    !isOldRace(fitness) &&
    heatHoldsBenchmark(best, storedBenchmarkVdot(fitness))
  )
    return null;
  const suggested = derivedFitness(best);
  return {
    currentVdot: Math.round((fitness?.vdot ?? 0) * 10) / 10,
    suggestedVdot: suggested.vdot,
    suggested,
    direction: "first",
  };
}

export function resolvePaceInsight(
  fitness: RunFitnessInput | null | undefined,
  efforts: readonly BenchmarkEffort[],
  minDeltaVdot = 1.5
): PaceInsight | null {
  if (!fitness) return null;
  const currentVdot =
    fitness.vdot && fitness.vdot > 0
      ? fitness.vdot
      : fitness.benchmark
        ? vdotFromRace(fitness.benchmark.distanceM, fitness.benchmark.timeS)
        : 0;
  if (currentVdot <= 0) return null;

  const best = bestEffort(efforts);
  if (!best) return null;
  if (Math.abs(best.vdot - currentVdot) < minDeltaVdot) return null;
  if (heatHoldsBenchmark(best, currentVdot)) return null;

  const suggested = derivedFitness(best);
  return {
    currentVdot: Math.round(currentVdot * 10) / 10,
    suggestedVdot: suggested.vdot,
    suggested,
    direction: best.vdot > currentVdot ? "faster" : "slower",
  };
}

/** The middle of the threshold band as a fraction of VO2max: where a tempo
 *  is prescribed (`resolveSessionPaces("tempo")` sets the band's middle). */
const TEMPO_PCT = (INTENSITY_PCT.threshold[0] + INTENSITY_PCT.threshold[1]) / 2;

/**
 * Pgm8 R1 — the VDOT a tempo held at `paceSPerKm` implies. A tempo is a
 * threshold effort, not a race: Daniels' T pace is "comfortably hard", about
 * the pace a runner could race for an hour, run as a 20-minute tempo
 * (docs/training-engine-2026-10/running-evidence.md §3, and its verification
 * pass: the computed T pace matches Daniels' table). The app asks a tempo
 * for exactly that, "Comfortably hard — hold the rhythm", or with a
 * benchmark the threshold band. So the pace is read at the band's middle,
 * and the VDOT is the one whose tempo pace it is: a tempo run at the pace a
 * VDOT prescribes gives that VDOT back. Read as a race of its own length
 * instead, a 20-minute tempo sits at a 20-minute race's 95% of VO2max
 * against threshold's 86–88%, about 3 VDOT under a VDOT-40 runner. That the
 * runner ran it at threshold is the session's instruction, not something
 * measured: a tempo run harder reads as more fitness than the runner has.
 */
export function vdotFromTempoPace(paceSPerKm: number): number {
  if (!Number.isFinite(paceSPerKm) || paceSPerKm <= 0) return 0;
  const vo2 = vo2AtVelocity(60000 / paceSPerKm);
  return vo2 > 0 ? vo2 / TEMPO_PCT : 0;
}

/** The middle of the interval band as a fraction of VO2max: where interval
 *  repeats are prescribed (`resolveSessionPaces("intervals")`). */
const INTERVAL_PCT =
  (INTENSITY_PCT.interval[0] + INTENSITY_PCT.interval[1]) / 2;

/**
 * Run24 (4), deep dive D4: the VDOT interval repeats held at `paceSPerKm`
 * imply. Repeats are run at Daniels' I pace, about the velocity at VO2max,
 * so the pace is read at the interval band's middle, as a tempo's is at the
 * threshold band's: repeats run at the pace a VDOT prescribes give that VDOT
 * back. Repeats run harder than asked read as more fitness than the runner
 * has, as a tempo's do; a Tropos heuristic, and only ever a suggestion.
 */
export function vdotFromIntervalPace(paceSPerKm: number): number {
  if (!Number.isFinite(paceSPerKm) || paceSPerKm <= 0) return 0;
  const vo2 = vo2AtVelocity(60000 / paceSPerKm);
  return vo2 > 0 ? vo2 / INTERVAL_PCT : 0;
}

/**
 * Run24 (5), deep dive D5: the pace a session's repeats are run at, from
 * the runner's interval pace (the middle of the interval band a confirmed
 * benchmark gives, `resolveSessionPaces("intervals")`). Repetition pace is
 * the middle of the repetition band, and a race's pace the time that race
 * takes at the same VDOT (Daniels–Gilbert, as `vdotFromRace`), both at the
 * VDOT the interval pace gives back (`vdotFromIntervalPace`). Null for
 * repeats run by feel, and without an interval pace.
 *
 * Every surface holds the interval pace, and the launch builds the run from
 * it too, so the repeats' pace, their rest and their minutes are worked out
 * from one number and agree wherever the session is named.
 */
export function repeatPaceFromIntervalPace(
  intervalPaceSPerKm: number | null | undefined,
  at: RepeatsAt | undefined
): number | null {
  if (!intervalPaceSPerKm || !(intervalPaceSPerKm > 0)) return null;
  if (!at) return intervalPaceSPerKm;
  if (at === "feel") return null;
  const vdot = vdotFromIntervalPace(intervalPaceSPerKm);
  if (!(vdot > 0)) return null;
  if (at === "repetition") return mid(trainingBands(vdot).repetition);
  const distanceM = RACE_DISTANCES_M[at];
  return Math.round(raceTimeAtVdot(vdot, distanceM) / (distanceM / 1000));
}

/** The seconds a race of `distanceM` takes at `vdot`: `vdotFromRace`
 *  solved for time. */
export function raceTimeAtVdot(vdot: number, distanceM: number): number {
  let fast = distanceM / 10; // 10 m/s
  let slow = distanceM; // 1 m/s
  for (let i = 0; i < 50; i++) {
    const t = (fast + slow) / 2;
    if (vdotFromRace(distanceM, t) > vdot) fast = t;
    else slow = t;
  }
  return (fast + slow) / 2;
}

/**
 * Pgm8 R1 — an effort a benchmark may be derived from (`benchmarkEfforts.ts`
 * picks them from the saved runs): a race or time trial, whole, or a tempo's
 * work segments, its blocks without the warm-up and cool-down.
 */
export interface BenchmarkEffort {
  kind: "race" | "tempo" | "intervals";
  /** Metres: the race, or the tempo's or the repeats' work segments. */
  distanceM: number;
  /** Seconds, over the same stretch. */
  timeS: number;
  /** RUN-EV-08 provenance: the run it came from. */
  id?: string;
  completedAt?: Date;
  /** Run27 (14): run on a hot or extreme day (`RunConfig.hotDay`), so it
   *  may raise a benchmark and never lowers one (`heatHoldsBenchmark`). */
  hotDay?: boolean;
  /** Steep climb (>= 15 m/km gain), so it may raise a benchmark and never
   *  lowers one (`heatHoldsBenchmark`). */
  hillyRun?: boolean;
  /** Eng3 call 4: a time trial run on a hot day with its weather kept, the
   *  slowdown the heat model predicts for that weather (a share, 0.0375 is
   *  3.75%), which a runner's first paces take off (`firstPacesEfforts`). */
  heatSlowdown?: number;
  /** Eng3 call 5: run too soon after a break (`soonAfterBreak`: three full
   *  weeks, and all of a longer return), so it may raise a benchmark and
   *  never lowers one (`heatHoldsBenchmark`): the runner was not yet back. */
  backFromBreak?: boolean;
}

/** The VDOT an effort implies: a race by its finish, a tempo by its pace. */
export function effortVdot(effort: BenchmarkEffort): number {
  if (!(effort.distanceM > 0) || !(effort.timeS > 0)) return 0;
  const pace = (effort.timeS / effort.distanceM) * 1000;
  if (effort.kind === "race")
    return vdotFromRace(effort.distanceM, effort.timeS);
  return effort.kind === "intervals"
    ? vdotFromIntervalPace(pace)
    : vdotFromTempoPace(pace);
}

/**
 * The effort implying the highest VDOT, with that VDOT, or null when there
 * is none. A VDOT no one has run (over 90, which a typed entry is refused
 * for) is a bad recording, not an effort, and is passed over.
 */
export function bestEffort(
  efforts: readonly BenchmarkEffort[]
): { effort: BenchmarkEffort; vdot: number } | null {
  let best: { effort: BenchmarkEffort; vdot: number } | null = null;
  for (const effort of efforts) {
    const vdot = effortVdot(effort);
    if (vdot > (best?.vdot ?? 0) && vdot <= MAX_PLAUSIBLE_VDOT)
      best = { effort, vdot };
  }
  return best;
}

/**
 * Run27 (14): whether a run on a hot or extreme day is all that would
 * lower a benchmark of `currentVdot`. Heat slows a run at the same effort
 * (Ely 2007; El Helou 2012; running-evidence.md §4.12), so a hot run under
 * the benchmark says the day was hot, not that the runner is less fit,
 * and the benchmark stays. A hot run over it still raises it: it was run
 * with the heat against it. Steeply hilly efforts (`hillyRun`) are held the
 * same way so climbs never lower VDOT while raw pace remains benchmark truth,
 * and so are efforts in the first three weeks back from a break (Eng3 call 5,
 * `backFromBreak`): the runner is not yet back to what they were.
 * Every reader of the best effort asks this (the pace offer, a runner's first
 * paces, the benchmark the app derives), so a hot, hilly or first-weeks-back
 * run lowers none of them. With no benchmark (`currentVdot` 0) there is
 * nothing to lower.
 */
export function heatHoldsBenchmark(
  best: { effort: BenchmarkEffort; vdot: number },
  currentVdot: number
): boolean {
  return (
    (best.effort.hotDay === true ||
      best.effort.hillyRun === true ||
      best.effort.backFromBreak === true) &&
    best.vdot < currentVdot
  );
}

/** The VDOT a stored benchmark stands at: its own, else its race's; 0 with
 *  none. */
export function storedBenchmarkVdot(
  fitness: RunFitnessInput | null | undefined
): number {
  return resolveFitnessVdot(fitness)?.vdot ?? 0;
}

/** A benchmark derived from an effort, in `runFitness`'s own fields. */
export interface DerivedFitness {
  /** The race as run; null for a tempo, whose work was no race result
   *  (its VDOT carries it, and race predictions come from that). */
  benchmark: { distanceM: number; timeS: number } | null;
  /** To one decimal, as every writer stores it. */
  vdot: number;
  sourceRunId?: string;
  sourceRunAt?: string;
}

/** What the best effort stores as a benchmark (`bestEffort`). */
export function derivedFitness(best: {
  effort: BenchmarkEffort;
  vdot: number;
}): DerivedFitness {
  const { effort } = best;
  return {
    benchmark:
      effort.kind === "race"
        ? { distanceM: effort.distanceM, timeS: effort.timeS }
        : null,
    vdot: Math.round(best.vdot * 10) / 10,
    ...(effort.id ? { sourceRunId: effort.id } : {}),
    ...(effort.completedAt
      ? { sourceRunAt: effort.completedAt.toISOString() }
      : {}),
  };
}

/**
 * The interval pace, s/km, at the VDOT whose easy band's middle is
 * `easyPaceSPerKm` (`planningEasyPaceSPerKm` solved for VDOT): the pace a
 * plan sized at an easy pace times its repeats at. Null without a pace.
 * The easy pace is rounded to the second, so this lands within a second of
 * the interval pace the same benchmark gives (`plannedIntervalPaceSPerKm`).
 */
export function intervalPaceFromEasyPace(
  easyPaceSPerKm: number | null | undefined
): number | null {
  if (!easyPaceSPerKm || !Number.isFinite(easyPaceSPerKm)) return null;
  if (!(easyPaceSPerKm > 0)) return null;
  const easyAt = (vdot: number) => {
    const [fast, slow] = trainingBands(vdot).easy;
    return (fast + slow) / 2;
  };
  let low = 10;
  let high = 90;
  for (let i = 0; i < 50; i++) {
    const vdot = (low + high) / 2;
    // A higher VDOT runs its easy pace quicker.
    if (easyAt(vdot) > easyPaceSPerKm) low = vdot;
    else high = vdot;
  }
  const [fast, slow] = trainingBands((low + high) / 2).interval;
  return Math.round((fast + slow) / 2);
}
