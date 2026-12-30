/**
 * Post-run GPS start/end crop helper.
 *
 * Trims leading or trailing GPS points (for example, forgetting to stop the
 * watch after getting in a car, or walking around before GPS locked) and
 * takes what was trimmed off the run's saved figures.
 *
 * It never measures the whole run again. The route a run keeps is thinned to
 * `KEPT_ROUTE_POINTS` and has its privacy zones cut out, so it is shorter
 * than the run: measured from it, a 5 km run past a home zone came back as
 * about 4.1 km for two points trimmed off its end, with no way back. The
 * saved distance, time, climb and calories lose what the trimmed ends held,
 * the run's start and end move in by them, and the saved splits and best
 * efforts outside them stand as they are.
 *
 * The heart-rate summary is the one derived figure a crop cannot redo: the
 * readings it was made from never leave the phone (`heartRateSession.ts`),
 * so a cropped run's summary would describe the run before the crop. The
 * save removes it (`runCropSave.ts`).
 */
import {
  calculateSplits,
  climbBySegment,
  detectBestEfforts,
  estimateRunCalories,
  movingClockMs,
  pausedMsOf,
  segmentMetres,
  type GPSPoint,
  type Split,
} from "./gps";
import { METRES_PER_MILE } from "./distanceUnits";
import {
  KEPT_ROUTE_POINTS,
  sampleRoute,
  type RouteCoordinate,
} from "./routeSegments";
import { lapPaceSecondsPerKm, type RunLapSplit } from "./runLaps";

export const MIN_CROP_POINTS = 2;
export const MIN_CROP_DISTANCE_M = 50;

type BestEfforts = ReturnType<typeof detectBestEfforts>;

/** The saved run, as a crop reads it. */
export interface RunToCrop {
  points: readonly GPSPoint[];
  /** Metres and moving seconds, as saved. */
  distance: number;
  duration: number;
  elevationGain?: number | null;
  calories?: number | null;
  splits?: readonly Split[] | null;
  mileSplits?: readonly Split[] | null;
  /** The best efforts its page shows. */
  bestEfforts?: BestEfforts | null;
  /** The laps the run saved (`lapSplits`). */
  lapSplits?: readonly RunLapSplit[];
  /** When the run's clock started, ms (`recordingStartedAt`): the laps'
   *  elapsed times count from it. */
  recordingStartedAtMs?: number | null;
  /** When it was finished, ms (`recordingEndedAt`): the two are the run's
   *  elapsed time. */
  recordingEndedAtMs?: number | null;
}

export interface CroppedRunStats {
  points: GPSPoint[];
  distance: number;
  duration: number;
  avgPace: number;
  splits: Split[];
  /** Undefined for a run that kept no mile rows. */
  mileSplits?: Split[];
  elevationGain: number;
  calories: number;
  bestEfforts: BestEfforts;
  routePreview: RouteCoordinate[];
  /** The run's laps over the kept stretch; empty when it kept none. */
  lapSplits: RunLapSplit[];
  /** The work segments' time and distance over the kept stretch, read from
   *  its work laps; undefined when the run kept no laps to read it from. */
  workPortion?: { seconds: number; meters: number } | null;
  /** The run's start and end moved in by the ends trimmed, so its elapsed
   *  time, which a race is timed on, loses them too. Undefined for a run
   *  saved without them. */
  recordingStartedAtMs?: number;
  recordingEndedAtMs?: number;
}

/** The shortest piece of a lap a crop keeps, in ms: under it, the lap is
 *  gone with the part cropped off. */
const MIN_CROPPED_LAP_MS = 1000;

export type CropRunResult =
  { ok: true; data: CroppedRunStats } | { ok: false; reason: string };

/** The saved route on the run's own distance and clock. */
interface RouteSteps {
  /** The moving clock at each point, never stepping back. */
  clock: number[];
  /** The metres run by each point, from the first one. */
  metres: number[];
  /** The metres the route itself shows, without what its cuts hide. */
  seen: number;
}

