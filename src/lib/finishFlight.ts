/**
 * Whether a run's finish opens on its flight: the camera flies the route
 * as the distance counts up, then pulls back over the whole of it
 * (`RunFlyoverModal`'s `finish`, `useFinishFlight`).
 *
 * It opens once for a run, straight from the run, and only where it can be
 * good. Everything else opens on the finish screen as it always has: a
 * treadmill run, a short one, no signal, Reduce Motion, a run come back to
 * later, and a finish reached with the phone in a pocket (from the Watch).
 */
import { haversine, type GPSPoint } from "@/lib/gps";
import { readSessionString, writeSessionString } from "@/lib/sessionStore";

/** Below this there is no journey to fly, metres. */
export const FINISH_FLIGHT_MIN_M = 1_000;
/** The finish screen opened this long after the run ended at most, ms: it
 *  follows the run, it does not greet someone reopening the app. */
export const FINISH_FLIGHT_FRESH_MS = 60_000;
/** The map has this long to be ready, ms. Then the finish is shown. */
export const FINISH_FLIGHT_WAIT_MS = 4_000;
/** The route left to fly, once its private parts are cut out, against the
 *  run's distance. Less, and the count would run ahead of the line. */
const ROUTE_LEFT_MIN = 0.6;

/** The last run flown, by its finish to the millisecond, so no other run,
 *  and no other account's, is taken for it. Gone with the visit: past
 *  `FINISH_FLIGHT_FRESH_MS` there is nothing left to remember. */
const FLOWN_KEY = "tropos:finishFlight";

export interface FinishFlightFacts {
  /** The run's finish, ms; none for a run that kept no finish time. */
  finishedAt: number | null | undefined;
  now: number;
  saved: boolean;
  /** Followed by GPS, outdoors. */
  outdoorGps: boolean;
  distanceM: number;
  isOnline: boolean;
  reducedMotion: boolean;
  /** The app is on the screen. */
  visible: boolean;
}

export function opensOnFlight(facts: FinishFlightFacts): boolean {
  const { finishedAt, now } = facts;
  return (
    typeof finishedAt === "number" &&
    now - finishedAt >= 0 &&
    now - finishedAt < FINISH_FLIGHT_FRESH_MS &&
    !facts.saved &&
    facts.outdoorGps &&
    facts.distanceM >= FINISH_FLIGHT_MIN_M &&
    facts.isOnline &&
    !facts.reducedMotion &&
    facts.visible &&
    readSessionString(FLOWN_KEY) !== String(finishedAt)
  );
}

/** Marks the run flown, so a reload or a step back does not fly it again. */
export function markFlown(finishedAt: number): void {
  writeSessionString(FLOWN_KEY, String(finishedAt));
}

/** Whether enough of the route is left to fly, once the private parts are
 *  cut out of it. */
export function routeCarriesFlight(
  points: Pick<GPSPoint, "lat" | "lon" | "breakBefore">[],
  distanceM: number
): boolean {
  let left = 0;
  for (let i = 1; i < points.length; i++) {
    if (points[i].breakBefore) continue;
    left += haversine(
      points[i - 1].lat,
      points[i - 1].lon,
      points[i].lat,
      points[i].lon
    );
  }
  return left > 0 && left >= distanceM * ROUTE_LEFT_MIN;
}
