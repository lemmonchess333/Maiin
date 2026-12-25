/**
 * What in a run is worth naming as it is flown: its fastest kilometre and
 * its highest point, which the flight slows for, the time of each lap, and
 * the posts along it. All of it is of this run and no other, so none of it
 * claims a best.
 */
import { lapMetresFor, type DistanceUnit } from "@/lib/distanceUnits";
import type { FlyoverPoint } from "@/lib/runFlyover";
import { elevationLabel, paceMinSec } from "@/lib/runLabels";

/** One whole lap of the reader's own unit, as the run's page lists it. */
export interface FlightSplit {
  /** Which lap, from 1. `Split` calls it a kilometre whatever its unit. */
  km: number;
  /** Seconds a kilometre, moving, which is what the page's table says. */
  paceSeconds: number;
}

/** What the flight says at the moment it is said: "Fastest km 4:41". */
export interface FlightCaption {
  kind: "fastest" | "summit" | "lap";
  label: string;
  figure: string;
}

export interface FlightMoment {
  kind: "fastest" | "summit";
  /** Where along the run it is, metres: the middle of a lap. */
  distM: number;
  caption: FlightCaption;
}

/** A part of the run, metres along it. */
export interface Stretch {
  fromM: number;
  toM: number;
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
  const laps = (splits ?? []).filter((lap) => lap.paceSeconds > 0);
  if (laps.length < LAPS_TO_COMPARE) return null;
  const average =
    laps.reduce((sum, lap) => sum + lap.paceSeconds, 0) / laps.length;
  const best = laps.reduce((a, b) => (b.paceSeconds < a.paceSeconds ? b : a));
  return best.paceSeconds <= average * (1 - FASTER_BY) ? best : null;
}

/**
 * Where a lap is on the flight, by what the flight counts there. With private
 * ends cut off, the count is stretched over the road that is left, so gold
 * can lie a couple of hundred metres from the road it was run on. The posts,
 * the timeline and the words are stretched with it, and all say the same;
 * nothing in the route says how much of it was cut, or from which end.
 */
export function lapStretch({ km }: FlightSplit, unit: DistanceUnit): Stretch {
  const lapM = lapMetresFor(unit);
  return { fromM: (km - 1) * lapM, toM: km * lapM };
}

/** What each whole lap says as it is passed, by its place in the run: its
 *  own time, and of the fastest, that it is. Nothing for a lap with no
 *  time. */
export function captionsFor(
  splits: readonly FlightSplit[] | undefined,
  unit: DistanceUnit
): (FlightCaption | undefined)[] {
  const best = fastestLap(splits);
  const lap = unit === "mi" ? "mile" : "km";
  const captions: (FlightCaption | undefined)[] = [];
  for (const split of splits ?? []) {
    const fastest = split.km === best?.km;
    captions[split.km - 1] =
      split.paceSeconds > 0
        ? {
            kind: fastest ? "fastest" : "lap",
            label: fastest
              ? `Fastest ${lap}`
              : `${lap[0].toUpperCase()}${lap.slice(1)} ${split.km}`,
            figure: paceMinSec(split.paceSeconds, unit),
          }
        : undefined;
  }
  return captions;
}

/** The opening and the landing are still moving out here: a third thing to
 *  look at would run into them. Shares of the run. */
const FROM_SHARE = 0.15;
const TO_SHARE = 0.88;

export const inTheMiddle = (distM: number, totalDistM: number) =>
  distM > totalDistM * FROM_SHARE && distM < totalDistM * TO_SHARE;

type Heights = readonly Pick<FlyoverPoint, "distM" | "altitude">[];
interface Height {
  distM: number;
  altitude: number;
}

/** The run's heights, each the average of `overM` metres of road about it:
 *  a phone's wander by a few metres, and one stray reading is not a hill.
 *  Without the points that have none. */
export function smoothHeights(points: Heights, overM: number): Height[] {
  const known = points.filter((p): p is Height => p.altitude !== null);
  let from = 0;
  let to = 0;
  let sum = 0;
  return known.map(({ distM }) => {
    while (to < known.length && known[to].distM <= distM + overM / 2)
      sum += known[to++].altitude;
    while (known[from].distM < distM - overM / 2) sum -= known[from++].altitude;
    return { distM, altitude: sum / (to - from) };
  });
}

/** The run's highest point, in the part of the flight that has room for it.
 *  Null for a run with no hill, or that tops out too near its start or
 *  finish. */
export function highestPoint(points: Heights, reliefM: number): Height | null {
  if (reliefM < HILLS_FROM_M) return null;
  const heights = smoothHeights(points, 100);
  if (heights.length === 0) return null;
  const top = heights.reduce((a, b) => (b.altitude > a.altitude ? b : a));
  return inTheMiddle(top.distM, points[points.length - 1].distM) ? top : null;
}

/** The run's moments, best first. */
export function momentsOf(
  track: { points: readonly FlyoverPoint[]; reliefM: number },
  splits: readonly FlightSplit[] | undefined,
  unit: DistanceUnit
): FlightMoment[] {
  const moments: FlightMoment[] = [];
  const fastest = fastestLap(splits);
  const said = fastest && captionsFor(splits, unit)[fastest.km - 1];
  if (fastest && said) {
    const { fromM, toM } = lapStretch(fastest, unit);
    moments.push({ kind: "fastest", distM: (fromM + toM) / 2, caption: said });
  }
  const summit = highestPoint(track.points, track.reliefM);
  if (summit)
    moments.push({
      kind: "summit",
      distM: summit.distM,
      caption: {
        kind: "summit",
        label: "Highest point",
        figure: elevationLabel(Math.round(summit.altitude), unit),
      },
    });
  return moments;
}

/** A numbered post beside the road. */
export interface FlightPost {
  distM: number;
  text: string;
  /** The fastest kilometre ends here. */
  best: boolean;
  /** It is still there once the flight rests over the whole route. */
  rests: boolean;
}

const MOST_POSTS = 12;
/** With the whole route in one picture, as few as give its scale. */
const MOST_AT_REST = 5;
const STEPS = [1, 2, 5, 10, 20, 50, 100];

/** A post at every lap, or at every second, fifth or tenth of them: more
 *  than a dozen is a fence. The fastest kilometre always has its own, and
 *  those a lap either side of it make room. They stand where the count says
 *  that distance, so the two always agree. */
export function postsFor(
  totalDistM: number,
  unit: DistanceUnit,
  fastest: Stretch | null
): FlightPost[] {
  const lapM = lapMetresFor(unit);
  // A run of 5.00 km is a few centimetres short of it as often as not.
  const laps = Math.floor((totalDistM + 1) / lapM);
  const every = STEPS.find((n) => laps / n < MOST_POSTS + 1) ?? laps;
  const best = fastest && Math.round(fastest.toM / lapM);
  const standing = Array.from(
    { length: Math.floor(laps / every) },
    (_, i) => (i + 1) * every
  );
  if (best && best <= laps && !standing.includes(best)) {
    standing.push(best);
    standing.sort((a, b) => a - b);
  }
  const numbered = standing.filter(
    (lap) => lap === best || every === 1 || !best || Math.abs(lap - best) > 1
  );
  const atRest = (n: number) =>
    numbered.filter((lap) => lap === best || lap % n === 0);
  const resting =
    STEPS.map(atRest).find((some) => some.length <= MOST_AT_REST) ?? [];
  return numbered.map((lap) => ({
    distM: Math.min(totalDistM, lap * lapM),
    text: String(lap),
    best: lap === best,
    rests: resting.includes(lap),
  }));
}
