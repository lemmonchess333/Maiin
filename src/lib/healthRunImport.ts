/**
 * Runs from Apple Health (Run31): which Health workouts become runs, and
 * the run each becomes.
 *
 * Asked once, then added as they arrive. The rules, all pure here:
 *
 *  - NEVER TWICE. A workout Tropos wrote to Health itself is not read back
 *    (`isTroposWorkout`). One that overlaps a saved run by more than half
 *    the shorter of the two is that run, as a GPX of a run already saved is
 *    (`gpxImport.ts`). One the person removed stays removed. Two copies of
 *    one run in Health (the watch's, and an app's copy of it) add one. The
 *    run's id is the workout's HealthKit id, so two phones add it once.
 *  - WHO RECORDED IT. `recordedByDevice` is true only when HealthKit does
 *    not mark the workout as entered by hand and its source is Apple's own
 *    recorder, an Apple Watch or an iPhone. A workout another app wrote
 *    cannot be told from one typed into that app, so it reads as not
 *    recorded by a device. The server reads the flag: such a run is the
 *    person's own record and counts in nothing other people see
 *    (`isSharedEligible`, `functions/lib/runEligibility.js`).
 *  - ITS ENERGY IS TROPOS'S. Calories are estimated as for any run; Health's
 *    figure is never read (ADR-0007: Health energy never reaches the
 *    calorie target).
 *
 * The plugin gives no route, so an added run has no map, splits or best
 * efforts. What a saved run keeps of its workout is `healthRunRecord.ts`;
 * reading Health and saving are `healthRunStore.ts`; what the account and
 * the phone remember is `healthRunMemory.ts`; the contract is in
 * `docs/data-model.md`.
 */
import type { HealthRunningWorkout } from "./healthKit";
import { estimateRunCalories } from "./gps";
import { runDocument, type FinishedRun } from "./runCompletion";
import {
  healthRunId,
  isHealthWorkoutId,
  type HealthImport,
} from "./healthRunRecord";

/** The app's own floor for a run that counts (`isVolumeEligible`): a
 *  shorter Health workout would be saved as a run that counts nowhere. */
const MIN_METRES = 50;
const MIN_SECONDS = 30;

/** A Health workout the app can add as a run. */
export interface HealthRunCandidate {
  runId: string;
  workoutId: string;
  /** ms */
  startedAt: number;
  /** ms */
  finishedAt: number;
  /** Metres. */
  distance: number;
  /** Seconds moving, pauses out. */
  duration: number;
  sourceName: string;
  sourceId: string;
  recordedByDevice: boolean;
  /** HealthKit marks it as entered by hand. */
  typedByHand: boolean;
  /** HealthKit marks it as an indoor run. */
  indoor: boolean;
}

/** HealthKit's yes, as the plugin hands a Bool over: an NSNumber's "1". */
function marked(value: string | undefined): boolean {
  return value === "1" || value === "true";
}

/**
 * A workout Tropos wrote to Health itself: the phone app's or the Watch
 * app's (`com.tropos.app`, `com.tropos.app.watchkitapp`), or one that
 * carries the sync identifier `HealthWorkoutStore.swift` writes. Never
 * read back in, whatever the export ledger says of it.
 */
export function isTroposWorkout(workout: HealthRunningWorkout): boolean {
  const source = workout.sourceId ?? "";
  return (
    source === "com.tropos.app" ||
    source.startsWith("com.tropos.app.") ||
    (workout.metadata?.HKMetadataKeySyncIdentifier ?? "").startsWith(
      "tropos.run."
    )
  );
}

/** HealthKit marks the workout as entered by hand. */
export function typedByHand(workout: HealthRunningWorkout): boolean {
  return marked(workout.metadata?.HKWasUserEntered);
}

/**
 * Did an Apple Watch or an iPhone record it? HealthKit gives a device of
 * Apple's a source id of `com.apple.health.` and the device's own id; the
 * Health app, where a workout is typed in, is `com.apple.Health`, with a
 * capital. Every other source is an app, which can write a workout it
 * recorded or one typed into it, and HealthKit does not say which.
 */
export function recordedByDevice(workout: HealthRunningWorkout): boolean {
  return (
    !typedByHand(workout) &&
    (workout.sourceId ?? "").startsWith("com.apple.health.")
  );
}

/** The workout as a run the app could add, or null when it is not one:
 *  no HealthKit id, no readable times, or under the app's floor. */
