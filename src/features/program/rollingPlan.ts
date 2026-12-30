/**
 * Run24 (3), deep dive D7: running plans with no race date. A rolling plan
 * keeps going on a four-week cycle (three weeks that build, one that steps
 * back; `isRollingStepBack`), climbs from where the runner is to its goal's
 * soft horizon (a long run, an easy run and a week's minutes), then holds
 * there and keeps rotating its quality sessions. The weeks are built by
 * `rollingRun` in `runScheduler.ts` with the race plan's own ladders,
 * placement and fits; this module is what each goal asks of them.
 *
 * The same rolling weeks run before a race block that the race is too far
 * away to fill (`raceBaseRolling`, `RACE_BLOCK_MAX_WEEKS`).
 *
 * Every number here is a Tropos heuristic in the RUN-EV-06 register: the
 * horizons sit at or under the race plans' own peaks for the distance (a
 * 5K plan's 8 km long run, a 10K's 12), and the rotations hold the session
 * library a race block holds (Run24 (5)): its families for the goal's
 * distance in turn, and a base week's light session.
 */

import type {
  RaceDistance,
  RoadRaceDistance,
  RollingGoal,
} from "./programTypes";
import { isUltraDistance } from "./runPlanTiming";
import type { DistanceUnit } from "@/lib/distanceUnits";
import { longRunDistanceLabel } from "@/lib/runLabels";

/** The goals a plan with no race date can have, kept in programTypes so the
 *  types file imports nothing of the engine's. */
export type { RollingGoal };

export const ROLLING_GOALS: readonly RollingGoal[] = [
  "keep_fit",
  "build_5k",
  "build_10k",
  "faster_5k",
];

/** Whether a stored value is one of the goals: a plan written by another
 *  build, or edited by hand, may hold anything. */
export function isRollingGoal(value: unknown): value is RollingGoal {
  return (
    typeof value === "string" &&
    (ROLLING_GOALS as readonly string[]).includes(value)
  );
}

/**
 * Eng1 call 18 (owner, 28 November 2026): the plan with no race date for a
 * race picked with no date, until a date is set: the race's distance, Build
 * to 5K or Build to 10K. A half, a marathon and an ultra build to 10K, the
 * longest goal there is: its 12 km long run is under every longer race's
 * own base (`RACE_BASE_LONG_KM`), so the race plan the date brings starts
 * at or above it. A Tropos decision.
 */
export function rollingGoalForRace(distance: string): RollingGoal {
  return distance === "5k" ? "build_5k" : "build_10k";
}

/** A3: the distance a goal builds a new runner's long run to, as a race of
 *  it does (`newRunnerLongRuns`); null for keep fit, which has none. */
export const ROLLING_GOAL_DISTANCE: Record<
  RollingGoal,
  RoadRaceDistance | null
> = {
  keep_fit: null,
  build_5k: "5k",
  build_10k: "10k",
  faster_5k: "5k",
};

/** Each goal's name, as setup, the run plan editor and Train say it. */
export const ROLLING_GOAL_NAMES: Record<RollingGoal, string> = {
  keep_fit: "Keep fit",
  build_5k: "Build to 5K",
  build_10k: "Build to 10K",
  faster_5k: "Get faster at 5K",
};

/** The longest long run a goal's own weeks reach, in the reader's unit. The
 *  figure and its unit are held together: on a narrow card "10" ended one
 *  line and "km" began the next. */
export const rollingLongestRun = (goal: RollingGoal, unit: DistanceUnit) =>
  longRunDistanceLabel(ROLLING_SPECS[goal].horizon.longKm, unit).replace(
    " ",
    "\u00a0"
  );

/** What a goal's weeks hold, in one line, from `ROLLING_SPECS`. */
export function rollingGoalLine(goal: RollingGoal, unit: DistanceUnit): string {
  switch (goal) {
    case "keep_fit":
      return "Starts from the running you do now, with one faster run a week.";
    case "build_5k":
      return `Up to a long run of ${rollingLongestRun(goal, unit)}, with light sessions and a short tempo.`;
    case "build_10k":
      return `Up to a long run of ${rollingLongestRun(goal, unit)}, with tempo and intervals in turn.`;
    case "faster_5k":
      return "Intervals, tempo and short reps in turn, and a time trial.";
  }
}

/** A quality slot in a rolling week (Run24 (5)): a session from the tempo or
 *  intervals ladders, in their families' turn; short reps at repetition
 *  pace (8 to 12 × 200 m); or a base week's light session, a fartlek or
 *  short hills in turn, where the week has a run besides the long run and
 *  the medium-long, and strides where it has not. */
export type RollingQuality = "tempo" | "intervals" | "reps" | "light";

/**
 * What a rolling run climbs to and then holds: its soft horizon. A runner
 * whose own week is already above it keeps their own (the generator takes
 * the larger), so a goal never cuts anyone's running.
 */
export interface RollingHorizon {
  /** The long run's top rung, km. */
  longKm: number;
  /** An ordinary easy run's top, minutes. */
  easyMinutes: number;
  /** The week's one medium-long easy run's top, minutes (RUN-EV-11). */
  mediumLongMinutes: number;
  /** The week's planned minutes, past which its easy runs give way, a tier
   *  at a time, never under 30. */
  weekMinutes: number;
}

/**
 * What a rolling run asks of the generator: its horizon, the quality it
 * rotates through its build weeks, the distance whose sessions it takes,
 * how far up each ladder that quality climbs, and whether it holds time
 * trials (Run24 (4)).
 */
