/**
 * Runs from Apple Health (Run31): the steps that read Health and save
 * runs. The state they move, and its diagram, are `healthRunFlow.ts`.
 * Kept apart from it because these pull in how a run is built and saved;
 * the app loads this file when it first needs a step, not at launch.
 *
 * A step can wait on Health, on iOS's sheet or on the account, and before
 * it saves anything it checks that what it began under still stands
 * (`standing`): the same person signed in, and no answer given since.
 */
import { auth } from "./firebase";
import { isNativePlatform } from "./platform";
import { logger } from "./logger";
import {
  addHealthRuns,
  appleHealthSource,
  askForHealthRuns,
  findHealthRuns,
  type HealthRunSource,
} from "./healthRunStore";
import {
  answersHere,
  readRunImportPrefs,
  runImportChoiceHere,
  saveRunImportChoice,
} from "./healthRunMemory";
import { newHealthRuns } from "./healthRunImport";
import { markSampleSeen, sampleHealthSource } from "./healthRunSample";
import {
  healthRunsBusy,
  healthRunsState,
  primeHealthRuns,
  setHealthRuns,
  settleHealthRuns,
} from "./healthRunFlow";

/** A test's own source, in place of Apple Health. */
let testSource: HealthRunSource | null = null;

function source(): HealthRunSource {
  if (testSource) return testSource;
  return healthRunsState().sample ? sampleHealthSource() : appleHealthSource;
}

/**
 * Whether what a step began under still stands, asked after each wait: this
 * account is still the one signed in, and the person has given no answer
 * since. A read that comes back after "off" must not add what it found, nor
 * put the switch back on.
 */
function standing(uid: string): () => boolean {
  const answers = answersHere();
  return () =>
    healthRunsState().uid === uid &&
    auth.currentUser?.uid === uid &&
    answersHere() === answers;
}

/** A pass is not run more often than this: opening the app and coming
 *  back to it a minute later is one look. */
const PASS_EVERY_MS = 2 * 60_000;
let lastPass: { uid: string; at: number } | null = null;
let passing = false;

/**
 * The signed-in app opened: work out where this account stands, then look
 * for new runs. What the phone already knows was applied before the first
 * paint (`primeHealthRuns`); this asks whether Health is here at all, reads
 * the account when the phone does not know its answer, and runs a pass.
 * The web has only its sample, which `primeHealthRuns` has already set.
 */
export async function openHealthRuns(
  uid: string,
  weightKg: number | null | undefined
): Promise<void> {
  primeHealthRuns(uid);
  if (!isNativePlatform() || healthRunsState().uid !== uid) return;
  if (!(await source().available())) {
    setHealthRuns(uid, { phase: "unavailable" });
    return;
  }
  const known = runImportChoiceHere(uid);
  if (known === undefined || known === null) {
    // New to this phone, or not answered when last read: another phone
    // may have answered since.
    const prefs = await readRunImportPrefs(uid);
    // Unreadable: left as it is, and the next open asks again.
    if (!prefs) return;
    settleHealthRuns(uid, prefs.choice);
  } else if (healthRunsState().phase === "unavailable") {
    settleHealthRuns(uid, known);
  }
  await passHealthRuns(uid, weightKg);
}

/**
 * Look for runs that arrived since the last look. Only for an account
 * this phone may read (`watching`, `waiting`, or `found`, whose runs are
 * read again). Found runs are added and put on Home's line when the
 * answer is yes, and asked about when the question is still open. An
 * unreadable Health changes nothing.
 */
export async function passHealthRuns(
  uid: string,
  weightKg: number | null | undefined,
  now: number = Date.now()
): Promise<void> {
  const before = healthRunsState();
  if (before.uid !== uid || before.sample || passing) return;
  if (
    before.phase !== "watching" &&
    before.phase !== "waiting" &&
    before.phase !== "found"
  )
    return;
  if (lastPass?.uid === uid && now - lastPass.at < PASS_EVERY_MS) return;
  passing = true;
  lastPass = { uid, at: now };
  const stands = standing(uid);
  try {
    const result = await findHealthRuns(uid, { source: source(), now });
    if (result.state !== "read" || !stands() || healthRunsBusy()) return;
    const after = healthRunsState();
    // The account was read on the way: its answer is the newest there is.
    if (result.choice === "off") {
      setHealthRuns(uid, { phase: "off", found: [] });
      return;
    }
    if (result.runs.length === 0) {
      // The runs the question named are gone: added on another phone,
      // recorded in Tropos since, or deleted from Health.
      if (after.phase === "found")
        setHealthRuns(uid, { phase: "waiting", found: [] });
      return;
    }
    if (result.choice === "on") {
      await addHealthRuns(uid, result.runs, { weightKg, tell: true, now });
      // They are being sent: turned off in the meantime, it stays off.
      if (stands()) setHealthRuns(uid, { phase: "watching", found: [] });
    } else {
      setHealthRuns(uid, { phase: "found", found: result.runs });
    }
  } catch (err) {
    logger.warn("[health runs] pass failed", err);
  } finally {
    passing = false;
  }
}

