/**
 * The pace calculator's sums, all of them the app's: the training bands from
 * a race (`runPaces.ts`) and the other distances by Riegel's formula. The
 * race-day splits are in `splits.ts`.
 */
import { paceIn, type DistanceUnit } from "@/lib/distanceUnits";
import type { PacingStrategy, RaceDistancePreset } from "@/lib/raceStrategy";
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

/** `RACE_DISTANCE_PRESETS`: its module brings the whole race day with it,
 *  which this page fetches with the splits; `paceSums.test.ts` holds the
 *  two together. */
export const RACES: readonly (Omit<RaceDistancePreset, "id"> & {
  value: RaceDistanceKey;
})[] = [
  {
    value: "5k",
    label: "5K",
    km: 5,
    defaultTimeS: 25 * 60,
    minTimeS: 13 * 60,
    maxTimeS: 75 * 60,
  },
  {
    value: "10k",
    label: "10K",
    km: 10,
    defaultTimeS: 52 * 60,
    minTimeS: 27 * 60,
    maxTimeS: 150 * 60,
  },
  {
    value: "half",
    label: "Half",
    km: 21.0975,
    defaultTimeS: 115 * 60,
    minTimeS: 60 * 60,
    maxTimeS: 270 * 60,
  },
  {
    value: "marathon",
    label: "Marathon",
    km: 42.195,
    defaultTimeS: 240 * 60,
    minTimeS: 125 * 60,
    maxTimeS: 480 * 60,
  },
];
export const RACE_NAMES = {
  "5k": "5K",
  "10k": "10K",
  half: "half marathon",
  marathon: "marathon",
} as const;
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
  RACES.find((r) => r.value === race) ?? RACES[0];

/** "5:30", for a pace held in seconds a kilometre. */
export const pace = (sPerKm: number, unit: DistanceUnit) =>
  formatClock(paceIn(sPerKm, unit));