export function candidateOf(
  workout: HealthRunningWorkout
): HealthRunCandidate | null {
  const workoutId = (workout.platformId ?? "").trim().toLowerCase();
  if (!isHealthWorkoutId(workoutId)) return null;
  const startedAt = Date.parse(workout.startDate);
  const finishedAt = Date.parse(workout.endDate);
  if (
    !Number.isFinite(startedAt) ||
    !Number.isFinite(finishedAt) ||
    finishedAt <= startedAt
  )
    return null;
  const wallSeconds = (finishedAt - startedAt) / 1000;
  const distance = workout.totalDistance;
  if (
    typeof distance !== "number" ||
    !Number.isFinite(distance) ||
    distance < MIN_METRES
  )
    return null;
  // HealthKit's duration has the pauses out. One it does not give, or one
  // longer than the workout lasted, is read as the time it lasted.
  const given = workout.duration;
  const duration = Math.round(
    typeof given === "number" && given > 0 && given <= wallSeconds + 2
      ? given
      : wallSeconds
  );
  if (duration < MIN_SECONDS) return null;
  return {
    runId: healthRunId(workoutId),
    workoutId,
    startedAt,
    finishedAt,
    distance: Math.round(distance),
    duration,
    sourceName: (workout.sourceName ?? "").trim().slice(0, 80),
    sourceId: (workout.sourceId ?? "").trim().slice(0, 160),
    recordedByDevice: recordedByDevice(workout),
    typedByHand: typedByHand(workout),
    indoor: marked(workout.metadata?.HKIndoorWorkout),
  };
}

/** When a saved run started and ended, for telling one run from two. */
export interface SavedRunSpan {
  id: string;
  /** ms */
  start: number;
  /** ms */
  end: number;
}

/** The same run: the two overlap by more than half the shorter of them. */
function sameRun(
  a: { start: number; end: number },
  b: { start: number; end: number }
): boolean {
  const shorter = Math.min(a.end - a.start, b.end - b.start);
  const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  return shorter > 0 && overlap > shorter / 2;
}

const spanOf = (run: HealthRunCandidate) => ({
  start: run.startedAt,
  end: run.finishedAt,
});

/**
 * The Health workouts to add: every running workout that is a run by the
 * app's floor, less the ones Tropos wrote, the ones already saved (by id,
 * or the same run by its time), the ones the person removed, and the
 * second copy of a run Health holds twice. Of two copies the one a device
 * recorded is kept, then the longer. Oldest first.
 */
export function newHealthRuns(
  workouts: readonly HealthRunningWorkout[],
  known: {
    saved: readonly SavedRunSpan[];
    /** HealthKit ids of runs the person removed. */
    removed: ReadonlySet<string>;
  }
): HealthRunCandidate[] {
  const savedIds = new Set(known.saved.map((run) => run.id));
  const fresh = workouts
    .filter((workout) => !isTroposWorkout(workout))
    .map(candidateOf)
    .filter((run): run is HealthRunCandidate => run !== null)
    .filter(
      (run) =>
        !savedIds.has(run.runId) &&
        !known.removed.has(run.workoutId) &&
        !known.saved.some((saved) => sameRun(saved, spanOf(run)))
    );
  const byTrust = [...fresh].sort(
    (a, b) =>
      Number(b.recordedByDevice) - Number(a.recordedByDevice) ||
      b.duration - a.duration ||
      a.workoutId.localeCompare(b.workoutId)
  );
  const kept: HealthRunCandidate[] = [];
  const keptIds = new Set<string>();
  for (const run of byTrust) {
    if (keptIds.has(run.workoutId)) continue;
    if (kept.some((other) => sameRun(spanOf(other), spanOf(run)))) continue;
    kept.push(run);
    keptIds.add(run.workoutId);
  }
  return kept.sort((a, b) => a.startedAt - b.startedAt);
}

/**
 * The run document a Health workout is saved as: `runDocument`'s, with no
 * trace, and what the app keeps about the workout under `healthImport`.
 * Typed by hand, it is a manual run, as one typed into Tropos is, so its
 * bests stay with the typed ones; indoors, it is a treadmill run.
 */
export function healthRunDocument(
  run: HealthRunCandidate,
  {
    weightKg,
    addedAt,
  }: { weightKg: number | null | undefined; addedAt: number }
) {
  const weight =
    typeof weightKg === "number" && Number.isFinite(weightKg) && weightKg > 20
      ? weightKg
      : 75;
  const finished: FinishedRun = {
    points: [],
    startedAt: run.startedAt,
    recordingStartedAt: run.startedAt,
    finishedAt: run.finishedAt,
    heartRate: null,
    distance: run.distance,
    elapsed: run.duration,
    avgPaceSeconds: (run.duration / run.distance) * 1000,
    calories: estimateRunCalories(run.distance, weight),
    elevationGain: 0,
    splits: [],
    runConfig: null,
    notes: "",
    relativeEffort: null,
    paceVerdictTone: null,
    isInvalid: false,
    invalidReason: null,
    routeQuality: null,
    shoeId: null,
    bestEfforts: [],
  };
  const healthImport: HealthImport = {
    workoutId: run.workoutId,
    sourceName: run.sourceName,
    sourceId: run.sourceId,
    recordedByDevice: run.recordedByDevice,
    addedAt,
  };
  return {
    ...runDocument(finished, new Date(run.finishedAt)),
    ...(run.typedByHand ? { activityType: "manual" as const } : {}),
    ...(run.indoor && !run.typedByHand ? { place: "treadmill" as const } : {}),
    healthImport,
  };
}
