import { haversine, movingClockMs, type GPSPoint } from "./gps";
import { lapMetresFor, type DistanceUnit } from "./distanceUnits";
import { splitRouteSegments } from "./routeSegments";

export interface FlyoverPoint {
  lat: number;
  lon: number;
  distM: number;
  elapsedSec: number;
  altitude: number | null;
  paceSecPerKm: number;
  /** The point on its run's moving clock (`movingClockMs`), ms: what the
   *  ghost (`runGhost.ts`) is raced by. */
  clockMs: number;
  /** How much of the route's climbing was done by here, 0 to 1. */
  climbShare: number;
  breakBefore?: boolean;
}

export interface FlyoverTrack {
  points: FlyoverPoint[];
  totalDistM: number;
  totalDurationSec: number;
  hasAltitude: boolean;
  /** Lowest point to highest, metres; 0 with no altitude. */
  reliefM: number;
}

export interface FlyoverSample {
  progress: number;
  lat: number;
  lon: number;
  distM: number;
  elapsedSec: number;
  paceSecPerKm: number;
  altitude: number | null;
  /** The run's moving clock at this place, ms (`movingClockMs`). */
  clockMs: number;
  /** How much of the route's climbing was done by here, 0 to 1. */
  climbShare: number;
}

const MIN_PACE_SEC_PER_KM = 150; // 2:30 /km
const MAX_PACE_SEC_PER_KM = 1200; // 20:00 /km
const PACE_WINDOW_METRES = 100;

/**
 * The route with no jump in it where it crosses the 180th meridian: past
 * there its longitudes go on, 180.01 and not -179.99. Taken as they come,
 * the runner went the long way round the world for one step, and the line
 * was cut into two and a half million pieces to follow them.
 */
export function acrossTheDateLine<T extends { lon: number }>(points: T[]): T[] {
  let turns = 0;
  const unwound = points.map((p, i) => {
    if (i > 0) {
      const step = p.lon - points[i - 1].lon;
      if (step > 180) turns -= 360;
      else if (step < -180) turns += 360;
    }
    return turns === 0 ? p : { ...p, lon: p.lon + turns };
  });
  return unwound.some((p, i) => p !== points[i]) ? unwound : points;
}

/** Whole completed laps (km or miles) at distance `distM`. */
export function completedLapsAt(distM: number, unit: DistanceUnit): number {
  const lap = lapMetresFor(unit);
  return lap > 0 ? Math.floor(distM / lap) : 0;
}

/**
 * Precompute a distance-indexed 3D flyover track from raw GPS fixes.
 *
 * - Normalizes elapsed timestamps onto `totalDurationSec` (when given) so the
 *   ticking clock lands cleanly on the run's saved duration.
 * - Normalizes distance onto `totalDistanceM` (when given) the same way: the
 *   route is flown with its private ends cut off, and a 5 km run must still
 *   land on 5.00, not on what is left of the line.
 * - Smooths local pace over a ~100 m window.
 * - Returns `null` for routes with fewer than 2 points or under 15 m.
 */
export function buildFlyoverTrack(
  raw: GPSPoint[],
  totalDurationSec?: number,
  fallbackAvgPaceSecPerKm?: number,
  totalDistanceM?: number
): FlyoverTrack | null {
  if (!raw || raw.length < 2) return null;
  const points = acrossTheDateLine(raw);

  const dists: number[] = [0];
  let totalDistM = 0;
  let hasAltitude = points[0].altitude != null;
  const climbs: number[] = [0];
  let climbM = 0;
  let low = Infinity;
  let high = -Infinity;
  for (const { altitude } of points) {
    if (altitude == null) continue;
    low = Math.min(low, altitude);
    high = Math.max(high, altitude);
  }

  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const prev = points[i - 1];
    if (!p.breakBefore) {
      totalDistM += haversine(prev.lat, prev.lon, p.lat, p.lon);
    }
    dists.push(totalDistM);
    if (p.altitude != null && prev.altitude != null)
      climbM += Math.max(0, p.altitude - prev.altitude);
    climbs.push(climbM);
    if (p.altitude != null) hasAltitude = true;
  }

  if (totalDistM < 15) return null;

  if (totalDistanceM && totalDistanceM > 0) {
    const scale = totalDistanceM / totalDistM;
    for (let i = 0; i < dists.length; i++) dists[i] *= scale;
    totalDistM = totalDistanceM;
  }

  const firstTs = points[0].timestamp;
  const lastTs = points[points.length - 1].timestamp;
  const rawSpanSec =
    Number.isFinite(firstTs) && Number.isFinite(lastTs) && lastTs > firstTs
      ? (lastTs - firstTs) / 1000
      : 0;
  const effectiveDuration =
    totalDurationSec && totalDurationSec > 0
      ? totalDurationSec
      : rawSpanSec > 0
        ? rawSpanSec
        : (totalDistM / 1000) * (fallbackAvgPaceSecPerKm || 360);

  const avgPace =
    fallbackAvgPaceSecPerKm && fallbackAvgPaceSecPerKm > 0
      ? fallbackAvgPaceSecPerKm
      : (effectiveDuration / totalDistM) * 1000;

  const elapsed: number[] = points.map((p, i) => {
    if (rawSpanSec > 0 && Number.isFinite(p.timestamp)) {
      const frac = Math.max(
        0,
        Math.min(1, (p.timestamp - firstTs) / (lastTs - firstTs))
      );
      return frac * effectiveDuration;
    }
    return (dists[i] / totalDistM) * effectiveDuration;
  });

  // Smoothed local pace at each vertex.
  const paces: number[] = new Array(points.length);

  for (let i = 0; i < points.length; i++) {
    // Pace window centered on i
    let back = i;
    while (back > 0 && dists[i] - dists[back] < PACE_WINDOW_METRES / 2) back--;
    let fwd = i;
    while (
      fwd < points.length - 1 &&
      dists[fwd] - dists[i] < PACE_WINDOW_METRES / 2
    ) {
      fwd++;
    }
    const winDist = dists[fwd] - dists[back];
    const winSec = elapsed[fwd] - elapsed[back];
    const localPace =
      winDist >= 25 && winSec > 0 ? (winSec / winDist) * 1000 : avgPace;
    paces[i] = Math.max(
      MIN_PACE_SEC_PER_KM,
      Math.min(MAX_PACE_SEC_PER_KM, localPace)
    );
  }

  const flyoverPoints: FlyoverPoint[] = points.map((p, i) => ({
    lat: p.lat,
    lon: p.lon,
    distM: dists[i],
    elapsedSec: elapsed[i],
    altitude: p.altitude ?? null,
    paceSecPerKm: paces[i],
    clockMs: movingClockMs(p),
    climbShare:
      climbM > 0
        ? climbs[i] / climbM
        : totalDistM > 0
          ? dists[i] / totalDistM
          : 0,
    breakBefore: p.breakBefore,
  }));

  return {
    points: flyoverPoints,
    totalDistM,
    totalDurationSec: effectiveDuration,
    hasAltitude,
    reliefM: high > low ? high - low : 0,
  };
}

