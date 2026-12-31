/**
 * Live ghost racing during a run (Run32 step 2).
 *
 * Step 1 (`runGhost.ts`) races a saved run against an earlier run on the
 * same route in Replay and the 3D flyover. Step 2 brings that same ghost
 * onto the live run:
 * - Before Start, standing within `ROUTE_ENDS_METRES` (150 m) of a route
 *   you have run at least twice (`nearbyRouteGhosts`, Apple Watch's Race
 *   Route rule, call 1), or arriving from RunDetail's "Run this route
 *   again" (`followRouteGhost`), offers "Race your best" with a switch to
 *   "Last time" when those are different runs (call 2).
 * - During the run (`createLiveGhost`), projects the live GPS fix forward
 *   along the ghost's line (a forward-biased window prevents out-and-back
 *   or loop routes from snapping to the return leg), compares your moving
 *   elapsed time against the ghost's moving clock at that point on its
 *   line, and yields both the gap in seconds and the ghost's live position
 *   on the map.
 * - Nothing new is stored (call 5 / What is stored).
 * - Racing live is Pro (owner, 31 December 2026): a free account is told so
 *   in one line where the offer stands (`LiveGhostHint`), and always starts
 *   its run. The ghost in Replay and the flyover after a run stays free. The
 *   ghost is chosen at Start, so Pro ending during a run takes nothing away
 *   from that run.
 *
 * Pure: no Firebase, no React.
 */
import { haversine, movingClockMs } from "./gps";
import { compareRunOrder } from "./runPlacings";
import {
  ROUTE_CORRIDOR_METRES,
  ROUTE_ENDS_METRES,
  gapWords,
  isRouteRun,
  pointAtClock,
  routeSeconds,
  sameRouteAs,
  type GhostChoice,
  type RouteRun,
} from "./runGhost";
import { formatClock, formatDuration } from "@/utils/formatters";

/** Within this many seconds of the ghost, read as level rather than flickering
 *  between "1 s ahead" and "1 s behind" on GPS jitter. */
export const LIVE_GHOST_EVEN_S = 2;

/** Minimum past runs on a route before it is offered automatically at the
 *  start (call 1 — Apple Watch's Race Route rule). */
export const AUTO_GHOST_MIN_RUNS = 2;

/** How many recent runs a free account's familiar routes are found in. Each
 *  is read with its whole trace, often over a phone network at the start of
 *  a run, and all it buys them is one line. */
export const FREE_ROUTE_RUNS = 12;

/** Where the free account's line leads. */
export const LIVE_GHOST_UPGRADE_PATH = "/upgrade?from=live_ghost";

/** Forward / backward search margins (metres) around the runner's current
 *  progress along the ghost's line so out-and-back and overlapping loops
 *  follow the route in order instead of jumping to the return leg. */
const WINDOW_BACK_M = 120;
const WINDOW_AHEAD_M = 600;

/** A route with a ghost ready to race before Start. */
export interface NearbyRouteGhost {
  /** Stable identifier for the route group (the best run's id). */
  id: string;
  /** How many times this route has been run so far. */
  times: number;
  /** Representative route distance (metres, from the best run). */
  distance: number;
  /** Fastest past run on this route (tie -> earliest, `compareRunOrder`). */
  best: RouteRun;
  /** Most recent past run on this route. */
  last: RouteRun;
  /** Distance from the runner's current position to the route's start (m). */
  startDistanceM: number;
}

function buildGroup(
  members: readonly RouteRun[],
  here: { lat: number; lon: number } | null
): NearbyRouteGhost {
  const ordered = [...members].sort(compareRunOrder);
  const best = ordered.reduce((lead, other) =>
    routeSeconds(other) < routeSeconds(lead) ? other : lead
  );
  const last = ordered[ordered.length - 1];
  const start = last.points[0];
  return {
    id: best.id,
    times: ordered.length,
    distance: best.distance,
    best,
    last,
    startDistanceM: here
      ? haversine(here.lat, here.lon, start.lat, start.lon)
      : 0,
  };
}

/**
 * Routes starting near `here` (within `ROUTE_ENDS_METRES`) that you have
 * run at least twice (`AUTO_GHOST_MIN_RUNS`, call 1). Ordered by most
 * recently run so the route you usually run from this start appears first.
 */
export function nearbyRouteGhosts(
  here: { lat: number; lon: number },
  runs: readonly RouteRun[]
): NearbyRouteGhost[] {
  const candidates = runs
    .filter((run) => {
      if (!isRouteRun(run)) return false;
      const start = run.points[0];
      return (
        haversine(here.lat, here.lon, start.lat, start.lon) <= ROUTE_ENDS_METRES
      );
    })
    .sort(compareRunOrder);

  // Cluster candidates into routes using Step 1's exact same-route predicate.
  const groups: {
    matcher: (other: RouteRun) => boolean;
    members: RouteRun[];
  }[] = [];
  for (const run of candidates) {
    const existing = groups.find((g) => g.matcher(run));
    if (existing) {
      existing.members.push(run);
    } else {
      groups.push({ matcher: sameRouteAs(run), members: [run] });
    }
  }

  return groups
    .filter((g) => g.members.length >= AUTO_GHOST_MIN_RUNS)
    .map((g) => buildGroup(g.members, here))
    .sort((a, b) => compareRunOrder(b.last, a.last));
}

