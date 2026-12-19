/**
 * The ghost (Run32): your own past run on the same route, raced again in
 * Replay and the 3D flyover on a run's page.
 *
 * Step 1 of the lock. A past run is on the same route when (call 1):
 * - it starts within `ROUTE_ENDS_METRES` of where this run started and
 *   ends within as much of where it ended;
 * - its distance is within a tenth of this run's (`ROUTE_DISTANCE_SHARE`,
 *   of the shorter of the two, so the rule reads the same both ways);
 * - its line stays close to this one throughout, in the same order, and
 *   this one's to it (`followsLine`): no more than `ROUTE_OFF_LINE_SHARE`
 *   of either run off the other's line, and no stretch off it longer than
 *   `ROUTE_LONGEST_OFF_METRES`. The ends are left to the first rule, since
 *   two starts up to 150 m apart may be reached from different sides.
 *   "In the same order" is what tells a loop from the same loop run the
 *   other way: each point of one run is looked for on the other only a
 *   little ahead of where the last one was found.
 * A run started from "Run this route again" is one by the same rules: the
 * saved run keeps nothing that says it followed a route, so its line is
 * what makes it one.
 *
 * The runs compared are the ones that started before this one
 * (`compareRunOrder`, as the run placings rank), the runner's own (call 4:
 * the reader asks only for the signed-in account's runs), counted where
 * pace counts (`isPaceEligible`: outdoor GPS, not saved despite invalid
 * figures) and with a trace of `MIN_ROUTE_POINTS` or more points that keep
 * their times. A route has a ghost once it has two runs: this one and one
 * before it.
 *
 * The ghost is your best time on the route by default and last time on
 * request (call 2). A route's time is the run's moving time (`duration`,
 * the run's Time), as its pace and splits are; of two the same, the one
 * run first is the best, as the placings keep it.
 *
 * Nothing new is stored. A saved run keeps up to 500 points of its trace
 * with their times (`KEPT_ROUTE_POINTS`), and the two runs are compared on
 * that (`ghostRace`): each trace's moving clock (`movingClockMs`), scaled
 * so it ends on the run's saved time, against the share of its own line
 * covered. The ghost is drawn on this run's line where this run was when
 * it had covered the share the ghost had covered at the same moment, so
 * the dot is always on the line drawn; the gap is how many seconds apart
 * the two were at the same share of the route, so at the finish it is the
 * difference of the two times.
 *
 * Pure: no Firebase, no React.
 */
import { haversine, movingClockMs, type GPSPoint } from "./gps";
import { compareRunOrder } from "./runPlacings";
import { isPaceEligible } from "./runStatsEligibility";
import type { SavedRun } from "./savedRuns";
import { formatDuration } from "@/utils/formatters";
import { ordinal } from "@/features/league/leagueRules";

/** How near the start and the finish of two runs must be, metres. A
 *  Tropos heuristic: a first fix is often 20 to 50 m out, and a runner
 *  starts the clock at the door one day and at the gate the next. */
export const ROUTE_ENDS_METRES = 150;

/** How far apart two runs' distances may be: a tenth of the shorter. */
export const ROUTE_DISTANCE_SHARE = 0.1;

/** How far a point of one run may be from the other's line and still be on
 *  it, metres: GPS wander on each, and the corners a kept trace of 500
 *  points cuts on a long run (about 30 m on a marathon's). */
export const ROUTE_CORRIDOR_METRES = 60;

/** The most of a run that may be off the other's line, as a share of the
 *  part compared: a fix or two thrown wide under trees or tall buildings. */
export const ROUTE_OFF_LINE_SHARE = 0.05;

/** The longest stretch of one run that may be off the other's line,
 *  metres. Longer is a different way round. */
export const ROUTE_LONGEST_OFF_METRES = 250;

/** The fewest kept points a run needs to be compared or raced. */
export const MIN_ROUTE_POINTS = 10;

/** A saved run as the ghost reads it: what orders it, times it and counts
 *  it, and the trace it kept. */
