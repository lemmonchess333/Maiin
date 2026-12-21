import {
  bearing as gpsBearing,
  haversine,
  movingClockMs,
  type GPSPoint,
} from "./gps";
import { lapMetresFor, type DistanceUnit } from "./distanceUnits";

export interface FlyoverPoint {
  lat: number;
  lon: number;
  distM: number;
  elapsedSec: number;
  altitude: number | null;
  paceSecPerKm: number;
  bearing: number;
  /** The point on its run's moving clock (`movingClockMs`), ms: what the
   *  ghost (`runGhost.ts`) is raced by. */
  clockMs: number;
  breakBefore?: boolean;
}

export interface FlyoverTrack {
  points: FlyoverPoint[];
  totalDistM: number;
  totalDurationSec: number;
  hasAltitude: boolean;
  bounds: [[number, number], [number, number]];
  /** Cinematic default flyover length in ms at 1x speed. */
  defaultDurationMs: number;
  /** 3D tilted chase zoom calibrated to total route length. */
  chaseZoom: number;
}

export interface FlyoverSample {
  progress: number;
  lat: number;
  lon: number;
  distM: number;
  elapsedSec: number;
  paceSecPerKm: number;
  altitude: number | null;
  bearing: number;
  /** The run's moving clock at this place, ms (`movingClockMs`). */
  clockMs: number;
  /** Multi-line GeoJSON coordinates covered up to `progress` (interpolated tip). */
  trailLines: [number, number][][];
}

const MIN_PACE_SEC_PER_KM = 150; // 2:30 /km
const MAX_PACE_SEC_PER_KM = 1200; // 20:00 /km
const PACE_WINDOW_METRES = 100;
const BEARING_LOOKAHEAD_METRES = 55;

/** Shortest signed angle delta from `a` to `b` in [-180, 180]. */
export function shortestAngleDelta(a: number, b: number): number {
  return ((((b - a) % 360) + 540) % 360) - 180;
}

/** Circularly interpolate between two compass bearings in degrees [0, 360). */
export function lerpAngleDeg(a: number, b: number, t: number): number {
  const delta = shortestAngleDelta(a, b);
  return (((a + delta * t) % 360) + 360) % 360;
}

/** Frame-rate independent exponential bearing smoothing for 3D camera yaw. */
export function smoothBearing(
  currentDeg: number,
  targetDeg: number,
  dtSec: number,
  responsiveness = 4.2
): number {
  const alpha = 1 - Math.exp(-Math.max(0, dtSec) * responsiveness);
  return lerpAngleDeg(currentDeg, targetDeg, alpha);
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
 * - Smooths local pace over a ~100 m window and forward heading over a ~55 m
 *   look-ahead chord so the 3D camera glides around corners without snapping.
 * - Returns `null` for routes with fewer than 2 points or under 15 m.
 */
export function buildFlyoverTrack(
  points: GPSPoint[],
  totalDurationSec?: number,
  fallbackAvgPaceSecPerKm?: number
): FlyoverTrack | null {
  if (!points || points.length < 2) return null;

  const dists: number[] = [0];
  let totalDistM = 0;
  let minLon = points[0].lon;
  let maxLon = points[0].lon;
  let minLat = points[0].lat;
  let maxLat = points[0].lat;
  let hasAltitude = points[0].altitude != null;

  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const prev = points[i - 1];
    if (!p.breakBefore) {
      totalDistM += haversine(prev.lat, prev.lon, p.lat, p.lon);
    }
    dists.push(totalDistM);
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.altitude != null) hasAltitude = true;
  }

  if (totalDistM < 15) return null;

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

  // Compute smoothed local pace and look-ahead forward bearing per vertex.
  const rawBearings: number[] = new Array(points.length);
  const paces: number[] = new Array(points.length);
  let lastValidBearing = 0;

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

    // Look-ahead bearing for smooth 3D camera drone anticipation
    let ahead = i;
    while (
      ahead < points.length - 1 &&
      dists[ahead] - dists[i] < BEARING_LOOKAHEAD_METRES
    ) {
      ahead++;
    }
    let anchor = i;
    if (ahead === i && i > 0) {
      anchor = i - 1;
    }
    if (
      ahead !== anchor &&
      haversine(
        points[anchor].lat,
        points[anchor].lon,
        points[ahead].lat,
        points[ahead].lon
      ) > 2
    ) {
      lastValidBearing = gpsBearing(
        points[anchor].lat,
        points[anchor].lon,
        points[ahead].lat,
        points[ahead].lon
      );
    }
    rawBearings[i] = lastValidBearing;
  }

  // Light forward circular smoothing pass over bearings to eliminate GPS jitter.
  const bearings: number[] = [rawBearings[0]];
  for (let i = 1; i < rawBearings.length; i++) {
    bearings.push(lerpAngleDeg(bearings[i - 1], rawBearings[i], 0.35));
  }

  const flyoverPoints: FlyoverPoint[] = points.map((p, i) => ({
    lat: p.lat,
    lon: p.lon,
    distM: dists[i],
    elapsedSec: elapsed[i],
    altitude: p.altitude ?? null,
    paceSecPerKm: paces[i],
    bearing: bearings[i],
    clockMs: movingClockMs(p),
    breakBefore: p.breakBefore,
  }));

  const km = totalDistM / 1000;
  const defaultDurationMs = Math.round(
    Math.max(10_000, Math.min(22_000, 9_000 + km * 650))
  );
  const chaseZoom = km <= 3 ? 16.2 : km <= 10 ? 15.6 : km <= 21 ? 15.1 : 14.7;

  return {
    points: flyoverPoints,
    totalDistM,
    totalDurationSec: effectiveDuration,
    hasAltitude,
    bounds: [
      [minLon, minLat],
      [maxLon, maxLat],
    ],
    defaultDurationMs,
    chaseZoom,
  };
}