export type LookResult =
  /** Another step is under way: nothing was done. */
  | { outcome: "busy" }
  | { outcome: "unreadable" }
  | { outcome: "none"; on: boolean }
  | { outcome: "found" }
  | { outcome: "added"; count: number };

/**
 * The person asked: Home's offer, or the switch in Settings. Asks iOS for
 * the workouts permission (its own, asked now and not before), reads
 * Health, and then either asks about what it found or, when the answer is
 * already yes (`viaSwitch`, or yes on another phone), adds it.
 */
export async function lookForHealthRuns(
  uid: string,
  {
    weightKg,
    viaSwitch = false,
  }: { weightKg: number | null | undefined; viaSwitch?: boolean }
): Promise<LookResult> {
  const before = healthRunsState();
  if (before.uid !== uid || healthRunsBusy()) return { outcome: "busy" };
  const stands = standing(uid);
  setHealthRuns(uid, { phase: "looking" });
  const back = (): LookResult => {
    setHealthRuns(uid, { phase: before.phase });
    // Not this person's to be told about any more.
    return { outcome: stands() ? "unreadable" : "busy" };
  };
  try {
    if (before.sample) {
      const now = new Date();
      const workouts = await source().read(now, now);
      const runs = newHealthRuns(workouts ?? [], {
        saved: [],
        removed: new Set(),
      });
      setHealthRuns(uid, { phase: "found", found: runs });
      return { outcome: "found" };
    }
    if ((await askForHealthRuns(uid, source())) !== "granted" || !stands())
      return back();
    const result = await findHealthRuns(uid, { source: source() });
    if (result.state !== "read" || !stands()) return back();
    const yes = viaSwitch || result.choice === "on";
    if (result.runs.length === 0) {
      // Health may be read now. Until there is a run to name, the question
      // stays open; the switch has already answered it.
      saveRunImportChoice(uid, yes ? "on" : "ask");
      setHealthRuns(uid, { phase: yes ? "watching" : "waiting", found: [] });
      return { outcome: "none", on: yes };
    }
    if (!yes) {
      saveRunImportChoice(uid, "ask");
      setHealthRuns(uid, { phase: "found", found: result.runs });
      return { outcome: "found" };
    }
    saveRunImportChoice(uid, "on");
    setHealthRuns(uid, { phase: "adding" });
    await addHealthRuns(uid, result.runs, { weightKg, tell: false });
    setHealthRuns(uid, { phase: "watching", found: [] });
    return { outcome: "added", count: result.runs.length };
  } catch (err) {
    logger.warn("[health runs] look failed", err);
    return back();
  }
}

/**
 * The answer to "Found 3 runs. Add them?". Yes adds them and turns adding
 * on from then; no adds none and is not asked again. Returns how many were
 * added, or null when adding failed and the question still stands.
 *
 * The question can be days old, so yes looks again and adds what it named
 * that is still to add: a run may have been added on another phone since,
 * and removed there. One that has arrived since is left to the next pass.
 */
export async function answerHealthRuns(
  uid: string,
  yes: boolean,
  weightKg: number | null | undefined
): Promise<number | null> {
  const before = healthRunsState();
  if (before.uid !== uid || before.phase !== "found") return null;
  const runs = before.found;
  if (before.sample) {
    markSampleSeen(uid);
    // The preview goes on to show Home's line, with the newest sample run
    // as the one that "arrived".
    const last = runs[runs.length - 1];
    setHealthRuns(uid, {
      phase: "unavailable",
      found: [],
      added:
        yes && last
          ? [
              {
                runId: last.runId,
                distance: last.distance,
                startedAt: last.startedAt,
                sourceName: last.sourceName,
                recordedByDevice: last.recordedByDevice,
              },
            ]
          : [],
    });
    return yes ? runs.length : 0;
  }
  if (!yes) {
    saveRunImportChoice(uid, "off");
    setHealthRuns(uid, { phase: "off", found: [] });
    return 0;
  }
  const stands = standing(uid);
  const back = () => {
    setHealthRuns(uid, { phase: "found" });
    return null;
  };
  setHealthRuns(uid, { phase: "adding" });
  let adding: typeof runs;
  try {
    const now = await findHealthRuns(uid, { source: source() });
    if (now.state !== "read" || !stands()) return back();
    const named = new Set(runs.map((run) => run.runId));
    adding = now.runs.filter((run) => named.has(run.runId));
    await addHealthRuns(uid, adding, { weightKg, tell: false });
  } catch (err) {
    logger.warn("[health runs] add failed", err);
    return back();
  }
  if (!stands()) return back();
  saveRunImportChoice(uid, "on");
  setHealthRuns(uid, { phase: "watching", found: [] });
  return adding.length;
}

/** For tests: a source in place of Apple Health, and no pass remembered. */
export function resetHealthRunSteps(next: HealthRunSource | null = null) {
  testSource = next;
  lastPass = null;
  passing = false;
}
