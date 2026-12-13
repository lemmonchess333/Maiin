/**
 * What the Lifting and Running pages' week-by-week cards say, as words and
 * numbers (`TrainingWeeksCard` draws them).
 *
 * Kept out of the page so the wording can be tested: the tile this card
 * replaced read "1 total runs" for every runner in their first week, and
 * a count read as English is the kind of thing that only stays fixed when
 * something checks it.
 */
import type { SummaryBin } from "./periodSummary";
import {
  distanceIn,
  distanceUnitLabel,
  type DistanceUnit,
} from "./distanceUnits";
import { abbreviateK, formatDistance, formatVolume } from "@/utils/formatters";
import { liftUnitLabel, liftVolumeIn, type LiftUnit } from "./liftLoad";
import { T5_BARS_MIN_COUNT } from "./dataConfidence";
import { chartWaitLine } from "./historyReadings";

export interface TrainingFigure {
  value: string;
  /** The words under the number: "kg lifted", "runs". */
  label: string;
}

/** A bar's measure, in words, and its sessions. */
export interface BinReading {
  amount: (bin: SummaryBin) => number;
  describe: (value: number) => string;
  /** The bin's sessions of this sport. */
  count: (bin: SummaryBin) => number;
  countText: (bin: SummaryBin) => string;
  /** What stands where the chart would, until there is enough to draw:
   *  the page's shared rule for a bar chart (`dataConfidence` T5), counted
   *  down from the sessions the range has. */
  chartCaveat: (logged: number) => string;
}

/** "1 run", "3 runs", "0 runs". */
export function countOf(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

const noun = (n: number, one: string, many: string) => (n === 1 ? one : many);

/**
 * Time on the move as a figure: "12h 5m", "45m", "123h". A clock
 * ("45:12", "12h 05m") reads as one run's time and wraps in a third of a
 * phone's width; past a hundred hours the minutes are noise.
 */
export function totalTimeLabel(seconds: number): string {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h >= 100) return `${h}h`;
  // eslint-disable-next-line tropos/unit-treatment -- a compact figure for a third of a phone's width, documented above, as formatVolume's "1.5k" is
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function liftingFigures({
  volumeKg,
  sessions,
  sets,
  unit,
}: {
  volumeKg: number;
  sessions: number;
  sets: number;
  unit: LiftUnit;
}): TrainingFigure[] {
  return [
    {
      value: formatVolume(volumeKg, unit).value,
      label: `${liftUnitLabel(unit)} lifted`,
    },
    { value: String(sessions), label: noun(sessions, "session", "sessions") },
    { value: String(sets), label: noun(sets, "set", "sets") },
  ];
}

export function runningFigures({
  distanceM,
  runs,
  seconds,
  unit,
}: {
  distanceM: number;
  runs: number;
  seconds: number;
  unit: DistanceUnit;
}): TrainingFigure[] {
  return [
    {
      value: formatDistance(distanceIn(distanceM, unit)),
      label: `${distanceUnitLabel(unit)} run`,
    },
    { value: String(runs), label: noun(runs, "run", "runs") },
    { value: totalTimeLabel(seconds), label: "time" },
  ];
}

/** The volume bars in the lifter's unit (Lift18), as `runningBins` reads
 *  distance in the runner's. */
export function liftingBins(unit: LiftUnit): BinReading {
  return {
    amount: (bin) => liftVolumeIn(bin.volumeKg, unit),
    describe: (value) => `${abbreviateK(value)} ${liftUnitLabel(unit)}`,
    count: (bin) => bin.lifts,
    countText: (bin) => countOf(bin.lifts, "session", "sessions"),
    chartCaveat: (logged) =>
      chartWaitLine(logged, T5_BARS_MIN_COUNT, {
        one: "lift",
        many: "lifts",
      }) ?? "",
  };
}

/** The distance bars in the reader's unit: a mile-preferring runner reads
 *  miles on the bars, the average and the reading alike. */
export function runningBins(unit: DistanceUnit): BinReading {
  return {
    amount: (bin) => distanceIn(bin.distanceM, unit),
    describe: (value) => `${value.toFixed(1)} ${distanceUnitLabel(unit)}`,
    count: (bin) => bin.runs,
    countText: (bin) => countOf(bin.runs, "run", "runs"),
    chartCaveat: (logged) =>
      chartWaitLine(logged, T5_BARS_MIN_COUNT, { one: "run", many: "runs" }) ??
      "",
  };
}
