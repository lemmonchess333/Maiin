/**
 * Same-race ghost (Run32 step 3): your own past run of a catalogue race
 * (`raceEventSpaceId`), compared by distance from its saved kilometre splits
 * rather than GPS position.
 *
 * Why distance instead of position (Run32 call 3):
 * Major races have separated starts that merge kilometres in (London's
 * coloured starts merge around 3.9 km), and urban canyons pull GPS off the
 * course line. Comparing moving time at the same covered distance against
 * the past run's saved `kmSplitSeconds` works cleanly from metre 1 to the
 * finish without ever snapping off-route.
 *
 * - Call 2: best time by default, with a switch to last time when those are
 *   different runs.
 * - Call 4: your own runs only (queried from `users/{uid}/runs`).
 * - Call 5: from now on only — no backfill, no "Which race was this?" prompt.
 *
 * Pure: no Firebase, no React.
 */
import { haversine, movingClockMs } from "./gps";
import { compareRunOrder } from "./runPlacings";
import { isPaceEligible } from "./runStatsEligibility";
import type { SavedRun } from "./savedRuns";
import {
  isRouteRun,
  type GhostChoice,
  type GhostFrame,
  type GhostRace,
  type RouteRun,
} from "./runGhost";
import type { LiveGhostSnapshot } from "./liveGhost";
import { formatDuration } from "@/utils/formatters";
import { ordinal } from "@/features/league/leagueRules";

/** A saved run as the same-race split ghost reads it. */
export type RaceGhostRun = Pick<
  SavedRun,
  | "id"
  | "day"
  | "completedAt"
  | "startedAt"
  | "distance"
  | "duration"
  | "elapsedSeconds"
  | "avgPace"
  | "activityType"
  | "place"
  | "isInvalid"
  | "savedAnyway"
  | "kmSplitSeconds"
  | "raceEventSpaceId"
>;

/** Pre-start offer for racing a past edition of today's catalogue race. */
export interface RaceGhostOffer {
  eventSpaceId: string;
  raceName: string;
  /** How many valid past runs of this race the runner has saved (>= 1). */
  times: number;
  /** Fastest past run of this race (earliest wins ties). */
  best: RaceGhostRun;
  /** Most recent past run of this race. */
  last: RaceGhostRun;
}

/** A completed race run's place against earlier runs of the same race. */
export interface RaceHistory {
  eventSpaceId: string;
  raceName: string;
  /** Which time this run was at this race (2nd, 3rd, …). */
  times: number;
  /** Fastest earlier run before this one. */
  best: RaceGhostRun;
  /** Immediately previous run before this one. */
  last: RaceGhostRun;
}

/** Piecewise-linear cumulative distance → time curve built from km splits. */
export interface SplitCurve {
  /** Monotonic distances in metres starting at 0. */
  dists: number[];
  /** Monotonic cumulative times in seconds starting at 0. */
  times: number[];
  /** Extrapolation pace (seconds per metre) past the final knot. */
  tailPaceSecPerM: number;
}

/** A race run's time in whole seconds (moving time, matching its splits). */
export function raceGhostSeconds(run: Pick<RaceGhostRun, "duration">): number {
  return Math.round(run.duration);
}

/** Year label of a saved race run ("2025"), from its start day. */
export function raceRunYear(
  run: Pick<RaceGhostRun, "day" | "completedAt">
): string {
  if (/^\d{4}-/.test(run.day)) return run.day.slice(0, 4);
  return String(run.completedAt.getFullYear());
}

/** Whether a saved run has a catalogue race id and usable kilometre splits
 *  to serve as a distance-split ghost. */
export function isRaceGhostRun(run: RaceGhostRun): boolean {
  if (!isPaceEligible(run)) return false;
  if (!run.raceEventSpaceId) return false;
  if (!(run.distance > 0) || !(run.duration > 0)) return false;
  if (!Array.isArray(run.kmSplitSeconds) || run.kmSplitSeconds.length === 0) {
    return false;
  }
  return run.kmSplitSeconds.every((s) => Number.isFinite(s) && s > 0);
}

/**
 * Build the cumulative (distance, time) curve from a run's saved 1 km splits.
 * Whole kilometres sit at exact saved split totals; a partial final kilometre
 * (e.g. the last 195 m of a marathon) interpolates cleanly to the finish.
 */
export function splitCurveOf(
  run: Pick<RaceGhostRun, "distance" | "duration" | "kmSplitSeconds">
): SplitCurve | null {
  if (
    !Array.isArray(run.kmSplitSeconds) ||
    run.kmSplitSeconds.length === 0 ||
    !run.kmSplitSeconds.every((s) => Number.isFinite(s) && s > 0)
  ) {
    return null;
  }
  const dists: number[] = [0];
  const times: number[] = [0];
  let cum = 0;
  for (let i = 0; i < run.kmSplitSeconds.length; i += 1) {
    cum += run.kmSplitSeconds[i];
    dists.push((i + 1) * 1000);
    times.push(cum);
  }
  const lastSplitSec = run.kmSplitSeconds[run.kmSplitSeconds.length - 1];
  const tailPaceSecPerM = lastSplitSec / 1000;
  const lastWholeM = run.kmSplitSeconds.length * 1000;
  if (Number.isFinite(run.distance) && run.distance > lastWholeM + 1) {
    const remM = run.distance - lastWholeM;
    const endTime =
      Number.isFinite(run.duration) && run.duration > cum
        ? run.duration
        : cum + remM * tailPaceSecPerM;
    dists.push(run.distance);
    times.push(endTime);
  }
  return { dists, times, tailPaceSecPerM };
}

