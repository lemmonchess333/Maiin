/**
 * Interactive Race Pacing & Fueling Calculator (Garmin PacePro / COROS / Runna pattern).
 *
 * Unlike `RaceDayPlanCard` (which is gated to taper & race week), this pure
 * model powers an anytime interactive calculator where runners can test target
 * finish times, compare Negative vs Even vs Conservative split curves in their
 * preferred unit (km or mi), and generate a concrete race-day gel/hydration
 * schedule aligned with `fueling.ts` sports-nutrition consensus thresholds.
 */
import {
  KM_PER_MILE,
  distanceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import {
  FUELING_LONG_MINUTES,
  FUELING_MIN_MINUTES,
  sessionFuelingLine,
} from "@/lib/fueling";
import { raceTimeLabel, type RaceDistance } from "@/lib/raceDayPlan";

export type PacingStrategy = "negative" | "even" | "conservative";

export interface RaceDistancePreset {
  id: RaceDistance;
  label: string;
  km: number;
  defaultTimeS: number;
  minTimeS: number;
  maxTimeS: number;
}

export const RACE_DISTANCE_PRESETS: readonly RaceDistancePreset[] = [
  {
    id: "5k",
    label: "5K",
    km: 5,
    defaultTimeS: 25 * 60,
    minTimeS: 13 * 60,
    maxTimeS: 75 * 60,
  },
  {
    id: "10k",
    label: "10K",
    km: 10,
    defaultTimeS: 52 * 60,
    minTimeS: 27 * 60,
    maxTimeS: 150 * 60,
  },
  {
    id: "half",
    label: "Half",
    km: 21.0975,
    defaultTimeS: 115 * 60,
    minTimeS: 60 * 60,
    maxTimeS: 270 * 60,
  },
  {
    id: "marathon",
    label: "Marathon",
    km: 42.195,
    defaultTimeS: 240 * 60,
    minTimeS: 125 * 60,
    maxTimeS: 480 * 60,
  },
];

export const STRATEGY_META: Record<
  PacingStrategy,
  { label: string; summary: string }
> = {
  negative: {
    label: "Negative",
    summary: "Opens ~2% controlled and closes ~2% stronger.",
  },
  even: {
    label: "Even",
    summary: "Steady metronomic pace from gun to finish.",
  },
  conservative: {
    label: "Conservative",
    summary: "Opens ~3% relaxed through halfway, builds in the second half.",
  },
};

export interface RaceStrategySplit {
  label: string;
  distanceKm: number;
  /** Segment pace in canonical s/km (formatted via `paceMinSec(segmentPaceS, unit)`). */
  segmentPaceS: number;
  /** Elapsed clock time at this checkpoint, seconds (final row equals exact target). */
  cumulativeS: number;
}

export interface FuelingCheckpoint {
  index: number;
  elapsedS: number;
  /** Formatted checkpoint marker in the runner's distance unit (e.g. "~6.2 km"). */
  approxDistanceLabel: string;
  action: string;
}

export interface RaceFuelingPlan {
  carbsPerHourLabel: string;
  gelsToPack: number;
  fluidPerHourMl: string;
  sodiumPerHourMg: string;
  checkpoints: FuelingCheckpoint[];
  guidance: string;
}

export interface RaceStrategyPlan {
  distance: RaceDistance;
  distanceKm: number;
  targetTimeS: number;
  avgPaceSPerKm: number;
  strategy: PacingStrategy;
  firstHalfS: number;
  secondHalfS: number;
  splits: RaceStrategySplit[];
  fueling: RaceFuelingPlan | null;
}

function checkpointStepInUnit(
  distance: RaceDistance,
  unit: DistanceUnit
): number {
  if (unit === "mi") {
    if (distance === "5k") return 1;
    if (distance === "10k") return 2;
    if (distance === "half") return 3;
    return 5;
  }
  if (distance === "5k") return 1;
  if (distance === "10k") return 2;
  return 5;
}

function biasFor(strategy: PacingStrategy, midpointFraction: number): number {
  if (strategy === "even") return 1;
  const t = Math.max(0, Math.min(1, midpointFraction));
  if (strategy === "negative") {
    return 1.02 - 0.04 * t;
  }
  // Conservative: gentler first half (~+3% slower), progressive second half (~-3% faster)
  return 1.03 - 0.06 * t;
}

export function buildRaceStrategy(input: {
  distance: RaceDistance;
  targetTimeS: number;
  strategy: PacingStrategy;
  unit: DistanceUnit;
}): RaceStrategyPlan {
  const preset =
    RACE_DISTANCE_PRESETS.find((p) => p.id === input.distance) ??
    RACE_DISTANCE_PRESETS[2];
  const targetTimeS = Math.max(
    preset.minTimeS,
    Math.min(preset.maxTimeS, Math.round(input.targetTimeS))
  );
  const totalKm = preset.km;
  const unitFactor = input.unit === "mi" ? KM_PER_MILE : 1;
  const totalInUnit = totalKm / unitFactor;
  const step = checkpointStepInUnit(input.distance, input.unit);
  const unitTag = distanceUnitLabel(input.unit);

  const endsKm: number[] = [];
  const labels: string[] = [];
  for (let d = step; d < totalInUnit - 0.15; d += step) {
    endsKm.push(d * unitFactor);
    labels.push(`${d} ${unitTag}`);
  }
  endsKm.push(totalKm);
  labels.push("Finish");

  const n = endsKm.length;
  const avgPaceSPerKm = targetTimeS / totalKm;
  const midpointFrac = (i: number): number => {
    const start = i === 0 ? 0 : endsKm[i - 1];
    return totalKm > 0 ? (start + endsKm[i]) / (2 * totalKm) : 0.5;
  };
  const rawTotal = endsKm.reduce((acc, end, i) => {
    const segKm = end - (i === 0 ? 0 : endsKm[i - 1]);
    return (
      acc + segKm * avgPaceSPerKm * biasFor(input.strategy, midpointFrac(i))
    );
  }, 0);
  const norm = targetTimeS / rawTotal;

  let cumulative = 0;
  let firstHalfS = 0;
  const halfKm = totalKm / 2;

  const splits: RaceStrategySplit[] = endsKm.map((end, i) => {
    const start = i === 0 ? 0 : endsKm[i - 1];
    const segKm = end - start;
    const segPace =
      avgPaceSPerKm * biasFor(input.strategy, midpointFrac(i)) * norm;
    const segTime = segKm * segPace;

    // Accumulate exact halfway split across the crossing segment
    if (end <= halfKm) {
      firstHalfS += segTime;
    } else if (start < halfKm) {
      firstHalfS += (halfKm - start) * segPace;
    }

    cumulative += segTime;
    return {
      label: labels[i],
      distanceKm: end,
      segmentPaceS: Math.round(segPace),
      cumulativeS:
        i === n - 1 ? Math.round(targetTimeS) : Math.round(cumulative),
    };
  });

  const roundedFirstHalf = Math.round(firstHalfS);
  const roundedSecondHalf = Math.max(0, targetTimeS - roundedFirstHalf);
  const fueling = buildRaceFuelingPlan({
    totalKm,
    targetTimeS,
    unit: input.unit,
    splits,
  });

  return {
    distance: input.distance,
    distanceKm: totalKm,
    targetTimeS,
    avgPaceSPerKm: Math.round(avgPaceSPerKm),
    strategy: input.strategy,
    firstHalfS: roundedFirstHalf,
    secondHalfS: roundedSecondHalf,
    splits,
    fueling,
  };
}

function kmAtElapsedOnCurve(
  elapsedS: number,
  splits: readonly RaceStrategySplit[],
  totalKm: number,
  targetTimeS: number
): number {
  let prevKm = 0;
  let prevS = 0;
  for (const s of splits) {
    if (elapsedS <= s.cumulativeS) {
      const spanS = s.cumulativeS - prevS;
      const frac =
        spanS > 0 ? Math.max(0, Math.min(1, (elapsedS - prevS) / spanS)) : 0;
      return prevKm + (s.distanceKm - prevKm) * frac;
    }
    prevKm = s.distanceKm;
    prevS = s.cumulativeS;
  }
  return targetTimeS > 0 ? (totalKm * elapsedS) / targetTimeS : totalKm;
}

function buildRaceFuelingPlan(input: {
  totalKm: number;
  targetTimeS: number;
  unit: DistanceUnit;
  splits: readonly RaceStrategySplit[];
}): RaceFuelingPlan | null {
  const durationMin = input.targetTimeS / 60;
  const guidance = sessionFuelingLine(durationMin);
  if (!guidance || durationMin < FUELING_MIN_MINUTES) return null;

  const longRace = durationMin >= FUELING_LONG_MINUTES;
  const intervalMin = longRace ? 25 : 30;
  const unitFactor = input.unit === "mi" ? KM_PER_MILE : 1;
  const unitTag = distanceUnitLabel(input.unit);

  const checkpoints: FuelingCheckpoint[] = [];
  // Stop taking new gels ~15 min before the finish line
  for (let t = intervalMin; t <= durationMin - 15; t += intervalMin) {
    const elapsedS = Math.round(t * 60);
    const kmAtTime = kmAtElapsedOnCurve(
      elapsedS,
      input.splits,
      input.totalKm,
      input.targetTimeS
    );
    const distDisplay = (kmAtTime / unitFactor).toFixed(1);
    const index = checkpoints.length + 1;
    checkpoints.push({
      index,
      elapsedS,
      approxDistanceLabel: `~${distDisplay} ${unitTag}`,
      action: longRace
        ? "1 gel (~25–30 g carbs) + water"
        : "1 gel (~25 g carbs) + water",
    });
  }

  return {
    carbsPerHourLabel: longRace ? "60–90 g/hr" : "30–60 g/hr",
    gelsToPack: Math.max(1, checkpoints.length),
    fluidPerHourMl: "400–800 ml/hr",
    sodiumPerHourMg: "300–600 mg/hr",
    checkpoints,
    guidance,
  };
}

export { raceTimeLabel };
