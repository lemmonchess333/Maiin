/**
 * The pace calculator's sums, all of them the app's: the training bands from
 * a race (`runPaces.ts`), the other distances by Riegel's formula, and the
 * race-day splits (`raceStrategy.ts`).
 */
import type { DistanceUnit } from "@/lib/distanceUnits";
import {
  RACE_DISTANCE_PRESETS,
  buildRaceStrategy,
  type PacingStrategy,
  type RaceStrategyPlan,
} from "@/lib/raceStrategy";
import {
  benchmarkFromRaceTime,
  marathonDurabilityRange,
  paceTableFromFitness,
  parseRaceTimeToSeconds,
  predictedRaceTimesFromFitness,
  type PaceBand,
  type RaceDistanceKey,
} from "@/lib/runPaces";
import { formatClock } from "@/utils/formatters";
import { EXAMPLE } from "@/website/data/example";
import { stepped } from "@/website/tools/numbers";
import type { ToolAddress } from "@/website/tools/useToolState";

export const RACES = RACE_DISTANCE_PRESETS.map(({ id, label, km }) => ({
  value: id,
  label,
  km,
}));
const isRace = (text: string | null): text is RaceDistanceKey =>
  RACES.some((race) => race.value === text);

export interface PaceInputs {
  /** The race already run, and its time as typed. */
  race: RaceDistanceKey;
  time: string;
  unit: DistanceUnit;
  /** The race the splits are for, and how it is run. */
  next: RaceDistanceKey;
  pacing: PacingStrategy;
  /** A finish time typed for it, or null for the one predicted. */
  goal: string | null;
}

export const PACE_ADDRESS: ToolAddress<PaceInputs> = {
  example: {
    race: "10k",
    time: EXAMPLE.tenK,
    unit: "km",
    next: "half",
    pacing: "even",
    goal: null,
  },
  read(params) {
    const { example } = PACE_ADDRESS;
    const run = RACES.find((race) => params.get(race.value));
    const next = params.get("next");
    return {
      race: run?.value ?? example.race,
      time: (run && params.get(run.value)) || example.time,
      unit: params.get("per") === "mi" ? "mi" : "km",
      next: isRace(next) ? next : example.next,
      pacing: params.get("start") === "easier" ? "negative" : "even",
      goal: params.get("goal") || null,
    };
  },
  write({ race, time, unit, next, pacing, goal }) {
    return [
      `${race}=${plainTime(time)}`,
      unit === "mi" && "per=mi",
      next !== PACE_ADDRESS.example.next && `next=${next}`,
      pacing === "negative" && "start=easier",
      goal !== null && `goal=${plainTime(goal)}`,
    ]
      .filter(Boolean)
      .join("&");
  },
};

/** Only what a time is made of goes in an address. */
const plainTime = (text: string) =>
  text
    .trim()
    .replace(/[^\d:]+/g, ":")
    .slice(0, 8);

export interface PaceAnswer {
  easy: PaceBand;
  marathon: PaceBand;
  tempo: PaceBand;
  interval: PaceBand;
  /** Finish times in seconds, the race already run among them. */
  times: Record<RaceDistanceKey, number>;
  /** The marathon's slower end, where the app gives a range. */
  marathonSlowS: number | null;
}

export function paceAnswer(
  race: RaceDistanceKey,
  time: string
): PaceAnswer | { error: "format" | "implausible" } {
  const entry = benchmarkFromRaceTime(race, time);
  if ("error" in entry) return entry;
  const table = paceTableFromFitness(entry);
  const times = predictedRaceTimesFromFitness(entry);
  if (!table || !times) return { error: "implausible" };
  return {
    easy: table.easy,
    marathon: table.marathon,
    tempo: table.threshold,
    interval: table.interval,
    times,
    marathonSlowS: marathonDurabilityRange(entry)?.slowS ?? null,
  };
}

/** What is wrong with a typed race time, in words. */
export const TIME_PROBLEMS = {
  format: "Type it as minutes and seconds, 55:00, or with hours, 1:45:00.",
  implausible: "That time doesn’t fit the distance. Check the two together.",
} as const;

/** One press of minus or plus, by how long the race is. */
const STEP_S: Record<RaceDistanceKey, number> = {
  "5k": 10,
  "10k": 30,
  half: 60,
  marathon: 60,
};
/** "10 seconds", "1 minute" */
export const stepWords = (race: RaceDistanceKey) =>
  STEP_S[race] === 60 ? "1 minute" : `${String(STEP_S[race])} seconds`;

export function steppedTime(
  race: RaceDistanceKey,
  time: string,
  direction: -1 | 1
): string {
  const { minTimeS, maxTimeS, defaultTimeS } = presetFor(race);
  const now = parseRaceTimeToSeconds(time);
  return formatClock(
    now === null
      ? defaultTimeS
      : stepped(now, direction, STEP_S[race], minTimeS, maxTimeS)
  );
}

/** A race's limits and its usual time, as the app's own calculator has them. */
export const presetFor = (race: RaceDistanceKey) =>
  RACE_DISTANCE_PRESETS.find((p) => p.id === race) ?? RACE_DISTANCE_PRESETS[0];

/** The splits for a finish time, or null when it is not one the race-day
 *  sums cover. */
export function splitsFor(
  race: RaceDistanceKey,
  finishS: number | null,
  pacing: PacingStrategy,
  unit: DistanceUnit
): RaceStrategyPlan | null {
  const { minTimeS, maxTimeS } = presetFor(race);
  if (finishS === null || finishS < minTimeS || finishS > maxTimeS) return null;
  return buildRaceStrategy({
    distance: race,
    targetTimeS: finishS,
    strategy: pacing,
    unit,
  });
}
