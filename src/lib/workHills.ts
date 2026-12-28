/**
 * The hills in the part of a run that is judged (F3): how much a tempo's
 * work blocks climbed, and how far they came down overall, a km. The climb
 * is the run's own smoothed one (`climbBySegment`), the figure its elevation
 * gain is, so the two agree.
 */
import { climbBySegment, segmentMetres, type GPSPoint } from "./gps";

/** Metres a km over the stretch measured. */
export interface RunHills {
  climbPerKm: number;
  /** How much more it came down than it climbed: 0 for a loop, or a stretch
   *  that ends higher than it began. */
  dropPerKm: number;
}

/** The least that is read, metres: the least work a tempo is judged on
 *  (`workPaceSeconds`). */
const MIN_METERS = 400;

/**
 * The hills over `ranges`, stretches of the run by its distance in metres
 * (`useSessionPlayer.workRanges`), or over the whole run without them. Null
 * where the trace covers too little of them or carries no altitude: that is
 * not known, not flat.
 */
export function hillsOver(
  points: GPSPoint[] | null | undefined,
  ranges?: readonly (readonly [number, number])[] | null
): RunHills | null {
  if (!points || points.length < 2) return null;
  if (!points.some((point) => Number.isFinite(point.altitude))) return null;
  const { gain, loss } = climbBySegment(points);
  let at = 0;
  let meters = 0;
  let climb = 0;
  let drop = 0;
  for (let i = 1; i < points.length; i++) {
    const step = points[i].breakBefore
      ? 0
      : segmentMetres(points[i - 1], points[i]);
    const middle = at + step / 2;
    at += step;
    if (ranges && !ranges.some(([from, to]) => middle >= from && middle < to))
      continue;
    meters += step;
    climb += gain[i];
    drop += loss[i];
  }
  if (meters < MIN_METERS) return null;
  const km = meters / 1000;
  return { climbPerKm: climb / km, dropPerKm: Math.max(0, drop - climb) / km };
}
