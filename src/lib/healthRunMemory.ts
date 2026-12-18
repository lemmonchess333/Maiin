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
 * THIS PHONE remembers four things, each under the account's uid:
 *   - that it asked iOS for the workouts permission. The answer above is
 *     the account's, but the permission is the phone's: a new or
 *     reinstalled phone has to ask again before it can read anything.
 *   - the account's answer as it last read it, so opening the app draws
 *     Home's line without waiting for the account.
 *   - the workouts it has already judged (added, a copy of a saved run,
 *     removed), so opening the app reads Health and nothing else when
 *     nothing is new.
 *   - the runs it added that Home has not yet said (Run31 call 2: never
 *     added without that line).
 */
import { deleteField, doc, getDoc } from "firebase/firestore";
import { db } from "./firebase";
import { setDocGuarded } from "./firestoreWrite";
import { logger } from "./logger";
import {
  readJson,
  readString,
  scopedKey,
  writeJson,
  writeString,
} from "./localStore";
import {
  HEALTH_RUN_LOOK_BACK_DAYS,
  healthWorkoutIdOf,
  isHealthWorkoutId,
} from "./healthRunRecord";

const DAY_MS = 86_400_000;

// ── The account's answer ───────────────────────────────────────────────

export type RunImportChoice = "ask" | "on" | "off";

export interface RunImportPrefs {
  /** Null before the offer has been answered. */
  choice: RunImportChoice | null;
  /** HealthKit ids of runs the person removed. */
  removed: ReadonlySet<string>;
  /** Removed ids old enough that no read can meet them again. */
  stale: readonly string[];
}

/** A removed run is remembered for as long as a read could find it again:
 *  the look-back, and a week more. */
const REMOVED_KEPT_MS = (HEALTH_RUN_LOOK_BACK_DAYS + 7) * DAY_MS;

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

const choiceKey = (uid: string) =>
  scopedKey("tropos:health-runs-choice:v1", uid);

/**
 * The account's answer as this phone last knew it: null when the account
 * had not answered, undefined when this phone has never read it. A copy
 * for drawing the first frame; the account is the answer.
 */
export function runImportChoiceHere(
  uid: string
): RunImportChoice | null | undefined {
  const stored = readString(choiceKey(uid));
  if (stored === "ask" || stored === "on" || stored === "off") return stored;
  return stored === "none" ? null : undefined;
}

function rememberChoiceHere(uid: string, choice: RunImportChoice | null) {
  writeString(choiceKey(uid), choice ?? "none");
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

// ── This phone ─────────────────────────────────────────────────────────

const askedKey = (uid: string) => scopedKey("tropos:health-runs-asked:v1", uid);
const judgedKey = (uid: string) =>
  scopedKey("tropos:health-runs-judged:v1", uid);
const addedKey = (uid: string) => scopedKey("tropos:health-runs-added:v1", uid);

/** Has this phone asked iOS for the workouts permission, for this account? */
export function askedHealthRunsHere(uid: string): boolean {
  return readString(askedKey(uid)) === "1";
}

export function markAskedHere(uid: string) {
  writeString(askedKey(uid), "1");
}

/** HealthKit id → when this phone judged it. Old ones are let go: a
 *  workout older than the look-back is never read again. */
export function judgedHere(uid: string, now: number): Record<string, number> {
  const stored = readJson<Record<string, number>>(judgedKey(uid), {});
  const kept: Record<string, number> = {};
  for (const [id, at] of Object.entries(stored ?? {})) {
    if (typeof at === "number" && now - at <= REMOVED_KEPT_MS) kept[id] = at;
  }
  return kept;
}

export function markJudged(uid: string, workoutIds: readonly string[]) {
  if (workoutIds.length === 0) return;
  const now = Date.now();
  const judged = judgedHere(uid, now);
  for (const id of workoutIds) judged[id] = now;
  writeJson(judgedKey(uid), judged);
}

/** A run this phone added that Home has still to say. */
export interface AddedHealthRun {
  runId: string;
  /** Metres. */
  distance: number;
  /** ms */
  startedAt: number;
  sourceName: string;
  recordedByDevice: boolean;
}

const addedListeners = new Set<() => void>();

/** Home's line listens here, so it changes as runs are added or removed. */
export function subscribeAddedHealthRuns(listener: () => void): () => void {
  addedListeners.add(listener);
  return () => addedListeners.delete(listener);
}

/** The runs this phone added that Home has still to say, oldest first. */
export function addedHealthRuns(uid: string): AddedHealthRun[] {
  const stored = readJson<unknown>(addedKey(uid), []);
  if (!Array.isArray(stored)) return [];
  return stored.filter(
    (run): run is AddedHealthRun =>
      !!run &&
      typeof run === "object" &&
      typeof (run as AddedHealthRun).runId === "string" &&
      typeof (run as AddedHealthRun).distance === "number" &&
      typeof (run as AddedHealthRun).startedAt === "number"
  );
}

function writeAdded(uid: string, runs: readonly AddedHealthRun[]) {
  writeJson(addedKey(uid), runs);
  addedListeners.forEach((listener) => listener());
}

/** Put runs this phone just added on the list Home says. One already on
 *  it is not listed twice. */
export function tellAddedHealthRuns(
  uid: string,
  runs: readonly AddedHealthRun[]
) {
  const current = addedHealthRuns(uid);
  const known = new Set(current.map((run) => run.runId));
  const fresh = runs.filter((run) => !known.has(run.runId));
  if (fresh.length > 0) writeAdded(uid, [...current, ...fresh]);
}

/** Home has said them, or the person removed them: off the list. With no
 *  ids, all of them. */
export function dropAddedHealthRuns(uid: string, runIds?: readonly string[]) {
  const current = addedHealthRuns(uid);
  if (current.length === 0) return;
  const gone = runIds ? new Set(runIds) : null;
  writeAdded(uid, gone ? current.filter((run) => !gone.has(run.runId)) : []);
}