/**
 * Ghost group for a run explicitly opened via RunDetail's "Run this route
 * again": includes `target` plus every earlier/other run on the same route,
 * defaulting to your best across all runs of that route (call 2). Even a
 * route run once so far is raceable because the runner asked to re-run it.
 */
export function followRouteGhost(
  target: RouteRun,
  others: readonly RouteRun[]
): NearbyRouteGhost | null {
  if (!isRouteRun(target)) return null;
  const same = sameRouteAs(target);
  const byId = new Map<string, RouteRun>([[target.id, target]]);
  for (const other of others) {
    if (other.id === target.id || !isRouteRun(other)) continue;
    if (same(other)) byId.set(other.id, other);
  }
  return buildGroup([...byId.values()], null);
}

/** Whether the ghost choice between best and last means two distinct runs. */
export function canChooseLiveGhost(route: NearbyRouteGhost): boolean {
  return route.best.id !== route.last.id;
}

/** The run selected by `choice`, defaulting to best (call 2). */
export function liveGhostRun(
  route: NearbyRouteGhost,
  choice: GhostChoice
): RouteRun {
  return choice === "last" ? route.last : route.best;
}

/* ───────────────────────── Live tracker ───────────────────────── */

interface LiveLine {
  lat0: number;
  lon0: number;
  mPerLat: number;
  mPerLon: number;
  xs: number[];
  ys: number[];
  cum: number[];
  joined: boolean[];
  time: number[];
  length: number;
  clock0: number;
  clockEnd: number;
  scale: number;
  durationSec: number;
}

function buildLiveLine(ghost: RouteRun): LiveLine {
  const first = ghost.points[0];
  const lat0 = first.lat;
  const lon0 = first.lon;
  const mPerLat = 110_540;
  const mPerLon = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const xs: number[] = [];
  const ys: number[] = [];
  const cum: number[] = [];
  const joined: boolean[] = [];
  let length = 0;

  ghost.points.forEach((p, i) => {
    const x = (p.lon - lon0) * mPerLon;
    const y = (p.lat - lat0) * mPerLat;
    const linked = i > 0 && !p.breakBefore;
    if (linked) length += Math.hypot(x - xs[i - 1], y - ys[i - 1]);
    xs.push(x);
    ys.push(y);
    cum.push(length);
    joined.push(linked);
  });

  const clock0 = movingClockMs(ghost.points[0]);
  const clockEnd = movingClockMs(ghost.points[ghost.points.length - 1]);
  const durationSec = routeSeconds(ghost);
  const span = (clockEnd - clock0) / 1000;
  const scale = span > 0 ? durationSec / span : 1;
  const time: number[] = [];
  for (const p of ghost.points) {
    const t = ((movingClockMs(p) - clock0) / 1000) * scale;
    time.push(Math.max(t, time.length > 0 ? time[time.length - 1] : 0));
  }

  return {
    lat0,
    lon0,
    mPerLat,
    mPerLon,
    xs,
    ys,
    cum,
    joined,
    time,
    length,
    clock0,
    clockEnd,
    scale,
    durationSec,
  };
}

function firstAtLeast(values: readonly number[], value: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function timeAtDistance(line: LiveLine, d: number): number {
  const n = line.cum.length;
  if (d <= 0) return 0;
  if (d >= line.length) return line.time[n - 1];
  const i = Math.max(1, firstAtLeast(line.cum, d));
  const span = line.cum[i] - line.cum[i - 1];
  const t = span > 0 ? (d - line.cum[i - 1]) / span : 1;
  return line.time[i - 1] + (line.time[i] - line.time[i - 1]) * t;
}

function nearestOnLine(
  line: LiveLine,
  x: number,
  y: number,
  from: number,
  to: number
): { off: number; along: number } {
  let off = Infinity;
  let along = Math.max(0, from);
  const n = line.xs.length;
  const start = Math.max(1, firstAtLeast(line.cum, from));
  for (let j = start; j < n; j++) {
    if (line.cum[j - 1] > to) break;
    if (!line.joined[j]) continue;
    const ax = line.xs[j - 1];
    const ay = line.ys[j - 1];
    const dx = line.xs[j] - ax;
    const dy = line.ys[j] - ay;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 > 0
        ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2))
        : 0;
    const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
    if (d < off) {
      off = d;
      along = line.cum[j - 1] + t * Math.sqrt(len2);
    }
  }
  return { off, along };
}