/**
 * Each point's place on the moving clock and along the run, by the rule the
 * run's distance was counted with (`segmentMetres`).
 *
 * The route shows less than the saved distance for two reasons. A stretch
 * cut out of it (a privacy zone, in the middle or at either end) has its
 * time but not its metres: it is given that time at the run's average pace.
 * What is still missing went at the corners when the route was thinned, so
 * the steps that are left share it.
 */
function routeSteps(run: RunToCrop): RouteSteps {
  const { points } = run;
  const clock = [movingClockMs(points[0])];
  const step = [0];
  const cuts: number[] = [];
  let seen = 0;
  let cutMs = 0;
  for (let i = 1; i < points.length; i += 1) {
    clock.push(Math.max(clock[i - 1], movingClockMs(points[i])));
    const cut = points[i].breakBefore === true;
    if (cut) {
      cuts.push(i);
      cutMs += clock[i] - clock[i - 1];
    }
    const metres = cut ? 0 : segmentMetres(points[i - 1], points[i]);
    step.push(metres);
    seen += metres;
  }
  const started = clockStart(run);
  const ended = started + run.duration * 1000;
  const endsMs =
    Math.max(0, clock[0] - started) +
    Math.max(0, ended - clock[clock.length - 1]);
  const speed = run.duration > 0 ? run.distance / run.duration : 0;
  const hidden = Math.min(
    Math.max(0, run.distance - seen),
    ((cutMs + endsMs) / 1000) * speed
  );
  const scale = seen > 0 ? (run.distance - hidden) / seen : 1;
  let along = 0;
  const metres = step.map((m) => (along += m * scale));
  if (cutMs > 0) {
    let behind = 0;
    let next = 0;
    for (let i = 0; i < metres.length; i += 1) {
      if (i === cuts[next]) {
        behind += (hidden * (clock[i] - clock[i - 1])) / (cutMs + endsMs);
        next += 1;
      }
      metres[i] += behind;
    }
  }
  return { clock, seen, metres };
}

/** The furthest apart, on average, a whole route's points may lie to be
 *  measured again: a good signal keeps one every 3 m or so, and a route
 *  thinned from a run over 3 km has them further apart than this. */
const WHOLE_ROUTE_STEP_M = 6;

/** Whether the saved route is the trace the finish read, neither thinned nor
 *  cut, so that what is left of it can be measured as the finish would. One
 *  thinned and then cropped is short of points and still not whole. */
function isWholeRoute(run: RunToCrop, seen: number): boolean {
  const { points, distance } = run;
  return (
    points.length < KEPT_ROUTE_POINTS &&
    !points.some((pt) => pt.breakBefore) &&
    seen >= distance * 0.995 &&
    distance <= points.length * WHOLE_ROUTE_STEP_M
  );
}

/** A selection as whole, ordered point indexes. */
function selection(
  points: readonly GPSPoint[],
  startIndex: number,
  endIndex: number
): { from: number; to: number } {
  const at = (index: number) =>
    Math.max(0, Math.min(Math.floor(index), points.length - 1));
  return { from: at(startIndex), to: at(endIndex) };
}

/** Where the kept stretch starts and ends along the run, in metres of its
 *  saved distance: 0 and the whole of it with nothing trimmed. */
export function cropMarks(
  run: RunToCrop,
  startIndex: number,
  endIndex: number
): { start: number; end: number } {
  if (run.points.length === 0) return { start: 0, end: run.distance };
  const { from, to } = selection(run.points, startIndex, endIndex);
  const { metres } = routeSteps(run);
  return {
    start: metres[from],
    end: Math.max(0, run.distance - (metres[metres.length - 1] - metres[to])),
  };
}

/**
 * Crops a saved run to the inclusive range `[startIndex, endIndex]` of its
 * route. Returns `{ ok: false, reason }` if the selection leaves fewer than
 * 2 points or under 50 m. With nothing trimmed, the figures are the saved
 * ones; whatever is trimmed, none is ever larger than it was.
 */
