/**
 * The finish of a run that never got one: the app was killed or the battery
 * went flat, and nobody came back within the hours it could be carried on
 * with (`RUN_RESUME_MAX_AGE_MS`). It ends where its last write left it, and
 * is reviewed and saved as any finished run. What only the live page knew
 * (the steps done, the readings turned down) is not guessed at.
 */
import { lapMetresFor, SPLIT_LAP_IS_METRIC } from "./distanceUnits";
import {
  calculateSplits,
  movingClockMs,
  totalDistance,
  totalElevationGain,
} from "./gps";
import { manualDistanceMetres } from "./manualDistanceDraft";
import { computeRouteQuality } from "./routeQuality";
import { requiresManualDistance } from "./runGuards";
import { buildManualLapSplits } from "./runLaps";
import type { StoredRun, StoredRunFinish } from "./runResumeStorage";

/** When a cut-off run stopped: its last write for one that was moving. One
 *  left paused went on being written, so it ends where its clock does. */
function endOf(run: StoredRun, elapsed: number): number {
  if (run.cutOff === "moving") return run.lastWriteAt;
  const last = run.points[run.points.length - 1]?.timestamp ?? 0;
  const clock = (run.recordingStartedAt ?? run.startedAt) + elapsed * 1000;
  return Math.min(run.lastWriteAt, Math.max(last, clock));
}

export function finishOfCutOffRun(run: StoredRun): StoredRunFinish {
  const typed = requiresManualDistance(run.config);
  const points = typed ? [] : run.points;
  const draft = run.manualDistanceDraft;
  const distance = !typed
    ? totalDistance(points)
    : ((draft && manualDistanceMetres(draft.raw, draft.unit)) ?? 0);
  const elapsed = Math.floor(run.accumulatedSeconds);
  const lapSplits = buildManualLapSplits(
    run.manualLapAnchors ?? [],
    elapsed,
    distance
  );
  return {
    finishedAt: endOf(run, elapsed),
    distance,
    elapsed,
    splits: calculateSplits(points, SPLIT_LAP_IS_METRIC),
    mileSplits: calculateSplits(points, lapMetresFor("mi")),
    elevationGain: totalElevationGain(points),
    intervalData:
      run.config.activityType === "intervals"
        ? run.config.intervals
        : undefined,
    routeQuality: typed
      ? null
      : computeRouteQuality({
          acceptedAccuracies: points
            .map((p) => p.accuracy)
            .filter((a): a is number => typeof a === "number"),
          rejectedFixCount: 0,
          backgroundGapMs: 0,
          fixTimestamps: points.map(movingClockMs),
        }),
    workPortion: null,
    workHills: null,
    ...(lapSplits.length > 0 ? { lapSplits } : {}),
  };
}