function firstAtLeast(values: readonly number[], target: number): number {
  let lo = 0;
  let hi = values.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Seconds the ghost took to reach `meters` along its split curve. */
export function splitTimeAtDistance(curve: SplitCurve, meters: number): number {
  if (!Number.isFinite(meters) || meters <= 0) return 0;
  const n = curve.dists.length;
  const maxD = curve.dists[n - 1];
  if (meters >= maxD) {
    return curve.times[n - 1] + (meters - maxD) * curve.tailPaceSecPerM;
  }
  const i = Math.max(1, firstAtLeast(curve.dists, meters));
  const span = curve.dists[i] - curve.dists[i - 1];
  const frac = span > 0 ? (meters - curve.dists[i - 1]) / span : 1;
  return curve.times[i - 1] + (curve.times[i] - curve.times[i - 1]) * frac;
}

/** Metres the ghost had covered `seconds` into the race. */
export function splitDistanceAtTime(
  curve: SplitCurve,
  seconds: number
): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  const n = curve.times.length;
  const maxT = curve.times[n - 1];
  if (seconds >= maxT) {
    return (
      curve.dists[n - 1] +
      (curve.tailPaceSecPerM > 0 ? (seconds - maxT) / curve.tailPaceSecPerM : 0)
    );
  }
  const i = Math.max(1, firstAtLeast(curve.times, seconds));
  const span = curve.times[i] - curve.times[i - 1];
  const frac = span > 0 ? (seconds - curve.times[i - 1]) / span : 1;
  return curve.dists[i - 1] + (curve.dists[i] - curve.dists[i - 1]) * frac;
}

/** Pick best (fastest, earliest wins ties) and last (most recent) from an
 *  already-matched non-empty list of race runs. */
function bestAndLast(runs: readonly RaceGhostRun[]): {
  best: RaceGhostRun;
  last: RaceGhostRun;
} {
  const ordered = [...runs].sort(compareRunOrder);
  let best = ordered[0];
  for (let i = 1; i < ordered.length; i += 1) {
    if (raceGhostSeconds(ordered[i]) < raceGhostSeconds(best)) {
      best = ordered[i];
    }
  }
  return { best, last: ordered[ordered.length - 1] };
}

/**
 * Build a pre-Start ghost offer for `eventSpaceId` from the runner's past runs
 * of that catalogue race. Needs at least one past run (next year's race is the
 * second edition).
 */
export function raceGhostOffer(
  eventSpaceId: string,
  candidates: readonly RaceGhostRun[],
  raceName = ""
): RaceGhostOffer | null {
  if (!eventSpaceId) return null;
  const matched = candidates.filter(
    (r) => r.raceEventSpaceId === eventSpaceId && isRaceGhostRun(r)
  );
  if (matched.length === 0) return null;
  const { best, last } = bestAndLast(matched);
  return {
    eventSpaceId,
    raceName: raceName.trim(),
    times: matched.length,
    best,
    last,
  };
}

/** Whether "Your best" and "Last time" are two different editions of the race. */
export function canChooseRaceGhost(
  offer: Pick<RaceGhostOffer, "best" | "last">
): boolean {
  return offer.best.id !== offer.last.id;
}

/** The race run selected by `choice`. */
export function raceGhostOf(
  offer: Pick<RaceGhostOffer, "best" | "last">,
  choice: GhostChoice
): RaceGhostRun {
  return choice === "last" ? offer.last : offer.best;
}

/** Stateful/pure live race ghost evaluator (compared strictly by covered
 *  distance against saved km splits — never goes off-route). */
export interface LiveRaceGhostTracker {
  evaluate(coveredMeters: number, elapsedSec: number): LiveGhostSnapshot;
  reset(): void;
}

export function createLiveRaceGhost(
  ghost: Pick<RaceGhostRun, "distance" | "duration" | "kmSplitSeconds">
): LiveRaceGhostTracker | null {
  const curve = splitCurveOf(ghost);
  if (!curve) return null;
  return {
    evaluate(coveredMeters: number, elapsedSec: number): LiveGhostSnapshot {
      if (
        !Number.isFinite(coveredMeters) ||
        coveredMeters <= 0 ||
        !Number.isFinite(elapsedSec) ||
        elapsedSec < 0
      ) {
        return {
          onRoute: false,
          gapSec: null,
          coveredMeters: 0,
          ghostPoint: null,
        };
      }
      const ghostTime = splitTimeAtDistance(curve, coveredMeters);
      return {
        onRoute: true,
        gapSec: elapsedSec - ghostTime,
        coveredMeters,
        ghostPoint: null,
      };
    },
    reset() {
      // Distance-split comparison is stateless; kept for interface parity.
    },
  };
}