export type RouteRun = Pick<
  SavedRun,
  | "id"
  | "completedAt"
  | "startedAt"
  | "distance"
  | "duration"
  | "avgPace"
  | "activityType"
  | "place"
  | "isInvalid"
  | "savedAnyway"
> & { points: readonly GPSPoint[] };

/** Which past run is the ghost: your best time on the route, or the run
 *  before this one there. */
export type GhostChoice = "best" | "last";

/** The distances a run on the same route as one of `metres` can have:
 *  within `ROUTE_DISTANCE_SHARE` of the shorter of the two. */
export function routeDistanceBand(metres: number): {
  min: number;
  max: number;
} {
  return {
    min: metres / (1 + ROUTE_DISTANCE_SHARE),
    max: metres * (1 + ROUTE_DISTANCE_SHARE),
  };
}

function withinRouteDistance(a: number, b: number): boolean {
  return Math.abs(a - b) <= ROUTE_DISTANCE_SHARE * Math.min(a, b) + 1e-9;
}

/** A run's time on a route, whole seconds: its moving time. */
export function routeSeconds(run: Pick<RouteRun, "duration">): number {
  return Math.round(run.duration);
}

/** Whether a run can be compared with others on its route or raced: one
 *  pace counts for, with a kept trace whose points have places and times
 *  and whose clock moved. */
export function isRouteRun(run: RouteRun): boolean {
  if (!isPaceEligible(run)) return false;
  const points = run.points;
  if (!Array.isArray(points) || points.length < MIN_ROUTE_POINTS) return false;
  for (const p of points) {
    if (
      !p ||
      !Number.isFinite(p.lat) ||
      !Number.isFinite(p.lon) ||
      !Number.isFinite(p.timestamp) ||
      p.timestamp <= 0
    )
      return false;
  }
  return (
    movingClockMs(points[points.length - 1]) > movingClockMs(points[0]) &&
    routeSeconds(run) > 0
  );
}

/* ───────────────────────── The line, in metres ───────────────────────── */

interface Anchor {
  lat0: number;
  lon0: number;
  mPerLat: number;
  mPerLon: number;
}

/** A local flat projection around a run's first point: accurate to well
 *  under a metre over a run's few kilometres, as `routeProgress` uses. */
function anchorAt(point: GPSPoint): Anchor {
  return {
    lat0: point.lat,
    lon0: point.lon,
    mPerLat: 110_540,
    mPerLon: 111_320 * Math.cos((point.lat * Math.PI) / 180),
  };
}

/** A run's kept trace as a line: each point in metres, the distance along
 *  the line to it (a break in the trace adds none), and whether it is
 *  joined to the point before. */
interface Line {
  xs: number[];
  ys: number[];
  cum: number[];
  joined: boolean[];
  length: number;
}

function lineOf(points: readonly GPSPoint[], anchor: Anchor): Line {
  const xs: number[] = [];
  const ys: number[] = [];
  const cum: number[] = [];
  const joined: boolean[] = [];
  let length = 0;
  points.forEach((p, i) => {
    const x = (p.lon - anchor.lon0) * anchor.mPerLon;
    const y = (p.lat - anchor.lat0) * anchor.mPerLat;
    const linked = i > 0 && !p.breakBefore;
    if (linked) length += Math.hypot(x - xs[i - 1], y - ys[i - 1]);
    xs.push(x);
    ys.push(y);
    cum.push(length);
    joined.push(linked);
  });
  return { xs, ys, cum, joined, length };
}

/** The first index whose value is at least `value` (values ascending), or
 *  `values.length` when none is. */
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

/** The point `d` metres along a line. */
function pointAlong(line: Line, d: number): { x: number; y: number } {
  const n = line.xs.length;
  const i = Math.min(n - 1, Math.max(1, firstAtLeast(line.cum, d)));
  const span = line.cum[i] - line.cum[i - 1];
  const t =
    span > 0 ? Math.min(1, Math.max(0, (d - line.cum[i - 1]) / span)) : 1;
  return {
    x: line.xs[i - 1] + (line.xs[i] - line.xs[i - 1]) * t,
    y: line.ys[i - 1] + (line.ys[i] - line.ys[i - 1]) * t,
  };
}