/** Live ghost state at one moment during a run. */
export interface LiveGhostSnapshot {
  /** Whether the runner is within `ROUTE_CORRIDOR_METRES` of the ghost's line. */
  onRoute: boolean;
  /** Seconds behind the ghost (positive) or ahead of it (negative) at the
   *  runner's current place along the route. Null when off-route or before
   *  the first GPS fix. */
  gapSec: number | null;
  /** Runner's matched distance along the ghost's line, metres. */
  coveredMeters: number;
  /** Where the ghost is right now at `elapsedSec`, for the faded map dot. */
  ghostPoint: { lat: number; lon: number } | null;
}

/** Stateful monotonic tracker for racing `ghost` live. */
export interface LiveGhostTracker {
  ghost: RouteRun;
  evaluate(
    point: { lat: number; lon: number } | null,
    elapsedSec: number
  ): LiveGhostSnapshot;
  reset(): void;
}

/**
 * Create a live tracker for `ghost` (returns null if `ghost` cannot be raced).
 */
export function createLiveGhost(ghost: RouteRun): LiveGhostTracker | null {
  if (!isRouteRun(ghost)) return null;
  const line = buildLiveLine(ghost);
  if (line.length <= 0) return null;

  let progress = 0;
  let locked = false;

  const ghostPosAt = (
    elapsedSec: number
  ): { lat: number; lon: number } | null => {
    const clamped = Math.max(0, Math.min(line.durationSec, elapsedSec));
    const clockMs = Math.min(
      line.clockEnd,
      line.clock0 + (clamped / line.scale) * 1000
    );
    return pointAtClock(ghost.points, clockMs);
  };

  return {
    ghost,
    evaluate(point, elapsedSec) {
      const t = Math.max(0, elapsedSec);
      const ghostPoint = ghostPosAt(t);
      if (!point) {
        return {
          onRoute: false,
          gapSec: null,
          coveredMeters: progress,
          ghostPoint,
        };
      }
      const x = (point.lon - line.lon0) * line.mPerLon;
      const y = (point.lat - line.lat0) * line.mPerLat;

      let match = nearestOnLine(
        line,
        x,
        y,
        Math.max(0, progress - WINDOW_BACK_M),
        Math.min(line.length, progress + WINDOW_AHEAD_M)
      );

      if (match.off > ROUTE_CORRIDOR_METRES) {
        // Before the first lock, allow locking anywhere on the route (e.g.
        // starting 100 m past the old start). Once locked, only re-lock ahead
        // of `progress - WINDOW_BACK_M` so an out-and-back return leg cannot
        // jump backward to the start.
        const fallback = nearestOnLine(
          line,
          x,
          y,
          locked ? Math.max(0, progress - WINDOW_BACK_M) : 0,
          line.length
        );
        if (fallback.off <= ROUTE_CORRIDOR_METRES) {
          match = fallback;
        }
      }

      if (match.off > ROUTE_CORRIDOR_METRES) {
        return {
          onRoute: false,
          gapSec: null,
          coveredMeters: progress,
          ghostPoint,
        };
      }

      locked = true;
      progress = match.along;
      const ghostTime = timeAtDistance(line, match.along);
      return {
        onRoute: true,
        gapSec: t - ghostTime,
        coveredMeters: match.along,
        ghostPoint,
      };
    },
    reset() {
      progress = 0;
      locked = false;
    },
  };
}

/* ───────────────────────── Labels ───────────────────────── */

/** Short HUD label on the live run screen: "12 s ahead", "1 min 4 s behind",
 *  or "Level". Matches Step 1's `formatDuration` phrasing. */
export function liveGhostShortLabel(gapSec: number): string {
  const seconds = Math.round(gapSec);
  if (Math.abs(seconds) <= LIVE_GHOST_EVEN_S) return "Level";
  const figure = formatDuration(Math.abs(seconds), { seconds: true });
  return seconds < 0 ? `${figure} ahead` : `${figure} behind`;
}

/** Accessible full label on the live run screen: "12 s ahead of your best",
 *  "1 min 4 s behind last time", or "Level with your best". */
export function liveGhostAriaLabel(
  gapSec: number,
  choice: GhostChoice
): string {
  const seconds = Math.round(gapSec);
  if (Math.abs(seconds) <= LIVE_GHOST_EVEN_S) {
    return `Level with ${choice === "last" ? "last time" : "your best"}`;
  }
  return gapWords(seconds, choice);
}

/** Compact Watch readout (<= 24 chars so it fits cleanly on a 40 mm watch):
 *  "12 s ahead", "1:04 behind", or "Level". */
export function liveGhostWatchLabel(gapSec: number): {
  label: string;
  ahead: boolean | null;
} {
  const seconds = Math.round(gapSec);
  if (Math.abs(seconds) <= LIVE_GHOST_EVEN_S) {
    return { label: "Level", ahead: null };
  }
  const abs = Math.abs(seconds);
  const figure = abs < 60 ? `${abs} s` : formatClock(abs);
  return seconds < 0
    ? { label: `${figure} ahead`, ahead: true }
    : { label: `${figure} behind`, ahead: false };
}