export function cropRun(
  run: RunToCrop,
  startIndex: number,
  endIndex: number,
  weightKg: number
): CropRunResult {
  const { points } = run;
  if (points.length < MIN_CROP_POINTS) {
    return {
      ok: false,
      reason: "This route does not have enough GPS points to crop.",
    };
  }
  const { from, to } = selection(points, startIndex, endIndex);
  if (to - from + 1 < MIN_CROP_POINTS) {
    return { ok: false, reason: "Keep at least two GPS points in the route." };
  }
  const last = points.length - 1;
  const steps = routeSteps(run);
  const trimmed = (along: readonly number[]) =>
    along[from] - along[0] + (along[last] - along[to]);
  const whole = from === 0 && to === last;

  const distance = whole
    ? run.distance
    : Math.min(run.distance, Math.round(run.distance - trimmed(steps.metres)));
  if (distance < MIN_CROP_DISTANCE_M) {
    return {
      ok: false,
      reason: "Cropped route must stay at least 50 m long.",
    };
  }
  const duration = whole
    ? run.duration
    : Math.min(
        run.duration,
        Math.max(1, Math.round(run.duration - trimmed(steps.clock) / 1000))
      );
  const share = run.distance > 0 ? distance / run.distance : 1;

  const sliced = keptPoints(points, from, to);
  const kept: KeptPart = {
    from,
    to,
    steps,
    distance,
    recut: isWholeRoute(run, steps.seen) ? sliced : null,
  };
  const climb = climbBySegment([...points]).gain;
  const climbTrimmed = climb.reduce(
    (sum, gain, i) => (i > from && i <= to ? sum : sum + gain),
    0
  );
  const lapSplits = cropLapSplits(run, kept);
  const hadWork = (run.lapSplits ?? []).some((lap) => lap.kind === "work");

  return {
    ok: true,
    data: {
      points: whole ? [...points] : sampleRoute(sliced, KEPT_ROUTE_POINTS),
      distance,
      duration,
      avgPace: Math.round(duration / (distance / 1000)),
      splits: cropSplits(run, run.splits ?? [], 1000, kept),
      ...(run.mileSplits
        ? {
            mileSplits: cropSplits(run, run.mileSplits, METRES_PER_MILE, kept),
          }
        : {}),
      elevationGain: whole
        ? (run.elevationGain ?? 0)
        : Math.max(0, Math.round((run.elevationGain ?? 0) - climbTrimmed)),
      calories: run.calories
        ? whole
          ? run.calories
          : Math.round(run.calories * share)
        : estimateRunCalories(
            distance,
            Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 70
          ),
      bestEfforts: cropBestEfforts(run, kept),
      routePreview: sampleRoute(sliced, 20).map((p) => ({
        lat: p.lat,
        lon: p.lon,
      })),
      lapSplits,
      ...(hadWork ? { workPortion: workPortionOf(lapSplits) } : {}),
      ...croppedStamps(run, from, to),
    },
  };
}

/** The kept stretch of the route, its paused time counted from where it now
 *  starts: the moving clock then starts with the run, as it did before. */
function keptPoints(
  points: readonly GPSPoint[],
  from: number,
  to: number
): GPSPoint[] {
  const paused = pausedMsOf(points[from]) - pausedMsOf(points[0]);
  return points.slice(from, to + 1).map((pt, idx) => ({
    ...pt,
    ...(idx === 0 && pt.breakBefore ? { breakBefore: false } : {}),
    ...(paused > 0 ? { pausedMs: pausedMsOf(pt) - paused } : {}),
  }));
}

/** The run's own start and end, moved in by the wall time trimmed at each. */
function croppedStamps(
  { points, recordingStartedAtMs, recordingEndedAtMs }: RunToCrop,
  from: number,
  to: number
): Pick<CroppedRunStats, "recordingStartedAtMs" | "recordingEndedAtMs"> {
  const between = (a: number, b: number) =>
    Math.max(0, points[b].timestamp - points[a].timestamp);
  return {
    ...(typeof recordingStartedAtMs === "number"
      ? { recordingStartedAtMs: recordingStartedAtMs + between(0, from) }
      : {}),
    ...(typeof recordingEndedAtMs === "number"
      ? {
          recordingEndedAtMs:
            recordingEndedAtMs - between(to, points.length - 1),
        }
      : {}),
  };
}