export interface RollingSpec {
  horizon: RollingHorizon;
  /** The build weeks' quality, in turn. The opening week holds a light
   *  session, as a race block's base does, and a step-back week strides. */
  rotation: readonly RollingQuality[];
  /** The race distance whose session families the tempo and intervals take
   *  in turn (Run24 (5), `BUILD_FAMILIES`): the goal's, and a 10K's for a
   *  goal that names none (keep fit). */
  distance: RoadRaceDistance;
  /** The tempo ladder's top, work minutes, and the 1 km reps' top. */
  qualityPeak: { tempoWorkMinutes: number; intervalReps: number };
  /** A 3 km trial in the second week without a benchmark, then a 5 km
   *  about every five weeks, as a race block holds them. Keep fit's are easy
   *  runs that offer the trial, after that first one (B7). */
  timeTrials: boolean;
  /** The long run a runner with no starting point opens on, km. */
  startLongKm: number;
  /** Eng1 call 13: the plan's top rate, the most its long run climbs: a
   *  rung every this many build weeks (`ROLLING_WEEKS_PER_LONG_RUNG`). A
   *  week is held under it by the one climb rule (`climbFromDone`), a rung
   *  past the runs done after a done week, as a race block's is. */
  weeksPerLongRung: number;
}

/** How many build weeks a rolling long run takes per rung of the ladder,
 *  at most: two, so it climbs about 3 km a month, more slowly than a race
 *  block's rung a week, as a plan with no date has no reason to hurry.
 *  Every goal's top rate (`RollingSpec.weeksPerLongRung`, Eng1 call 13). */
export const ROLLING_WEEKS_PER_LONG_RUNG = 2;

/**
 * Each goal's run. Build to 5K climbs to a long run past the distance and
 * keeps its quality to light sessions and a short tempo; build to 10K
 * climbs to the 10K plan's 12 km peak; get faster at 5K holds a 10 km long
 * run and rotates intervals, a tempo and short reps, which is where a 5K's
 * speed comes from; keep fit holds a 10 km long run and an easy week with a
 * light tempo, a light session and short reps in turn, a 10K's sessions, a
 * regular runner's stopping a fifth over the running they started from (B7,
 * `keepFitHold.ts`).
 */
export const ROLLING_SPECS: Record<RollingGoal, RollingSpec> = {
  build_5k: {
    horizon: {
      longKm: 8,
      easyMinutes: 40,
      mediumLongMinutes: 40,
      weekMinutes: 150,
    },
    rotation: ["light", "light", "tempo"],
    distance: "5k",
    qualityPeak: { tempoWorkMinutes: 20, intervalReps: 4 },
    timeTrials: false,
    startLongKm: 6,
    weeksPerLongRung: ROLLING_WEEKS_PER_LONG_RUNG,
  },
  build_10k: {
    horizon: {
      longKm: 12,
      easyMinutes: 50,
      mediumLongMinutes: 60,
      weekMinutes: 240,
    },
    rotation: ["tempo", "light", "intervals"],
    distance: "10k",
    qualityPeak: { tempoWorkMinutes: 30, intervalReps: 5 },
    timeTrials: true,
    startLongKm: 6,
    weeksPerLongRung: ROLLING_WEEKS_PER_LONG_RUNG,
  },
  faster_5k: {
    horizon: {
      longKm: 10,
      easyMinutes: 50,
      mediumLongMinutes: 50,
      weekMinutes: 240,
    },
    rotation: ["intervals", "tempo", "reps"],
    distance: "5k",
    qualityPeak: { tempoWorkMinutes: 20, intervalReps: 6 },
    timeTrials: true,
    startLongKm: 6,
    weeksPerLongRung: ROLLING_WEEKS_PER_LONG_RUNG,
  },
  keep_fit: {
    horizon: {
      longKm: 10,
      easyMinutes: 40,
      mediumLongMinutes: 50,
      weekMinutes: 180,
    },
    rotation: ["tempo", "light", "reps"],
    distance: "10k",
    qualityPeak: { tempoWorkMinutes: 20, intervalReps: 4 },
    timeTrials: true,
    startLongKm: 6,
    weeksPerLongRung: ROLLING_WEEKS_PER_LONG_RUNG,
  },
};

/**
 * The long run the rolling base before a race block holds, by the race's
 * distance (Run24 (3), D9): the 5K and 10K plans' own peaks, and for a half
 * or a marathon a long run well short of the race (14 and 18 km), so the
 * months before a race far away build and keep a long run the block then
 * starts from, where a block opening at its base (10 and 14 km) held the
 * long run still for months.
 */
const RACE_BASE_LONG_KM: Record<RoadRaceDistance, number> = {
  "5k": 8,
  "10k": 12,
  half: 14,
  marathon: 18,
};

/**
 * The rolling base before a race block (Run24 (3), D9): keep fit's run,
 * held at the long run for the race's distance and with a medium-long for
 * a half or a marathon, its sessions the race's (Run24 (5)). Its horizon is
 * the block's opening: the block starts from it.
 */
export function raceBaseRolling(distance: RaceDistance): RollingSpec {
  // Run26 (2): the base before an ultra's block is the marathon's: the
  // block starts its time on feet from there.
  const road = isUltraDistance(distance) ? "marathon" : distance;
  const longer = road === "half" || road === "marathon";
  return {
    ...ROLLING_SPECS.keep_fit,
    distance: road,
    horizon: {
      longKm: RACE_BASE_LONG_KM[road],
      easyMinutes: 40,
      mediumLongMinutes: longer ? 50 : 40,
      weekMinutes: longer ? 240 : 180,
    },
  };
}

/** How many build weeks a rolling easy run takes per 10-minute tier: three,
 *  a tier a cycle. */
export const ROLLING_WEEKS_PER_EASY_TIER = 3;
