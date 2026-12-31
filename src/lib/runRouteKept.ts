/**
 * The route a run is following, kept beside the run itself
 * (`runResumeStorage.ts`) so a run picked up after the app was closed still
 * has its line on the map. An imported or drawn route is nowhere else on the
 * phone once the page is gone.
 *
 * Written once, at Start: the run's own record is written every five
 * seconds and stays small. It goes with that record (`clearStoredRun`), and
 * answers only for the run it was kept for. The past run being raced is not
 * kept: a resumed run follows the route without the race.
 */
import type { GPSPoint } from "@/lib/gps";
import { readString, remove, writeJson } from "@/lib/localStore";
import { sampleRoute } from "@/lib/routeSegments";
import { runResumeRouteKey } from "@/lib/runResumeStorage";
import {
  MAX_COORDS,
  coordsToPoints,
  downsampleCoords,
  type SavedRouteSource,
} from "@/lib/savedRoutes";

export interface KeptRoute {
  points: GPSPoint[];
  source: SavedRouteSource;
}

export function keepRunRoute(
  uid: string,
  sessionId: string,
  route: KeptRoute | null
): void {
  const key = runResumeRouteKey(uid);
  if (!route || route.points.length < 2) {
    remove(key);
    return;
  }
  const sampled = sampleRoute(route.points, MAX_COORDS);
  writeJson(key, {
    sessionId,
    source: route.source,
    coords: downsampleCoords(sampled),
    segmentStarts: sampled.flatMap((point, index) =>
      point.breakBefore && index > 0 ? [index] : []
    ),
  });
}

const isNumbers = (value: unknown): value is number[] =>
  Array.isArray(value) && value.every((n) => Number.isFinite(n));

export function readRunRoute(uid: string, sessionId: string): KeptRoute | null {
  const raw = readString(runResumeRouteKey(uid));
  if (!raw) return null;
  try {
    const kept = JSON.parse(raw) as Record<string, unknown> | null;
    if (kept?.sessionId !== sessionId) return null;
    const { coords, segmentStarts, source } = kept;
    if (!isNumbers(coords) || coords.length < 4 || !isNumbers(segmentStarts))
      return null;
    if (source !== "gpx" && source !== "run" && source !== "planned")
      return null;
    return { points: coordsToPoints(coords, segmentStarts), source };
  } catch {
    return null;
  }
}