/** What a crop leaves, for the figures that depend on where they lie. */
interface KeptPart {
  from: number;
  to: number;
  steps: RouteSteps;
  /** The cropped run's metres. */
  distance: number;
  /** The kept points when the route was whole; null when it is thinned or
   *  cut and cannot be measured again. */
  recut: GPSPoint[] | null;
}

/** Metres covered by moving-clock time `at`, between the fixes either side. */
function metresAt(steps: RouteSteps, at: number): number {
  const { clock, metres } = steps;
  if (at <= clock[0]) return 0;
  const last = clock.length - 1;
  if (at >= clock[last]) return metres[last];
  let i = 1;
  while (clock[i] < at) i += 1;
  const span = clock[i] - clock[i - 1];
  const share = span > 0 ? (at - clock[i - 1]) / span : 1;
  return metres[i - 1] + (metres[i] - metres[i - 1]) * share;
}

/**
 * When the run's clock started, on the route's moving clock: the start it
 * saved, or the first fix.
 */
function clockStart(run: RunToCrop): number {
  const firstFix = movingClockMs(run.points[0]);
  const started = run.recordingStartedAtMs;
  return typeof started === "number" &&
    Number.isFinite(started) &&
    started <= firstFix
    ? started
    : firstFix;
}

/**
 * When the first split began. Splits count from the run's first fix, which
 * a privacy zone at the start cuts from the saved route: then the clock's
 * start is the nearest thing to it. Without one, a route that begins after
 * the clock did is a late GPS fix, and its first point is the start. Told
 * apart by whether the saved distance has the metres that wait would hold.
 */
function splitsStart(run: RunToCrop, steps: RouteSteps): number {
  const firstFix = steps.clock[0];
  const lead = (firstFix - clockStart(run)) / 1000;
  if (lead <= 0 || run.duration <= 0) return firstFix;
  const unseen = run.distance - steps.seen;
  const leadMetres = (lead * run.distance) / run.duration;
  return unseen > leadMetres / 2 ? clockStart(run) : firstFix;
}

/**
 * The saved splits that lie wholly between the trimmed ends, numbered from
 * the first one left. Placed by their own times, which are the run's
 * whatever its saved route lost. A route kept whole is cut again instead,
 * so the first kilometre starts where the run now does.
 */
function cropSplits(
  run: RunToCrop,
  splits: readonly Split[],
  lapMetres: number,
  { from, to, steps, distance, recut }: KeptPart
): Split[] {
  const last = steps.clock.length - 1;
  if (from === 0 && to === last) return [...splits];
  const most = Math.floor(distance / lapMetres);
  if (recut) return calculateSplits(recut, lapMetres).slice(0, most);
  // A second either way: a thinned route's points lie seconds apart.
  const slack = 1000;
  let clock = splitsStart(run, steps);
  const rows: Split[] = [];
  for (const split of splits) {
    const began = clock;
    clock += split.time * 1000;
    if (from > 0 && began < steps.clock[from] - slack) continue;
    if (to < last && clock > steps.clock[to] + slack) break;
    rows.push({ ...split, km: rows.length + 1 });
  }
  return rows.slice(0, most);
}

/** How far short of the run's best stretch the best one left may fall, as a
 *  share of its metres, and still be the same effort: a second in four
 *  minutes, which is what two points of a thinned route are worth. */
const SAME_EFFORT_SHARE = 0.005;

/** The most metres the route covers in `seconds` of wall clock between two
 *  of its points, inside `[from, to]`. */
