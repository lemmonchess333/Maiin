/**
 * Runs from Apple Health (Run31): reading Health and saving the runs.
 * The rules for which workouts become runs are pure, in
 * `healthRunImport.ts`; what the account and this phone remember is
 * `healthRunMemory.ts`.
 *
 * A read that fails adds nothing: "could not read" is never "none".
 */
import { auth, db } from "./firebase";
import { logger } from "./logger";
import { addLocalDays, localDateString } from "./dateHelpers";
import { flushQueue, queueDurableWritesBatch } from "./offlineQueue";
import { SAVED_RUNS, type SavedRun } from "./savedRuns";
import { fetchSavedRead } from "./savedSessions";
import {
  isHealthAvailable,
  readRunningWorkouts,
  requestWorkoutsReadPermission,
  type HealthRunningWorkout,
} from "./healthKit";
import {
  candidateOf,
  healthRunDocument,
  isTroposWorkout,
  newHealthRuns,
  type HealthRunCandidate,
  type SavedRunSpan,
} from "./healthRunImport";
import { HEALTH_RUN_LOOK_BACK_DAYS } from "./healthRunRecord";
import {
  judgedHere,
  markAskedHere,
  markJudged,
  readRunImportPrefs,
  tellAddedHealthRuns,
  type RunImportChoice,
} from "./healthRunMemory";

const DAY_MS = 86_400_000;

// ── Reading Health ─────────────────────────────────────────────────────

/** Where the workouts come from: Apple Health on the phone. A seam, so the
 *  web preview can show the same screens with a sample
 *  (`healthRunSample.ts`) and a test can hand in its own. */
export interface HealthRunSource {
  available(): Promise<boolean>;
  /** Ask iOS for the permission. iOS never says it was refused. */
  ask(): Promise<"granted" | "denied">;
  /** Null when Health could not be read. */
  read(start: Date, end: Date): Promise<HealthRunningWorkout[] | null>;
}

export const appleHealthSource: HealthRunSource = {
  available: isHealthAvailable,
  ask: requestWorkoutsReadPermission,
  read: readRunningWorkouts,
};

/** Ask iOS for the permission, and remember this phone asked. */
export async function askForHealthRuns(
  uid: string,
  source: HealthRunSource = appleHealthSource
): Promise<"granted" | "denied"> {
  const answer = await source.ask();
  if (answer === "granted") markAskedHere(uid);
  return answer;
}

/** When a saved run started and ended. Its end is its start and the time
 *  it took, not when Save was tapped, which can be much later. */
export function savedRunSpan(run: SavedRun): SavedRunSpan {
  const saved = run.completedAt.getTime();
  if (!run.startedAt)
    return { id: run.id, start: saved - run.duration * 1000, end: saved };
  const start = run.startedAt.getTime();
  const seconds = Math.max(run.elapsedSeconds ?? 0, run.duration);
  return { id: run.id, start, end: start + seconds * 1000 };
}

export type HealthRunsFound =
  | { state: "unreadable" }
  | {
      state: "read";
      runs: HealthRunCandidate[];
      /** The account's answer, when the account was read on the way
       *  (always, when there are runs). Null: not answered yet. */
      choice?: RunImportChoice | null;
    };

/**
 * The runs in Health that the app does not have, from the last
 * `HEALTH_RUN_LOOK_BACK_DAYS`. Reads Health first, and the account only
 * when Health holds a workout this phone has not judged yet, so an open
 * with nothing new costs one read of the phone. "unreadable" when Health,
 * the account's answer or the saved runs could not be read: nothing is
 * added then, and the next open tries again.
 */
export async function findHealthRuns(
  uid: string,
  {
    now = Date.now(),
    source = appleHealthSource,
  }: { now?: number; source?: HealthRunSource } = {}
): Promise<HealthRunsFound> {
  // Offline, the saved runs come from this phone's copy, which may lack a
  // run recorded on another phone: the same run would be added twice.
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return { state: "unreadable" };
  const start = new Date(now - HEALTH_RUN_LOOK_BACK_DAYS * DAY_MS);
  const end = new Date(now);
  const workouts = await source.read(start, end);
  if (workouts === null) return { state: "unreadable" };

  const judged = judgedHere(uid, now);
  const open = workouts.filter((workout) => {
    if (isTroposWorkout(workout)) return false;
    const run = candidateOf(workout);
    return run !== null && !(run.workoutId in judged);
  });
  if (open.length === 0) return { state: "read", runs: [] };

  const prefs = await readRunImportPrefs(uid);
  if (!prefs) return { state: "unreadable" };
  const window = {
    since: localDateString(addLocalDays(start, -1)),
    until: localDateString(addLocalDays(end, 1)),
  };
  let saved: SavedRun[];
  try {
    // Runs this phone has still to send are in it. An answer from this
    // phone's own copy may lack a run another phone recorded, as offline.
    const read = await fetchSavedRead(SAVED_RUNS, uid, window);
    if (read.fromCache) return { state: "unreadable" };
    saved = read.items;
  } catch (err) {
    logger.warn("[health runs] saved runs not read", err);
    return { state: "unreadable" };
  }
  const runs = newHealthRuns(open, {
    saved: saved.map(savedRunSpan),
    removed: prefs.removed,
  });
  // Everything read and not offered is judged: already saved, removed, or
  // the second copy of a run. It is not looked at again.
  const offered = new Set(runs.map((run) => run.workoutId));
  markJudged(
    uid,
    open
      .map((workout) => candidateOf(workout)?.workoutId)
      .filter((id): id is string => !!id && !offered.has(id))
  );
  return { state: "read", runs, choice: prefs.choice };
}

/**
 * Save the runs. Each is queued on the phone first, so it is the person's
 * run at once and survives a closed app, then sent. `tell` puts them on
 * the list Home says (a run that arrived by itself); a run the person just
 * said yes to needs no telling. Nothing is saved for an account that is no
 * longer the one signed in: Health is the phone's, and the yes was theirs.
 */
export async function addHealthRuns(
  uid: string,
  runs: readonly HealthRunCandidate[],
  {
    weightKg,
    tell,
    now = Date.now(),
  }: { weightKg: number | null | undefined; tell: boolean; now?: number }
): Promise<void> {
  if (runs.length === 0 || auth.currentUser?.uid !== uid) return;
  queueDurableWritesBatch(
    uid,
    runs.map((run) => ({
      collectionPath: `users/${uid}/runs`,
      docId: run.runId,
      data: healthRunDocument(run, { weightKg, addedAt: now }),
    }))
  );
  markJudged(
    uid,
    runs.map((run) => run.workoutId)
  );
  if (tell)
    tellAddedHealthRuns(
      uid,
      runs.map((run) => ({
        runId: run.runId,
        distance: run.distance,
        startedAt: run.startedAt,
        sourceName: run.sourceName,
        recordedByDevice: run.recordedByDevice,
      }))
    );
  if (typeof navigator === "undefined" || navigator.onLine !== false)
    await flushQueue(db, uid).catch(() => {});
}
