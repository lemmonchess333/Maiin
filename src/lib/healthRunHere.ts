/**
 * Runs from Apple Health (Run31): what THIS PHONE remembers, under the
 * account's uid, with nothing that reaches the account. Kept apart from
 * `healthRunMemory.ts` (the account's answer, in Firestore) so the first
 * frame can draw Home's line from it without loading the database
 * (`healthRunFlow.ts` is in the app's first load). Six things:
 *   - the account's answer as this phone last read it;
 *   - an Off given here that the account has not confirmed;
 *   - that it asked iOS for the workouts permission. The answer is the
 *     account's, but the permission is the phone's: a new or reinstalled
 *     phone has to ask again before it can read anything;
 *   - the workouts it has already judged (added, a copy of a saved run,
 *     removed), so opening the app reads Health and nothing else when
 *     nothing is new;
 *   - the runs it added that Home has not yet said (Run31 call 2: never
 *     added without that line);
 *   - the runs the open question names ("Found 3 runs. Add them?"), so
 *     the question is on Home when the app opens and not a moment after.
 */
import {
  readJson,
  readString,
  remove,
  scopedKey,
  writeJson,
  writeString,
} from "./localStore";
import {
  HEALTH_RUN_LOOK_BACK_DAYS,
  healthRunId,
  isHealthWorkoutId,
  type HealthRunCandidate,
} from "./healthRunRecord";

const DAY_MS = 86_400_000;

/** The account's answer: "ask" once Health may be read and the question
 *  is still open, "on" after yes, "off" after no. */
export type RunImportChoice = "ask" | "on" | "off";

/** A removed or judged run is remembered for as long as a read could find
 *  it again: the look-back, and a week more. */
export const REMOVED_KEPT_MS = (HEALTH_RUN_LOOK_BACK_DAYS + 7) * DAY_MS;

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

export function rememberChoiceHere(
  uid: string,
  choice: RunImportChoice | null
) {
  writeString(choiceKey(uid), choice ?? "none");
}

const offKey = (uid: string) => scopedKey("tropos:health-runs-off:v1", uid);
/** The same, for a phone whose storage would not take it. */
const offThisLaunch = new Set<string>();
/** How many answers have been given here since the app opened. */
let answers = 0;

/**
 * The person has just answered, on this phone. It stands from now: what a
 * step that began before it brings back is judged by `answersHere`, and an
 * Off is held here until the account confirms it (`offConfirmed`), so a
 * save that fails cannot leave the account's old yes to turn it back on.
 */
export function answerHere(uid: string, choice: RunImportChoice) {
  answers++;
  if (choice === "off") {
    offThisLaunch.add(uid);
    writeString(offKey(uid), "1");
  } else {
    offConfirmed(uid);
  }
  rememberChoiceHere(uid, choice);
}

/** Moves on with every answer given here: a step compares it, before it
 *  saves anything, with what it was when the step began. */
export function answersHere(): number {
  return answers;
}

/** An Off given here that the account has not confirmed. */
export function offUnconfirmed(uid: string): boolean {
  return offThisLaunch.has(uid) || readString(offKey(uid)) === "1";
}

export function offConfirmed(uid: string) {
  offThisLaunch.delete(uid);
  remove(offKey(uid));
}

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

const foundKey = (uid: string) => scopedKey("tropos:health-runs-found:v1", uid);

/** A stored run of the open question, as the app wrote it. Anything else
 *  is dropped: yes would save it to the account as a run. */
function isFoundRun(value: unknown): value is HealthRunCandidate {
  if (!value || typeof value !== "object") return false;
  const run = value as HealthRunCandidate;
  return (
    typeof run.workoutId === "string" &&
    isHealthWorkoutId(run.workoutId) &&
    run.runId === healthRunId(run.workoutId) &&
    [run.startedAt, run.finishedAt, run.distance, run.duration].every(
      (n) => typeof n === "number" && Number.isFinite(n) && n > 0
    ) &&
    run.finishedAt > run.startedAt &&
    typeof run.sourceName === "string" &&
    typeof run.sourceId === "string" &&
    typeof run.recordedByDevice === "boolean" &&
    typeof run.typedByHand === "boolean" &&
    typeof run.indoor === "boolean"
  );
}

/** The runs the open question names, as this phone last read them. The
 *  next read of Health replaces them. */
export function foundHealthRunsHere(uid: string): HealthRunCandidate[] {
  const stored = readJson<unknown>(foundKey(uid), []);
  return Array.isArray(stored) ? stored.filter(isFoundRun) : [];
}

/** Keep the question's runs, or with none, forget them: answered, or no
 *  longer there to add. */
export function rememberFoundHealthRuns(
  uid: string,
  runs: readonly HealthRunCandidate[]
) {
  if (runs.length === 0) remove(foundKey(uid));
  else writeJson(foundKey(uid), runs);
}