/**
 * Completed race run's place against earlier runs of the same catalogue race
 * (for RunDetail's summary line, Replay, and 3D Flyover).
 */
export function raceHistory(
  run: RaceGhostRun,
  candidates: readonly RaceGhostRun[],
  raceName = ""
): RaceHistory | null {
  if (!run.raceEventSpaceId || !isPaceEligible(run)) return null;
  const earlier = candidates.filter(
    (c) =>
      c.id !== run.id &&
      c.raceEventSpaceId === run.raceEventSpaceId &&
      isRaceGhostRun(c) &&
      compareRunOrder(c, run) < 0
  );
  if (earlier.length === 0) return null;
  const { best, last } = bestAndLast(earlier);
  return {
    eventSpaceId: run.raceEventSpaceId,
    raceName: raceName.trim(),
    times: earlier.length + 1,
    best,
    last,
  };
}

/** One line under the stats on RunDetail: "2nd time at London Marathon, 2 min
 *  15 s faster than your best". */
export function raceHistoryLine(
  history: RaceHistory,
  run: Pick<RaceGhostRun, "duration">
): string {
  const diff = raceGhostSeconds(run) - raceGhostSeconds(history.best);
  const than = history.times === 2 ? "last time" : "your best";
  const versus =
    diff === 0
      ? `same time as ${than}`
      : `${formatDuration(Math.abs(diff), { seconds: true })} ${
          diff < 0 ? "faster" : "slower"
        } than ${than}`;
  const place = history.raceName ? `at ${history.raceName}` : "at this race";
  return `${ordinal(history.times)} time ${place}, ${versus}`;
}

/**
 * Race a completed GPS run against a past edition of the same catalogue race
 * by covered distance (using the ghost's saved km splits), compatible with
 * RunDetail's Replay and 3D Flyover.
 */
export function raceSplitGhostRace(
  run: RouteRun,
  ghost: RaceGhostRun
): Pick<GhostRace, "at"> | null {
  if (!isRouteRun(run)) return null;
  const ghostCurve = splitCurveOf(ghost);
  if (!ghostCurve) return null;

  const n = run.points.length;
  const cumDist: number[] = [0];
  for (let i = 1; i < n; i += 1) {
    const seg = run.points[i].breakBefore
      ? 0
      : haversine(
          run.points[i - 1].lat,
          run.points[i - 1].lon,
          run.points[i].lat,
          run.points[i].lon
        );
    cumDist.push(cumDist[i - 1] + seg);
  }
  const lineLen = cumDist[n - 1];
  if (lineLen <= 0) return null;

  // Scale trace cumulative distance to match the run's saved distance when
  // available, so km splits align with the saved distance.
  const distScale = run.distance > 0 ? run.distance / lineLen : 1;
  const clock0 = movingClockMs(run.points[0]);
  const clockEnd = movingClockMs(run.points[n - 1]);
  const span = (clockEnd - clock0) / 1000;
  const timeScale = span > 0 ? raceGhostSeconds(run) / span : 1;
  const time: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const t = ((movingClockMs(run.points[i]) - clock0) / 1000) * timeScale;
    time.push(Math.max(t, i > 0 ? time[i - 1] : 0));
  }

  const distAtTime = (t: number): number => {
    if (t <= 0) return 0;
    if (t >= time[n - 1]) return lineLen * distScale;
    const i = Math.max(1, firstAtLeast(time, t));
    const dt = time[i] - time[i - 1];
    const frac = dt > 0 ? (t - time[i - 1]) / dt : 1;
    return (cumDist[i - 1] + (cumDist[i] - cumDist[i - 1]) * frac) * distScale;
  };

  const timeAtDist = (d: number): number => {
    if (d <= 0) return 0;
    const target = d / distScale;
    if (target >= lineLen) return time[n - 1];
    const i = Math.max(1, firstAtLeast(cumDist, target));
    const dd = cumDist[i] - cumDist[i - 1];
    const frac = dd > 0 ? (target - cumDist[i - 1]) / dd : 1;
    return time[i - 1] + (time[i] - time[i - 1]) * frac;
  };

  return {
    at(clockMs: number): GhostFrame {
      const t = Math.max(0, ((clockMs - clock0) / 1000) * timeScale);
      const covered = distAtTime(t);
      const gapSec = t - splitTimeAtDistance(ghostCurve, covered);
      const ghostCovered = splitDistanceAtTime(ghostCurve, t);
      const ghostAt = timeAtDist(ghostCovered);
      return {
        gapSec,
        ghostClockMs: Math.min(
          clockEnd,
          Math.max(clock0, clock0 + (ghostAt / timeScale) * 1000)
        ),
      };
    },
  };
}
