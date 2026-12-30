/**
 * Runs from Apple Health (Run31): where a person is with it, as one state
 * that Home's line, Settings and the app-open pass all read.
 *
 *   unknown ──▶ unavailable                 no Health here, no sample
 *      │
 *      ├──▶ offer ──look──▶ looking ──▶ found ──yes──▶ adding ──▶ watching
 *      │      ▲                │           │no
 *      │      └── unreadable ──┤           ▼
 *      │                       └─none──▶ waiting ──(a pass finds runs)──▶ found
 *      ├──▶ waiting            Health may be read, the question is open
 *      ├──▶ found              the question, kept on the phone until answered
 *      ├──▶ watching           yes: a pass adds what arrives, and Home says it
 *      └──▶ off                no: only the switch in Settings turns it on
 *
 * `offer` is also where a phone that has not asked iOS yet stands, whatever
 * the account answered on another phone: the permission is the phone's.
 * The Settings switch is itself the yes, so it goes from any state through
 * `looking` to `watching` with no question.
 *
 * This file is the state and the moves that need nothing read: it is in
 * the app's first load, so Home draws its line when it opens and not a
 * moment after. The steps that read Health and save runs are
 * `healthRunSteps.ts`, loaded when first needed.
 *
 * On the web there is no Apple Health. A sample stands in for it
 * (`healthRunSample.ts`) so the question and Home's line can be reviewed;
 * it reads nothing from the account and saves nothing to it.
 */
import { isNativePlatform } from "./platform";
import {
  addedHealthRuns,
  answerHere,
  answersHere,
  askedHealthRunsHere,
  dropAddedHealthRuns,
  foundHealthRunsHere,
  rememberFoundHealthRuns,
  runImportChoiceHere,
  subscribeAddedHealthRuns,
  type AddedHealthRun,
  type RunImportChoice,
} from "./healthRunHere";

/** The account's side of the answer, in Firestore: loaded when it is
 *  read or saved, so the app's first load carries no database. */
const loadAccountMemory = () => import("./healthRunMemory");
import type { HealthRunCandidate } from "./healthRunRecord";
import {
  markSampleSeen,
  sampleAllowedHere,
  sampleSeenHere,
} from "./healthRunSample";

export type HealthRunsPhase =
  | "unknown"
  | "unavailable"
  | "offer"
  | "looking"
  | "found"
  | "adding"
  | "waiting"
  | "watching"
  | "off";

export interface HealthRunsState {
  /** Whose this is. Another account on the phone starts from `unknown`. */
  uid: string | null;
  phase: HealthRunsPhase;
  /** The web's sample, not Apple Health. */
  sample: boolean;
  /** The runs the question names. */
  found: readonly HealthRunCandidate[];
  /** Runs that arrived by themselves and Home has still to say. */
  added: readonly AddedHealthRun[];
}

/** Nobody's: signed out, or before the account's state is worked out. */
export const NO_HEALTH_RUNS: HealthRunsState = {
  uid: null,
  phase: "unknown",
  sample: false,
  found: [],
  added: [],
};

let state: HealthRunsState = NO_HEALTH_RUNS;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

export function healthRunsState(): HealthRunsState {
  return state;
}

