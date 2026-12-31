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
 *     with when, so no phone adds one back. The save queue reads it too
 *     (`offlineQueue.ts`), for an add that was still waiting to be sent.
 *
 * THIS PHONE's memory is `healthRunHere.ts`, re-exported here: the
 * account's answer as the phone last read it, that the phone asked iOS,
 * the workouts it judged, the runs Home has still to say, and the open
 * question's runs.
 */
import {
  deleteField,
  doc,
  getDocFromServer,
  writeBatch,
  type DocumentReference,
  type WriteBatch,
} from "firebase/firestore";
import { db } from "./firebase";
import { setDocGuarded } from "./firestoreWrite";
import { logger } from "./logger";
import { isHealthWorkoutId } from "./healthRunRecord";
import {
  answerHere,
  answersHere,
  dropAddedHealthRuns,
  markJudged,
  offConfirmed,
  offUnconfirmed,
  rememberChoiceHere,
  runImportChoiceHere,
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

/**
 * The account's answer, or null when it could not be read. The server's,
 * never this phone's copy of it: another phone may have turned it off, or
 * removed a run, since that copy was made.
 *
 * An answer given here while the read was on its way is newer than what
 * the read brings back, and an Off the account has not confirmed stands
 * over the account's old yes and is sent again.
 */
export async function readRunImportPrefs(
  uid: string
): Promise<RunImportPrefs | null> {
  const asked = answersHere();
  try {
    const snap = await getDocFromServer(settingsRef(uid));
    const prefs = runImportPrefsOf(snap.exists() ? snap.data() : null);
    if (answersHere() !== asked) {
      prefs.choice = runImportChoiceHere(uid) ?? prefs.choice;
    } else if (offUnconfirmed(uid)) {
      if (prefs.choice === "off") offConfirmed(uid);
      else sendChoice(uid, "off");
      prefs.choice = "off";
    }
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

/** Send the answer to the account, and let go of an Off held here once the
 *  account has it. */
function sendChoice(uid: string, choice: RunImportChoice) {
  const sent = answersHere();
  void setDocGuarded(settingsRef(uid), { runImport: choice }, { merge: true })
    .then(() => {
      if (choice === "off" && answersHere() === sent) offConfirmed(uid);
    })
    .catch((err) => logger.warn("[health runs] answer not saved", err));
}

/**
 * Save the answer. Not awaited to the server: the SDK keeps the write on
 * the phone at once and sends it when it can, and the next read here sees
 * it either way.
 */
export function saveRunImportChoice(uid: string, choice: RunImportChoice) {
  answerHere(uid, choice);
  sendChoice(uid, choice);
}

/**
 * Delete a run added from Health, and remember on the account that the
 * person removed it, so no phone adds it back: one write, so neither lands
 * without the other. A phone with an add of it still to send reads the
 * same record before it saves (`offlineQueue.ts`).
 */
export async function removeHealthRun(
  uid: string,
  workoutId: string,
  run: DocumentReference,
  /** Goes in the same commit: the shoe's distance, on a delete. */
  alongside?: (batch: WriteBatch) => void
): Promise<void> {
  markJudged(uid, [workoutId]);
  dropAddedHealthRuns(uid, [run.id]);
  const batch = writeBatch(db);
  batch.set(
    settingsRef(uid),
    { runImportRemoved: { [workoutId]: Date.now() } },
    { merge: true }
  );
  batch.delete(run);
  alongside?.(batch);
  await batch.commit();
}