/**
 * Sample the flyover track at normalized distance progress `p ∈ [0, 1]`.
 * Builds smooth interpolated position, live metrics, bearing, and covered trail.
 */
export function sampleFlyover(
  track: FlyoverTrack,
  rawProgress: number
): FlyoverSample {
  const progress = Math.max(0, Math.min(1, rawProgress));
  const targetDist = progress * track.totalDistM;
  const pts = track.points;

  // Binary search for largest index with distM <= targetDist.
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid].distM <= targetDist) lo = mid;
    else hi = mid - 1;
  }

  const a = pts[lo];
  const b = pts[Math.min(pts.length - 1, lo + 1)];
  const segDist = b.distM - a.distM;
  const t =
    segDist > 0 && !b.breakBefore
      ? Math.max(0, Math.min(1, (targetDist - a.distM) / segDist))
      : 0;

  const lat = a.lat + (b.lat - a.lat) * t;
  const lon = a.lon + (b.lon - a.lon) * t;
  const distM = a.distM + (b.distM - a.distM) * t;
  const elapsedSec = a.elapsedSec + (b.elapsedSec - a.elapsedSec) * t;
  const paceSecPerKm = a.paceSecPerKm + (b.paceSecPerKm - a.paceSecPerKm) * t;
  const altitude =
    a.altitude != null && b.altitude != null
      ? a.altitude + (b.altitude - a.altitude) * t
      : (a.altitude ?? b.altitude);
  const bearing = lerpAngleDeg(a.bearing, b.bearing, t);
  const clockMs = a.clockMs + (b.clockMs - a.clockMs) * t;

  // Build covered MultiLineString stretches ending at the interpolated tip.
  const trailLines: [number, number][][] = [];
  let currentLine: [number, number][] = [[pts[0].lon, pts[0].lat]];
  for (let i = 1; i <= lo; i++) {
    if (pts[i].breakBefore) {
      if (currentLine.length > 1) trailLines.push(currentLine);
      currentLine = [[pts[i].lon, pts[i].lat]];
    } else {
      currentLine.push([pts[i].lon, pts[i].lat]);
    }
  }
  const tip: [number, number] = [lon, lat];
  const prevTip = currentLine[currentLine.length - 1];
  if (prevTip[0] !== tip[0] || prevTip[1] !== tip[1]) {
    currentLine.push(tip);
  }
  if (currentLine.length > 1) trailLines.push(currentLine);

  return {
    progress,
    lat,
    lon,
    distM,
    elapsedSec,
    paceSecPerKm,
    altitude,
    bearing,
    clockMs,
    trailLines,
  };
}