export function subscribeHealthRuns(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** A step is under way; nothing else may move the state until it ends. */
export function healthRunsBusy(): boolean {
  return state.phase === "looking" || state.phase === "adding";
}

/**
 * Move the state, for the account it belongs to. False when the account
 * changed while the caller waited: its answer is not this account's. The
 * question's runs are kept on the phone as they change, so the question
 * is still there when the app is next opened.
 */
export function setHealthRuns(
  uid: string,
  next: Partial<Omit<HealthRunsState, "uid" | "sample">>
): boolean {
  if (state.uid !== uid) return false;
  state = { ...state, ...next };
  if (next.found && !state.sample) rememberFoundHealthRuns(uid, next.found);
  emit();
  return true;
}

subscribeAddedHealthRuns(() => {
  const { uid, sample } = state;
  if (uid && !sample) setHealthRuns(uid, { added: addedHealthRuns(uid) });
});

/**
 * The phase the account's answer and this phone give. Pure.
 * `askedHere`: this phone has asked iOS for the workouts permission.
 * `found`: how many runs the open question names.
 */
export function settledPhase(
  choice: RunImportChoice | null,
  askedHere: boolean,
  found: number
): HealthRunsPhase {
  if (choice === "off") return "off";
  if (choice === null || !askedHere) return "offer";
  if (choice === "on") return "watching";
  return found > 0 ? "found" : "waiting";
}

function settled(
  uid: string,
  choice: RunImportChoice | null
): Pick<HealthRunsState, "phase" | "found" | "added"> {
  const asked = askedHealthRunsHere(uid);
  const found = choice === "ask" && asked ? foundHealthRunsHere(uid) : [];
  return {
    phase: settledPhase(choice, asked, found.length),
    found,
    added: addedHealthRuns(uid),
  };
}

/** Put the state where the account's answer says, unless a step is under
 *  way or this is the web's sample. */
export function settleHealthRuns(uid: string, choice: RunImportChoice | null) {
  if (state.uid !== uid || state.sample || healthRunsBusy()) return;
  setHealthRuns(uid, settled(uid, choice));
}

/**
 * Start this account from what the phone already knows, with nothing
 * awaited: the answer as last read, the open question, the runs still to
 * say. Called before the first paint of the signed-in app. An account new
 * to this phone stays `unknown` until `openHealthRuns` has read it.
 */
export function primeHealthRuns(uid: string) {
  if (state.uid === uid) return;
  state = { ...NO_HEALTH_RUNS, uid };
  if (!isNativePlatform()) {
    const sample = sampleAllowedHere();
    state = {
      ...state,
      sample,
      phase: sample && !sampleSeenHere(uid) ? "offer" : "unavailable",
    };
  } else {
    const known = runImportChoiceHere(uid);
    if (known !== undefined) state = { ...state, ...settled(uid, known) };
  }
  emit();
}

/**
 * Read the account's answer again and settle on it: Settings does this
 * when it opens, since the answer may have changed on another phone and
 * a pass only reads the account when Health holds something new.
 */
export async function refreshHealthRuns(uid: string): Promise<void> {
  if (state.uid !== uid || state.sample || state.phase === "unavailable")
    return;
  const { readRunImportPrefs } = await loadAccountMemory();
  const prefs = await readRunImportPrefs(uid);
  if (prefs) settleHealthRuns(uid, prefs.choice);
}

/** The person closed Home's offer, or turned the switch off: no. Runs
 *  already added stay. */
export function turnOffHealthRuns(uid: string) {
  if (state.uid !== uid || healthRunsBusy()) return;
  if (state.sample) {
    markSampleSeen(uid);
    setHealthRuns(uid, { phase: "unavailable", found: [] });
    return;
  }
  /* This phone knows at once, and holds it until the account does; the
     account as soon as its module is in. */
  answerHere(uid, "off");
  setHealthRuns(uid, { phase: "off", found: [] });
  const told = answersHere();
  void loadAccountMemory().then(({ saveRunImportChoice }) => {
    // Unless they have changed their mind while it loaded.
    if (answersHere() === told) saveRunImportChoice(uid, "off");
  });
}

/** Home has said the added runs. */
export function acknowledgeAddedHealthRuns(uid: string) {
  if (state.uid !== uid) return;
  if (state.sample) setHealthRuns(uid, { added: [] });
  else dropAddedHealthRuns(uid);
}

/** A sample run "removed": nothing was saved, so it only leaves the line.
 *  A real one is deleted as any run is (`deleteLoggedSession`). */
export function dropSampleRun(uid: string, runId: string) {
  if (state.uid !== uid || !state.sample) return;
  setHealthRuns(uid, {
    added: state.added.filter((run) => run.runId !== runId),
  });
}

/** Settings' "See a sample": the web's walk through the question again. */
export function replaySample(uid: string) {
  if (state.uid !== uid || !state.sample || healthRunsBusy()) return;
  setHealthRuns(uid, { phase: "offer", found: [], added: [] });
}

/** For tests: back to nobody's. */
export function resetHealthRunsFlow() {
  state = NO_HEALTH_RUNS;
  emit();
}
