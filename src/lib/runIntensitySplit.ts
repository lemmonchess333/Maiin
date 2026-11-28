/**
 * How a runner's minutes split between easy and hard, measured from the
 * runs themselves, and nothing said about it (owner, 28 November: no
 * verdict of any kind). It replaces the 80/20 card, which counted a run's
 * whole time as hard or easy by its type, warm-up and cool-down included,
 * and judged the split against one fixed share: the running handoff says
 * never hard-code 80/20, and the card called the app's own three-run week
 * "high" (the 28 November audit, Appendix D).
 *
 * Each run is measured by its heart rate where the readings covered at
 * least half of it (`ZONE_COVERAGE_MIN`), the zones `hrZones.ts` draws:
 * minutes in zones 1 to 3 (Recovery, Easy, Steady: under 80% of max heart
 * rate) are easy, zones 4 and 5 (Comfortably hard, Hard) are hard. A run
 * without such readings is measured by its kilometres against the
 * runner's tempo pace (`paceTableFromFitness`'s threshold band): a
 * kilometre at tempo pace or faster, the slow end of the band or
 * quicker, is hard, matching zones 4 and 5, and a quick easy run stays
 * easy (owner, 28 November). A run with neither is left out and counted,
 * so the card can say so.
 *
 * Pure: no React, no Firestore, no clock.
 */
import { ZONE_COVERAGE_MIN } from "./hrZones";
import { isVolumeEligible } from "./runStatsEligibility";

export interface IntensitySplitRun {
  distance: number;
  duration: number;
  isInvalid?: boolean;
  savedAnyway?: boolean;
  heartRate?: { coverage: number; zoneSeconds: readonly number[] };
  /** Each whole kilometre's time, seconds (`SavedRun.kmSplitSeconds`). */
  kmSplitSeconds?: readonly number[];
}

export interface IntensitySplit {
  easySeconds: number;
  hardSeconds: number;
  /** Runs measured by heart rate or pace. */
  measuredRuns: number;
  /** Runs that count toward distance but had neither to measure by. */
  unmeasuredRuns: number;
}

/** The zones counted as easy: 1 to 3, by index into `zoneSeconds`. */
const EASY_ZONES = 3;

function byHeartRate(
  run: IntensitySplitRun
): { easy: number; hard: number } | null {
  const hr = run.heartRate;
  if (!hr || !(hr.coverage >= ZONE_COVERAGE_MIN)) return null;
  if (hr.zoneSeconds.length !== 5) return null;
  let easy = 0;
  let hard = 0;
  hr.zoneSeconds.forEach((seconds, zone) => {
    if (!(seconds > 0)) return;
    if (zone < EASY_ZONES) easy += seconds;
    else hard += seconds;
  });
  return easy + hard > 0 ? { easy, hard } : null;
}

function byPace(
  run: IntensitySplitRun,
  tempoSlowestPace: number | null
): { easy: number; hard: number } | null {
  if (!(tempoSlowestPace !== null && tempoSlowestPace > 0)) return null;
  let easy = 0;
  let hard = 0;
  for (const seconds of run.kmSplitSeconds ?? []) {
    if (!(seconds > 0)) continue;
    if (seconds <= tempoSlowestPace) hard += seconds;
    else easy += seconds;
  }
  return easy + hard > 0 ? { easy, hard } : null;
}

/**
 * The easy and hard seconds across `runs` that count toward distance.
 * `tempoSlowestPace` is the slow end of the runner's tempo (threshold)
 * band, seconds a kilometre, or null when Tropos has no benchmark for them.
 */
export function runIntensitySplit(
  runs: readonly IntensitySplitRun[],
  { tempoSlowestPace }: { tempoSlowestPace: number | null }
): IntensitySplit {
  const split: IntensitySplit = {
    easySeconds: 0,
    hardSeconds: 0,
    measuredRuns: 0,
    unmeasuredRuns: 0,
  };
  for (const run of runs) {
    if (!isVolumeEligible(run)) continue;
    const measured = byHeartRate(run) ?? byPace(run, tempoSlowestPace);
    if (!measured) {
      split.unmeasuredRuns += 1;
      continue;
    }
    split.easySeconds += measured.easy;
    split.hardSeconds += measured.hard;
    split.measuredRuns += 1;
  }
  return split;
}
