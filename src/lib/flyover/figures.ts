/**
 * What the flight says of the run at the place it has got to. The screen
 * and the video say the same things, and both end on the run's own totals.
 */
import {
  distanceUnitLabel,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import type { FlyoverSample } from "@/lib/runFlyover";
import { distanceValue, elevationLabel, paceMinSec } from "@/lib/runLabels";
import {
  formatClock,
  formatDayMonthLong,
  formatDayMonthYearLong,
  formatTimeOfDay,
} from "@/utils/formatters";
import { setOffAt } from "./light";

/** The run as its own page has it: what the count lands on. */
export interface RunTotals {
  distanceM: number;
  avgPaceSecPerKm: number;
  /** Metres climbed; 0 for a run that does not say. */
  climbM: number;
  unit: DistanceUnit;
}

/** Where the flight has got to, and what of the run had been done by there. */
export type FlightPlace = Pick<
  FlyoverSample,
  "progress" | "distM" | "elapsedSec" | "climbShare" | "paceSecPerKm"
>;

export interface Figure {
  say: (at: FlightPlace) => string;
  label: string;
}

/** A pace over less road than this is a wobble of the phone's position. */
const PACE_FROM_M = 100;

/** Their pace over all of the run so far, and at its end the run's own. */
function averageSoFar(
  { avgPaceSecPerKm }: RunTotals,
  { progress, distM, elapsedSec }: FlightPlace
): number {
  if (progress >= 1) return avgPaceSecPerKm;
  return distM < PACE_FROM_M ? 0 : elapsedSec / (distM / 1000);
}

/** The figures under the distance. `pace` is their average so far, or how
 *  fast they were going there and then. */
export function flightFigures(
  run: RunTotals,
  pace: "average" | "now"
): Figure[] {
  const { avgPaceSecPerKm, climbM, unit } = run;
  const perUnit = paceUnitLabel(unit);
  return [
    {
      say: ({ elapsedSec }) => formatClock(Math.round(elapsedSec)),
      label: "time",
    },
    ...(avgPaceSecPerKm > 0
      ? [
          pace === "average"
            ? {
                say: (at: FlightPlace) =>
                  paceMinSec(averageSoFar(run, at), unit),
                label: perUnit,
              }
            : {
                say: (at: FlightPlace) => paceMinSec(at.paceSecPerKm, unit),
                label: `${perUnit} now`,
              },
        ]
      : []),
    ...(climbM >= 1
      ? [
          {
            say: ({ climbShare }: FlightPlace) =>
              elevationLabel(climbM * climbShare, unit),
            label: "up",
          },
        ]
      : []),
  ];
}

/** When it was run: the time alone for a run just finished, and its day too
 *  for one opened again. Null for a run that does not say. */
export function saidWhen(
  points: readonly { timestamp: number }[],
  justRun: boolean
): string | null {
  const at = setOffAt(points);
  if (!at) return null;
  const time = formatTimeOfDay(at);
  return justRun ? time : `${dayOf(at)}, ${time}`;
}

const dayOf = (at: Date) =>
  at.getFullYear() === new Date().getFullYear()
    ? formatDayMonthLong(at)
    : formatDayMonthYearLong(at);

/** The day alone, for a video anyone may be sent: when someone is out on
 *  their road is for them to say. */
export function saidDay(points: readonly { timestamp: number }[]) {
  const at = setOffAt(points);
  return at && dayOf(at);
}

/** Where the flight is, for someone who hears it: "2.3 km of 7.2 km, 11:38,
 *  21 m up". */
export function placeInWords(run: RunTotals, at: FlightPlace): string {
  const unit = distanceUnitLabel(run.unit);
  const distance = (metres: number) =>
    `${distanceValue(metres, run.unit)} ${unit}`;
  return [
    `${distance(at.distM)} of ${distance(run.distanceM)}`,
    formatClock(Math.round(at.elapsedSec)),
    ...(run.climbM >= 1
      ? [`${elevationLabel(run.climbM * at.climbShare, run.unit)} up`]
      : []),
  ].join(", ");
}