function bestStretchMetres(
  points: readonly GPSPoint[],
  steps: RouteSteps,
  seconds: number,
  from: number,
  to: number
): number {
  let best = 0;
  let start = from;
  for (let end = from + 1; end <= to; end += 1) {
    const opens = points[end].timestamp - seconds * 1000;
    if (opens < points[from].timestamp) continue;
    while (points[start + 1].timestamp <= opens) start += 1;
    // Between the two points the window opens in.
    const span = points[start + 1].timestamp - points[start].timestamp;
    const share = span > 0 ? (opens - points[start].timestamp) / span : 0;
    const openedAt =
      steps.metres[start] +
      (steps.metres[start + 1] - steps.metres[start]) * share;
    best = Math.max(best, steps.metres[end] - openedAt);
  }
  return best;
}

/**
 * The saved best efforts the crop leaves in the run. A saved effort keeps
 * its time but not its place, so it is looked for: the most metres the route
 * covers in that time, over the whole run and over what is kept. When what
 * is kept has nearly as good a stretch, the effort stands; when it does not,
 * the effort was in the trimmed part and goes. A thinned route times a
 * stretch slow, and a slow best is worse than none, so none is made up.
 */
function cropBestEfforts(
  run: RunToCrop,
  { from, to, steps, distance, recut }: KeptPart
): BestEfforts {
  const saved = run.bestEfforts ?? [];
  const last = steps.clock.length - 1;
  if (from === 0 && to === last) return [...saved];
  if (recut) return detectBestEfforts(recut, distance);
  return saved.filter((effort) => {
    if (distance < effort.distance) return false;
    const inRun = bestStretchMetres(run.points, steps, effort.time, 0, last);
    const inKept = bestStretchMetres(run.points, steps, effort.time, from, to);
    return inKept > 0 && inKept >= inRun * (1 - SAME_EFFORT_SHARE);
  });
}

/**
 * The run's laps without the trimmed ends. Each lap's elapsed time counts on
 * the run's moving clock from its start, so it is placed on the route by
 * time: a lap wholly trimmed off goes, a lap the crop cuts loses the time
 * and the metres trimmed from it, and any other keeps what it was measured
 * at, so they still add up to the run. A manual lap is renumbered; a planned
 * segment keeps its name.
 */
function cropLapSplits(
  run: RunToCrop,
  { from, to, steps }: KeptPart
): RunLapSplit[] {
  const { clock } = steps;
  const ends = [
    [clock[0], clock[from]],
    [clock[to], clock[clock.length - 1]],
  ];
  const out: RunLapSplit[] = [];
  let lapStart = clockStart(run);
  for (const lap of run.lapSplits ?? []) {
    const lapEnd = lapStart + lap.durationSeconds * 1000;
    let ms = lapEnd - lapStart;
    let metres = lap.distanceMeters;
    for (const [opens, closes] of ends) {
      const start = Math.max(lapStart, opens);
      const end = Math.min(lapEnd, closes);
      if (end <= start) continue;
      ms -= end - start;
      metres -= metresAt(steps, end) - metresAt(steps, start);
    }
    lapStart = lapEnd;
    if (ms < MIN_CROPPED_LAP_MS) continue;
    const durationSeconds = Math.round(ms / 1000);
    const distanceMeters = Math.max(0, Math.round(metres));
    const index = out.length + 1;
    out.push({
      index,
      label: lap.kind === "manual" ? `Lap ${index}` : lap.label,
      kind: lap.kind,
      distanceMeters,
      durationSeconds,
      paceSecondsPerKm: lap.measurementGap
        ? null
        : lapPaceSecondsPerKm(distanceMeters, durationSeconds),
      ...(lap.measurementGap ? { measurementGap: true } : {}),
    });
  }
  return out;
}

/** The work laps' time and distance, or null when none are left. */
function workPortionOf(
  laps: readonly RunLapSplit[]
): { seconds: number; meters: number } | null {
  const work = laps.filter((lap) => lap.kind === "work");
  if (work.length === 0) return null;
  return {
    seconds: work.reduce((sum, lap) => sum + lap.durationSeconds, 0),
    meters: work.reduce((sum, lap) => sum + lap.distanceMeters, 0),
  };
}
