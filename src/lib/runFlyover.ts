import {
  bearing as gpsBearing,
  haversine,
  movingClockMs,
  type GPSPoint,
} from "./gps";
import { lapMetresFor, type DistanceUnit } from "./distanceUnits";
import { splitRouteSegments } from "./routeSegments";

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
  /** How much of the route's climbing was done by here, 0 to 1. */
  climbShare: number;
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
 * - Smooths local pace over a ~100 m window and forward heading over a ~55 m
 *   look-ahead chord so the 3D camera glides around corners without snapping.
 * - Returns `null` for routes with fewer than 2 points or under 15 m.
 */
export function buildFlyoverTrack(
  points: GPSPoint[],
  totalDurationSec?: number,
  fallbackAvgPaceSecPerKm?: number,
  totalDistanceM?: number
): FlyoverTrack | null {
  if (!points || points.length < 2) return null;

  const dists: number[] = [0];
  let totalDistM = 0;
  let minLon = points[0].lon;
  let maxLon = points[0].lon;
  let minLat = points[0].lat;
  let maxLat = points[0].lat;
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
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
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
    climbShare:
      climbM > 0
        ? climbs[i] / climbM
        : totalDistM > 0
          ? dists[i] / totalDistM
          : 0,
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
    reliefM: high > low ? high - low : 0,
    bounds: [
      [minLon, minLat],
      [maxLon, maxLat],
    ],
    defaultDurationMs,
    chaseZoom,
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
 * Builds smooth interpolated position, live metrics and bearing.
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
  const bearing = lerpAngleDeg(a.bearing, b.bearing, t);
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
    bearing,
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

/** Where the chase camera looks, and which way, at one moment. */
export interface FlyoverCamera {
  lat: number;
  lon: number;
  /** Degrees, unwrapped: it may pass 360, so two moments always turn the
   *  short way between them. */
  bearing: number;
}

const CAMERA_STEPS = 240;
/** The zoom the camera's windows were tuned at; further out, it looks
 *  proportionally further ahead. */
const CAMERA_BASE_ZOOM = 15.6;

/**
 * The chase camera's whole path, worked out before the flight. The runner
 * is on the GPS line; the camera is on a calmer one: it looks a little
 * ahead of the runner at the average of the road around them, and turns
 * with the shape of the next half kilometre rather than with each corner.
 * A camera that turned with the line itself swung at every street.
 */
export function buildFlyoverCamera(
  track: FlyoverTrack
): (progress: number) => FlyoverCamera {
  const reach = 2 ** (CAMERA_BASE_ZOOM - track.chaseZoom);
  const total = track.totalDistM;
  const at = (distM: number) => locate(track, distM);
  const around = (distM: number, spread: number) => {
    let lat = 0;
    let lon = 0;
    const n = 6;
    for (let k = -n; k <= n; k++) {
      const p = at(distM + (k / n) * spread);
      lat += p.lat;
      lon += p.lon;
    }
    return { lat: lat / (2 * n + 1), lon: lon / (2 * n + 1) };
  };

  const raw: number[] = [];
  for (let i = 0; i <= CAMERA_STEPS; i++) {
    const d = (i / CAMERA_STEPS) * total;
    const back = around(d - 260 * reach, 200 * reach);
    const ahead = around(d + 520 * reach, 200 * reach);
    const still = haversine(back.lat, back.lon, ahead.lat, ahead.lon) < 5;
    const before = raw[i - 1];
    const heading = still
      ? (before ?? track.points[0].bearing)
      : gpsBearing(back.lat, back.lon, ahead.lat, ahead.lon);
    raw.push(
      before === undefined
        ? heading
        : before + shortestAngleDelta(before, heading)
    );
  }
  const window = Math.max(
    3,
    Math.round(((640 * reach) / total) * CAMERA_STEPS)
  );
  const calm = raw.map((_, i) => {
    let sum = 0;
    for (let k = -window; k <= window; k++)
      sum += raw[Math.max(0, Math.min(raw.length - 1, i + k))];
    return sum / (2 * window + 1);
  });

  return (progress) => {
    const p = Math.max(0, Math.min(1, progress));
    const step = p * CAMERA_STEPS;
    const i = Math.min(CAMERA_STEPS - 1, Math.floor(step));
    const look = around(p * total + 60 * reach, 150 * reach);
    return {
      ...look,
      bearing: calm[i] + (calm[i + 1] - calm[i]) * (step - i),
    };
  };
}

/** The flight's time against how far along the run it is. */
export interface FlightTiming {
  /** From the start of the run to its end, ms. */
  durationMs: number;
  /** How far along the run it is `ms` into the flight, 0 to 1. */
  progressAt(ms: number): number;
  /** When it is that far along. */
  msAt(progress: number): number;
}

/** The first and last parts of the run are where the flight picks up speed
 *  and slows down, and what of its cruising speed it starts and ends with.
 *  Never nought, or it would never arrive. */
const EASED_SHARE = 0.08;
const EASED_FROM = 0.25;

/** Leaves and arrives gently, and cruises between at the speed that would
 *  fly the whole run in `cruiseMs`. */
export function flightTiming(cruiseMs: number): FlightTiming {
  // Speed grows with distance covered, so distance grows as an exponential
  // of time: worked out rather than stepped, a frame at any moment is the
  // same frame however many came before it.
  const grows = (1 - EASED_FROM) / EASED_SHARE;
  const eased = Math.log(1 / EASED_FROM) / grows;
  const whole = 2 * eased + (1 - 2 * EASED_SHARE);
  const leaving = (time: number) =>
    (EASED_FROM * (Math.exp(grows * time) - 1)) / grows;
  const leavingAt = (share: number) =>
    Math.log(1 + (grows * share) / EASED_FROM) / grows;
  return {
    durationMs: whole * cruiseMs,
    progressAt(ms) {
      const time = Math.max(0, Math.min(whole, ms / cruiseMs));
      if (time < eased) return leaving(time);
      if (time > whole - eased) return 1 - leaving(whole - time);
      return EASED_SHARE + time - eased;
    },
    msAt(progress) {
      const share = Math.max(0, Math.min(1, progress));
      if (share < EASED_SHARE) return leavingAt(share) * cruiseMs;
      if (share > 1 - EASED_SHARE)
        return (whole - leavingAt(1 - share)) * cruiseMs;
      return (eased + share - EASED_SHARE) * cruiseMs;
    },
  };
}

/** The distance's size on the flight and in its video, against the display
 *  register. Four characters and the unit fit a 320 px screen at 1
 *  ("9.77 km"). A longer count takes the size its last value needs from
 *  the start, so it never changes size as it goes. */
export function flightFigureScale(finalText: string): number {
  return finalText.length <= 4 ? 1 : finalText.length === 5 ? 0.84 : 0.7;
}

/** How long the flight that opens a run's finish lasts, ms: short enough to
 *  watch every time. The one opened from the map takes its own time
 *  (`defaultDurationMs`). */
export function finishFlightMs(totalDistM: number): number {
  return Math.round(
    Math.max(6_500, Math.min(10_500, 6_000 + (totalDistM / 1000) * 350))
  );
}