/** The stretch of the track `distM` falls in: the vertex before it, and how
 *  far on to the next one it is. */
function stretchAt(track: FlyoverTrack, distM: number) {
  const pts = track.points;
  // Binary search for largest index with distM <= the target.
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].distM <= distM) lo = mid;
    else hi = mid - 1;
  }
  const a = pts[lo];
  const b = pts[Math.min(pts.length - 1, lo + 1)];
  const segDist = b.distM - a.distM;
  const t =
    segDist > 0 && !b.breakBefore
      ? Math.max(0, Math.min(1, (distM - a.distM) / segDist))
      : 0;
  return { lo, a, b, t };
}

/** The place `distM` along the track, held to its two ends. */
function locate(
  track: FlyoverTrack,
  distM: number
): { lat: number; lon: number } {
  const { a, b, t } = stretchAt(track, distM);
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}

/**
 * Sample the flyover track at normalized distance progress `p ∈ [0, 1]`.
 * Builds smooth interpolated position and live metrics.
 */
export function sampleFlyover(
  track: FlyoverTrack,
  rawProgress: number
): FlyoverSample {
  const progress = Math.max(0, Math.min(1, rawProgress));
  const targetDist = progress * track.totalDistM;

  const { a, b, t } = stretchAt(track, targetDist);

  const lat = a.lat + (b.lat - a.lat) * t;
  const lon = a.lon + (b.lon - a.lon) * t;
  const distM = a.distM + (b.distM - a.distM) * t;
  const elapsedSec = a.elapsedSec + (b.elapsedSec - a.elapsedSec) * t;
  const paceSecPerKm = a.paceSecPerKm + (b.paceSecPerKm - a.paceSecPerKm) * t;
  const altitude =
    a.altitude != null && b.altitude != null
      ? a.altitude + (b.altitude - a.altitude) * t
      : (a.altitude ?? b.altitude);
  const clockMs = a.clockMs + (b.clockMs - a.clockMs) * t;
  const climbShare = a.climbShare + (b.climbShare - a.climbShare) * t;

  return {
    progress,
    lat,
    lon,
    distM,
    elapsedSec,
    paceSecPerKm,
    altitude,
    clockMs,
    climbShare,
  };
}

/** The line up to `progress` as GeoJSON coordinates, one list to each
 *  stretch between breaks. The flight draws its own line
 *  (`flyover/ribbonLayer.ts`); this is for a phone that cannot. */
export function trailTo(
  track: FlyoverTrack,
  progress: number
): [number, number][][] {
  const distM = Math.max(0, Math.min(1, progress)) * track.totalDistM;
  const { lo } = stretchAt(track, distM);
  const { lat, lon } = locate(track, distM);
  const run = [...track.points.slice(0, lo + 1), { lat, lon }];
  return splitRouteSegments<{
    lat: number;
    lon: number;
    breakBefore?: boolean;
  }>(run)
    .map((stretch) => stretch.map((p): [number, number] => [p.lon, p.lat]))
    .filter((stretch) => stretch.length > 1);
}

/** The distance's size on the flight and in its video, against the display
 *  register. Four characters and the unit fit a 320 px screen at 1
 *  ("9.77 km"). A longer count takes the size its last value needs from
 *  the start, so it never changes size as it goes. */
export function flightFigureScale(finalText: string): number {
  return finalText.length <= 4 ? 1 : finalText.length === 5 ? 0.84 : 0.7;
}