/** The nearest point of `line` to (x, y) among the stretch `from`..`to`
 *  metres along it: how far away it is, and how far along. */
function nearestWithin(
  line: Line,
  x: number,
  y: number,
  from: number,
  to: number
): { off: number; along: number } {
  let off = Infinity;
  let along = from;
  const n = line.xs.length;
  for (let j = Math.max(1, firstAtLeast(line.cum, from)); j < n; j++) {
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

/**
 * Whether `a` stays on `b`'s line, in order: `a` is walked every few
 * metres, leaving out the ends, and each point is looked for on `b` only a
 * little behind or ahead of where the point before it was found. A point
 * not found within `ROUTE_CORRIDOR_METRES` is off the line; `b`'s place is
 * then carried forward by the distance `a` moved, so one wide fix does not
 * lose the way.
 */
function followsLine(a: Line, b: Line): boolean {
  const ends = Math.min(ROUTE_ENDS_METRES, a.length / 4);
  const from = ends;
  const to = a.length - ends;
  if (to <= from) return true;
  const step = Math.min(100, Math.max(10, a.length / 200));
  const scale = a.length > 0 ? b.length / a.length : 1;
  const back = ROUTE_CORRIDOR_METRES + step;
  const ahead = Math.max(3 * step, 2 * ROUTE_CORRIDOR_METRES);

  let samples = 0;
  let off = 0;
  let offRun = 0;
  let longestOff = 0;
  let expected = from * scale;
  let first = true;
  for (let s = from; s <= to; s += step) {
    const { x, y } = pointAlong(a, s);
    const slack = first ? ROUTE_ENDS_METRES : 0;
    const found = nearestWithin(
      b,
      x,
      y,
      expected - back - slack,
      expected + ahead + slack
    );
    samples++;
    if (found.off <= ROUTE_CORRIDOR_METRES) {
      expected = found.along + step * scale;
      offRun = 0;
    } else {
      expected += step * scale;
      off++;
      offRun++;
      longestOff = Math.max(longestOff, offRun * step);
    }
    first = false;
  }
  return (
    samples === 0 ||
    (off / samples <= ROUTE_OFF_LINE_SHARE &&
      longestOff <= ROUTE_LONGEST_OFF_METRES)
  );
}

function near(a: GPSPoint, b: GPSPoint): boolean {
  return haversine(a.lat, a.lon, b.lat, b.lon) <= ROUTE_ENDS_METRES;
}

/**
 * A test of other runs against `run`'s route, with `run`'s line worked out
 * once. Both runs must be route runs (`isRouteRun`).
 */
export function sameRouteAs(run: RouteRun): (other: RouteRun) => boolean {
  const anchor = anchorAt(run.points[0]);
  const line = lineOf(run.points, anchor);
  const start = run.points[0];
  const end = run.points[run.points.length - 1];
  return (other) => {
    if (!withinRouteDistance(run.distance, other.distance)) return false;
    if (!near(start, other.points[0])) return false;
    if (!near(end, other.points[other.points.length - 1])) return false;
    const theirs = lineOf(other.points, anchor);
    return followsLine(line, theirs) && followsLine(theirs, line);
  };
}

/** Whether two route runs are on the same route (call 1). */
export function isSameRoute(a: RouteRun, b: RouteRun): boolean {
  return isRouteRun(a) && isRouteRun(b) && sameRouteAs(a)(b);
}

/* ───────────────────────── A run's route history ───────────────────────── */

/** A run's place among the runs on its route before it. */
export interface RouteHistory {
  /** How many times the route has been run, this run included: 2 or more. */
  times: number;
  /** The fastest earlier run; of two the same, the one run first. */
  best: RouteRun;
  /** The earlier run run last: the time before this one. */
  last: RouteRun;
}

/**
 * Where `run` stands on its route: the runs among `others` that started
 * before it on the same route, or null when none did (a first time, a run
 * that cannot be compared, or one with no route others share).
 */
export function routeHistory(
  run: RouteRun,
  others: readonly RouteRun[]
): RouteHistory | null {
  if (!isRouteRun(run)) return null;
  const same = sameRouteAs(run);
  const earlier = others
    .filter(
      (other) =>
        other.id !== run.id &&
        compareRunOrder(other, run) < 0 &&
        isRouteRun(other) &&
        same(other)
    )
    .sort(compareRunOrder);
  if (earlier.length === 0) return null;
  const best = earlier.reduce((lead, other) =>
    routeSeconds(other) < routeSeconds(lead) ? other : lead
  );
  return { times: earlier.length + 1, best, last: earlier[earlier.length - 1] };
}

/** The run a choice races: the best, or last time. */
export function ghostOf(history: RouteHistory, choice: GhostChoice): RouteRun {
  return choice === "last" ? history.last : history.best;
}

/** Whether best and last time are different runs, so the choice between
 *  them means something. */
export function canChooseGhost(history: RouteHistory): boolean {
  return history.best.id !== history.last.id;
}

/** The ghost's name in a line: "your best", or "last time". With one run
 *  before this one the two are the same run, and "last time" says so. */
function ghostName(choice: GhostChoice): string {
  return choice === "last" ? "last time" : "your best";
}

/**
 * The run's page's line (call 3): "4th time on this route, 18 s faster
 * than your best". Against the best before this run, so a new best reads
 * as faster than your best; with only one run before it, against last
 * time.
 */
export function routeLine(history: RouteHistory, run: RouteRun): string {
  const than = ghostName(history.times === 2 ? "last" : "best");
  const diff = routeSeconds(run) - routeSeconds(history.best);
  const versus =
    diff === 0
      ? `level with ${than}`
      : `${formatDuration(Math.abs(diff), { seconds: true })} ${
          diff < 0 ? "faster" : "slower"
        } than ${than}`;
  return `${ordinal(history.times)} time on this route, ${versus}`;
}

/** The gap in words (call 3's HUD): "12 s ahead of your best", "1 min 4 s
 *  behind last time", "Level with your best". `gapSec` is positive when
 *  this run is behind. */
export function gapWords(gapSec: number, choice: GhostChoice): string {
  const seconds = Math.round(gapSec);
  const who = ghostName(choice);
  if (seconds === 0) return `Level with ${who}`;
  const figure = formatDuration(Math.abs(seconds), { seconds: true });
  return seconds < 0 ? `${figure} ahead of ${who}` : `${figure} behind ${who}`;
}

/* ───────────────────────────── The race ───────────────────────────── */

/** A run's line with its time: seconds at each point, on the run's moving
 *  clock scaled so the last point is its saved time. */
interface Timed extends Line {
  time: number[];
  /** The moving clock at the first point and the last, ms. */
  clock0: number;
  clockEnd: number;
  /** Seconds of the run's time per second of its trace's moving clock. */
  scale: number;
}

function timedLine(run: RouteRun, anchor: Anchor): Timed {
  const line = lineOf(run.points, anchor);
  const clock0 = movingClockMs(run.points[0]);
  const clockEnd = movingClockMs(run.points[run.points.length - 1]);
  const span = (clockEnd - clock0) / 1000;
  const scale = span > 0 ? routeSeconds(run) / span : 1;
  const time: number[] = [];
  for (const p of run.points) {
    const t = ((movingClockMs(p) - clock0) / 1000) * scale;
    time.push(Math.max(t, time.length > 0 ? time[time.length - 1] : 0));
  }
  return { ...line, time, clock0, clockEnd, scale };
}

/** Seconds into the run when it had covered `d` metres of its line. */
function timeAtDistance(run: Timed, d: number): number {
  const n = run.cum.length;
  if (d <= 0) return 0;
  if (d >= run.length) return run.time[n - 1];
  const i = Math.max(1, firstAtLeast(run.cum, d));
  const span = run.cum[i] - run.cum[i - 1];
  const t = span > 0 ? (d - run.cum[i - 1]) / span : 1;
  return run.time[i - 1] + (run.time[i] - run.time[i - 1]) * t;
}

/** Metres of its line the run had covered `t` seconds in. */
function distanceAtTime(run: Timed, t: number): number {
  const n = run.time.length;
  if (t <= 0) return 0;
  if (t >= run.time[n - 1]) return run.length;
  const i = Math.max(1, firstAtLeast(run.time, t));
  const span = run.time[i] - run.time[i - 1];
  const f = span > 0 ? (t - run.time[i - 1]) / span : 1;
  return run.cum[i - 1] + (run.cum[i] - run.cum[i - 1]) * f;
}

/** The ghost at one moment of this run. */
export interface GhostFrame {
  /** Seconds this run was behind the ghost (positive) or ahead of it
   *  (negative) at the same share of the route. */
  gapSec: number;
  /** Where the ghost is, as an instant on this run's moving clock
   *  (`movingClockMs`): this run was at the ghost's place then. Draw it
   *  with `pointAtClock` on this run's points, or on any run of them. */
  ghostClockMs: number;
}

/** A race between a run and its ghost. */
export interface GhostRace {
  ghost: RouteRun;
  /** The ghost when this run's moving clock read `clockMs`
   *  (`movingClockMs` of a point of its trace, or between two). */
  at(clockMs: number): GhostFrame;
}

/**
 * `run` raced against `ghost`, a run on the same route. Null when either
 * cannot be raced (`isRouteRun`).
 */
export function ghostRace(run: RouteRun, ghost: RouteRun): GhostRace | null {
  if (!isRouteRun(run) || !isRouteRun(ghost)) return null;
  const anchor = anchorAt(run.points[0]);
  const mine = timedLine(run, anchor);
  const theirs = timedLine(ghost, anchor);
  if (mine.length <= 0 || theirs.length <= 0) return null;
  const share = theirs.length / mine.length;
  return {
    ghost,
    at(clockMs) {
      const t = Math.max(0, ((clockMs - mine.clock0) / 1000) * mine.scale);
      const covered = distanceAtTime(mine, t);
      const gapSec = t - timeAtDistance(theirs, covered * share);
      const ghostCovered = distanceAtTime(theirs, t) / share;
      const ghostAt = timeAtDistance(mine, ghostCovered);
      return {
        gapSec,
        ghostClockMs: Math.min(
          mine.clockEnd,
          mine.clock0 + (ghostAt / mine.scale) * 1000
        ),
      };
    },
  };
}

/**
 * The place on `points` its runner was at moving-clock instant `clockMs`,
 * or null when the points hold no such moment: before the first, after the
 * last, or inside a break (a privacy zone, or the ends a flyover leaves
 * off).
 */
export function pointAtClock(
  points: readonly GPSPoint[],
  clockMs: number
): { lat: number; lon: number } | null {
  const n = points.length;
  if (n === 0 || !Number.isFinite(clockMs)) return null;
  const first = movingClockMs(points[0]);
  const last = movingClockMs(points[n - 1]);
  if (clockMs < first || clockMs > last) return null;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (movingClockMs(points[mid]) <= clockMs) lo = mid;
    else hi = mid - 1;
  }
  const a = points[lo];
  if (lo === n - 1) return { lat: a.lat, lon: a.lon };
  const b = points[lo + 1];
  const ca = movingClockMs(a);
  const cb = movingClockMs(b);
  if (clockMs === ca) return { lat: a.lat, lon: a.lon };
  if (b.breakBefore) return null;
  const t = cb > ca ? (clockMs - ca) / (cb - ca) : 0;
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t };
}
