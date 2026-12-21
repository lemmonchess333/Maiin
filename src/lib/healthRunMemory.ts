/**
 * Runs from Apple Health (Run31): what the account and this phone
 * remember about it. Reading Health and saving the runs are in
 * `healthRunStore.ts`; the rules for which workouts become runs are in
 * `healthRunImport.ts`. Kept apart from both so that deleting a run
 * (`sessionDelete.ts`) can remember a removal without importing how a run
 * is built.
 *
 * THE ACCOUNT remembers the answer, in `users/{uid}/settings/healthKit`:
 *   - `runImport`: absent before the offer is taken up; "ask" once Health
 *     may be read and the question is still open; "on" after yes; "off"
 *     after no, which the app never asks about again.
 *   - `runImportRemoved`: HealthKit ids of runs the person removed, each
 *     with when, so no phone adds one back.
 *
 * THIS PHONE's memory is `healthRunHere.ts`, re-exported here: the
 * account's answer as the phone last read it, that the phone asked iOS,
 * the workouts it judged, the runs Home has still to say, and the open
 * question's runs.
 */
import { deleteField, doc, getDoc } from "firebase/firestore";
import { db } from "./firebase";
import { setDocGuarded } from "./firestoreWrite";
import { logger } from "./logger";
import { healthWorkoutIdOf, isHealthWorkoutId } from "./healthRunRecord";
import {
  dropAddedHealthRuns,
  markJudged,
  rememberChoiceHere,
  REMOVED_KEPT_MS,
  type RunImportChoice,
} from "./healthRunHere";

export * from "./healthRunHere";

// ── The account's answer ───────────────────────────────────────────────

export interface RunImportPrefs {
  /** Null before the offer has been answered. */
  choice: RunImportChoice | null;
  /** HealthKit ids of runs the person removed. */
  removed: ReadonlySet<string>;
  /** Removed ids old enough that no read can meet them again. */
  stale: readonly string[];
}

/** The settings document as the answer and the removed runs. Pure. */
export function runImportPrefsOf(
  data: unknown,
  now: number = Date.now()
): RunImportPrefs {
  const d = (data && typeof data === "object" ? data : {}) as Record<
    string,
    unknown
  >;
  const choice =
    d.runImport === "ask" || d.runImport === "on" || d.runImport === "off"
      ? d.runImport
      : null;
  const removed = new Set<string>();
  const stale: string[] = [];
  const stored =
    d.runImportRemoved && typeof d.runImportRemoved === "object"
      ? (d.runImportRemoved as Record<string, unknown>)
      : {};
  for (const [id, at] of Object.entries(stored)) {
    if (!isHealthWorkoutId(id)) continue;
    if (typeof at === "number" && now - at > REMOVED_KEPT_MS) stale.push(id);
    else removed.add(id);
  }
  return { choice, removed, stale };
}

function settingsRef(uid: string) {
  return doc(db, "users", uid, "settings", "healthKit");
}

/** The account's answer, or null when it could not be read. */
export async function readRunImportPrefs(
  uid: string
): Promise<RunImportPrefs | null> {
  try {
    const snap = await getDoc(settingsRef(uid));
    const prefs = runImportPrefsOf(snap.exists() ? snap.data() : null);
    rememberChoiceHere(uid, prefs.choice);
    if (prefs.stale.length > 0) {
      const gone = Object.fromEntries(
        prefs.stale.map((id) => [id, deleteField()])
      );
      void setDocGuarded(
        settingsRef(uid),
        { runImportRemoved: gone },
        { merge: true }
      ).catch(() => {});
    }
    return prefs;
  } catch (err) {
    logger.warn("[health runs] settings read failed", err);
    return null;
  }
}

/**
 * Save the answer. Not awaited to the server: the SDK keeps the write on
 * the phone at once and sends it when it can, and the next read here sees
 * it either way.
 */
export function saveRunImportChoice(uid: string, choice: RunImportChoice) {
  rememberChoiceHere(uid, choice);
  void setDocGuarded(
    settingsRef(uid),
    { runImport: choice },
    { merge: true }
  ).catch((err) => logger.warn("[health runs] answer not saved", err));
}

/**
 * Remember that the person removed a run added from Health, so no phone
 * adds it back. A no-op for any other run. Called before the run is
 * deleted (`deleteLoggedSession`).
 */
export function rememberRemovedHealthRun(uid: string, runId: string) {
  const workoutId = healthWorkoutIdOf(runId);
  if (!uid || !workoutId) return;
  markJudged(uid, [workoutId]);
  dropAddedHealthRuns(uid, [runId]);
  void setDocGuarded(
    settingsRef(uid),
    { runImportRemoved: { [workoutId]: Date.now() } },
    { merge: true }
  ).catch((err) => logger.warn("[health runs] removal not saved", err));
}
