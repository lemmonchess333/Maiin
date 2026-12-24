/**
 * What in a run is worth slowing down for: its fastest kilometre, and its
 * highest point where there is a hill to stand on. Both are of this run and
 * no other, so neither claims a best.
 */
import { lapMetresFor, type DistanceUnit } from "@/lib/distanceUnits";
import type { FlyoverPoint } from "@/lib/runFlyover";

/** One whole lap of the reader's own unit, as the run's page lists it. */
export interface FlightSplit {
  /** Which lap, from 1. `Split` calls it a kilometre whatever its unit. */
  km: number;
  /** Seconds, moving. */
  time: number;
}

export interface FlightMoment {
  kind: "fastest" | "summit";
  /** Where along the run it is, metres: the middle of a lap. */
  distM: number;
}

/** A route this hilly, metres from its lowest point to its highest, has
 *  hills worth drawing and a top worth naming. */
export const HILLS_FROM_M = 60;

const LAPS_TO_COMPARE = 3;
/** Quicker than the run's average lap by this much, or it was an even run
 *  and no kilometre of it stands out. */
const FASTER_BY = 0.02;

/** The run's fastest whole lap, from the splits its page shows and never
 *  worked out again from the line flown: that has its private ends cut and
 *  fewer points, and would name a time the table does not. */
export function fastestLap(
  splits: readonly FlightSplit[] | undefined
): FlightSplit | null {
  const laps = (splits ?? []).filter((lap) => lap.time > 0);
  if (laps.length < LAPS_TO_COMPARE) return null;
  const average = laps.reduce((sum, lap) => sum + lap.time, 0) / laps.length;
  const best = laps.reduce((a, b) => (b.time < a.time ? b : a));
  return best.time <= average * (1 - FASTER_BY) ? best : null;
}

/** The opening and the landing are still moving out here: a third thing to
 *  look at would run into them. Shares of the run. */
const FROM_SHARE = 0.15;
const TO_SHARE = 0.88;

export const inTheMiddle = (distM: number, totalDistM: number) =>
  distM > totalDistM * FROM_SHARE && distM < totalDistM * TO_SHARE;

/** Height wanders by a few metres on a phone: smoothed over this much road,
 *  one stray reading is not a summit. */
const HEIGHT_OVER_M = 100;

/** How far along the run its highest point is, in the part of the flight
 *  that has room for it. Null for a run with no hill, or that tops out
 *  too near its start or finish. */
export function highestPoint(
  points: readonly Pick<FlyoverPoint, "distM" | "altitude">[],
  reliefM: number
): number | null {
  if (reliefM < HILLS_FROM_M) return null;
  const known = points.filter(
    (p): p is typeof p & { altitude: number } => p.altitude !== null
  );
  const totalDistM = points[points.length - 1].distM;
  let top = -Infinity;
  let at: number | null = null;
  let from = 0;
  let to = 0;
  let sum = 0;
  for (const p of known) {
    while (to < known.length && known[to].distM <= p.distM + HEIGHT_OVER_M / 2)
      sum += known[to++].altitude;
    while (known[from].distM < p.distM - HEIGHT_OVER_M / 2)
      sum -= known[from++].altitude;
    const height = sum / (to - from);
    if (height > top) {
      top = height;
      at = p.distM;
    }
  }
  return at !== null && inTheMiddle(at, totalDistM) ? at : null;
}

/** The run's moments, best first. */
export function momentsOf(
  track: { points: readonly FlyoverPoint[]; reliefM: number },
  splits: readonly FlightSplit[] | undefined,
  unit: DistanceUnit
): FlightMoment[] {
  const moments: FlightMoment[] = [];
  const fastest = fastestLap(splits);
  if (fastest)
    moments.push({
      kind: "fastest",
      distM: (fastest.km - 0.5) * lapMetresFor(unit),
    });
  const summit = highestPoint(track.points, track.reliefM);
  if (summit !== null) moments.push({ kind: "summit", distM: summit });
  return moments;
}
