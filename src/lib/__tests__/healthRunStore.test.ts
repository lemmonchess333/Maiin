// @vitest-environment jsdom
/**
 * Runs from Apple Health (Run31): reading Health, saving the runs, and what
 * the account and the phone remember. Health is a fake source handed in;
 * Firestore is the one fake (ADR-0009), so what is asserted is the
 * documents that exist afterwards and the reads that were paid for.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp, type Firestore } from "firebase/firestore";
import {
  allPaths,
  failNextFirestore,
  readDoc,
  readLog,
  resetFirestore,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";

vi.mock("firebase/firestore");
const { auth, db } = vi.hoisted(() => ({
  auth: { currentUser: { uid: "ana" } as { uid: string } | null },
  db: {} as Firestore,
}));
vi.mock("@/lib/firebase", () => ({ auth, db }));
vi.mock("@/lib/errorReporting", () => ({ captureError: vi.fn() }));

import {
  addHealthRuns,
  askForHealthRuns,
  findHealthRuns,
  savedRunSpan,
  type HealthRunSource,
} from "../healthRunStore";
import {
  addedHealthRuns,
  askedHealthRunsHere,
  dropAddedHealthRuns,
  foundHealthRunsHere,
  readRunImportPrefs,
  rememberFoundHealthRuns,
  runImportChoiceHere,
  runImportPrefsOf,
  saveRunImportChoice,
  subscribeAddedHealthRuns,
} from "../healthRunMemory";
import { HEALTH_RUN_LOOK_BACK_DAYS, healthRunId } from "../healthRunRecord";
import { localDateString } from "../dateHelpers";
import { flushQueue, pendingDocumentWrites } from "../offlineQueue";
import { deleteLoggedSession } from "../sessionDelete";
import { parseSavedRun } from "../savedRuns";
import type { HealthRunningWorkout } from "../healthKit";

const UID = "ana";
const RUNS = `users/${UID}/runs`;
const SETTINGS = `users/${UID}/settings/healthKit`;
const DAY = 86_400_000;
const WATCH = "com.apple.health.9F1C2A6E-1111-4222-8333-ABCDEFABCDEF";
const id = (n: number) =>
  `5f0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A 5 km, 25 minute run from the watch that started `daysAgo` days ago.
 *  Its times come from the clock, so it stays inside the look-back when
 *  CI moves the day. */
function workout(
  n: number,
  daysAgo: number,
  over: Partial<HealthRunningWorkout> = {}
): HealthRunningWorkout {
  const start = Date.now() - daysAgo * DAY;
  return {
    platformId: id(n).toUpperCase(),
    startDate: new Date(start).toISOString(),
    endDate: new Date(start + 26 * 60_000).toISOString(),
    duration: 1500,
    totalDistance: 5000,
    sourceName: "Ana’s Apple Watch",
    sourceId: WATCH,
    ...over,
  };
}

/** Health with these workouts in it, counting how often it was read. */
function health(workouts: HealthRunningWorkout[] | null) {
  const source = {
    reads: [] as { start: Date; end: Date }[],
    asked: 0,
    answer: "granted" as "granted" | "denied",
    available: async () => true,
    ask: async () => {
      source.asked++;
      return source.answer;
    },
    read: async (start: Date, end: Date) => {
      source.reads.push({ start, end });
      return workouts;
    },
  };
  return source satisfies HealthRunSource;
}

/** A run the phone recorded itself, as the app saves one. */
function phoneRun(daysAgo: number, offsetMin = 0) {
  const start = Date.now() - daysAgo * DAY + offsetMin * 60_000;
  return {
    distance: 5010,
    duration: 1500,
    avgPace: 300,
    startedAt: Timestamp.fromMillis(start),
    completedAt: Timestamp.fromMillis(start + 26 * 60_000),
    date: localDateString(new Date(start)),
    activityType: "freerun",
    points: [],
  };
}

function online(value: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, value });
}

/** Let a write that is not awaited land. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const found = async (source: HealthRunSource) => {
  const result = await findHealthRuns(UID, { source });
  if (result.state !== "read") throw new Error("Health was not read");
  return result.runs.map((run) => run.workoutId);
};

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  online(true);
  auth.currentUser = { uid: UID };
});
afterEach(() => {
  expect(unfiredFailures()).toEqual([]);
  vi.restoreAllMocks();
});

describe("the account's answer", () => {
  it("is not given until the offer is answered", () => {
    expect(runImportPrefsOf(null).choice).toBeNull();
    expect(runImportPrefsOf({ connected: true }).choice).toBeNull();
    expect(runImportPrefsOf({ runImport: "yes" }).choice).toBeNull();
    for (const choice of ["ask", "on", "off"] as const)
      expect(runImportPrefsOf({ runImport: choice }).choice).toBe(choice);
  });

  it("keeps the runs the person removed, and lets go of ones no read can meet again", () => {
    const now = Date.now();
    const prefs = runImportPrefsOf(
      {
        runImportRemoved: {
          [id(1)]: now - 2 * DAY,
          [id(2)]: now - (HEALTH_RUN_LOOK_BACK_DAYS + 8) * DAY,
          "not-a-workout": now,
          // A time the app did not write is kept: removed stays removed.
          [id(3)]: "yesterday",
        },
      },
      now
    );
    expect([...prefs.removed].sort()).toEqual([id(1), id(3)]);
    expect(prefs.stale).toEqual([id(2)]);
  });

  it("is saved beside what the account already keeps about Health", async () => {
    seedFirestore({ [SETTINGS]: { connected: true, primingShown: true } });
    saveRunImportChoice(UID, "on");
    await settle();
    expect(readDoc(SETTINGS)).toEqual({
      connected: true,
      primingShown: true,
      runImport: "on",
    });
    expect((await readRunImportPrefs(UID))?.choice).toBe("on");
  });

  it("reading it clears the removed runs that are too old to matter", async () => {
    const now = Date.now();
    seedFirestore({
      [SETTINGS]: {
        runImport: "on",
        runImportRemoved: {
          [id(1)]: now - DAY,
          [id(2)]: now - 60 * DAY,
        },
      },
    });
    const prefs = await readRunImportPrefs(UID);
    expect([...(prefs?.removed ?? [])]).toEqual([id(1)]);
    await settle();
    expect(readDoc(SETTINGS)).toEqual({
      runImport: "on",
      runImportRemoved: { [id(1)]: now - DAY },
    });
  });

  it("is unknown, not 'never asked', when it could not be read", async () => {
    seedFirestore({ [SETTINGS]: { runImport: "on" } });
    failNextFirestore("getDoc", { path: SETTINGS, code: "unavailable" });
    expect(await readRunImportPrefs(UID)).toBeNull();
    // And this phone's copy of it stays as it was: never read.
    expect(runImportChoiceHere(UID)).toBeUndefined();
  });

  it("is kept on the phone as last read or given, for this account alone", async () => {
    // Never read here: not the same as an account that has not answered.
    expect(runImportChoiceHere(UID)).toBeUndefined();
    await readRunImportPrefs(UID);
    expect(runImportChoiceHere(UID)).toBeNull();
    seedFirestore({ [SETTINGS]: { runImport: "ask" } });
    await readRunImportPrefs(UID);
    expect(runImportChoiceHere(UID)).toBe("ask");
    saveRunImportChoice(UID, "off");
    expect(runImportChoiceHere(UID)).toBe("off");
    expect(runImportChoiceHere("ben")).toBeUndefined();
    await settle();
  });
});

describe("the open question's runs", () => {
  const asked = async () => {
    const result = await findHealthRuns(UID, {
      source: health([workout(1, 2), workout(2, 4)]),
    });
    if (result.state !== "read") throw new Error("Health was not read");
    return result.runs;
  };

  it("are kept on the phone for the one account, and forgotten once answered", async () => {
    const runs = await asked();
    rememberFoundHealthRuns(UID, runs);
    expect(foundHealthRunsHere(UID)).toEqual(runs);
    expect(foundHealthRunsHere("ben")).toEqual([]);
    rememberFoundHealthRuns(UID, []);
    expect(foundHealthRunsHere(UID)).toEqual([]);
  });

  it("drop anything the app did not write: yes would save it as a run", async () => {
    const [run] = await asked();
    rememberFoundHealthRuns(UID, [
      run,
      { ...run, runId: "health-not-this-workout" },
      { ...run, workoutId: "../../settings/healthKit" },
      { ...run, distance: Number.NaN },
      { ...run, finishedAt: run.startedAt - 1 },
      { ...run, recordedByDevice: "yes" as unknown as boolean },
    ]);
    expect(foundHealthRunsHere(UID)).toEqual([run]);
  });
});

describe("this phone's permission", () => {
  it("is remembered once iOS has been asked, for this account alone", async () => {
    expect(askedHealthRunsHere(UID)).toBe(false);
    const source = health([]);
    expect(await askForHealthRuns(UID, source)).toBe("granted");
    expect(source.asked).toBe(1);
    expect(askedHealthRunsHere(UID)).toBe(true);
    expect(askedHealthRunsHere("ben")).toBe(false);
  });

  it("is not remembered when the request did not go through", async () => {
    const source = health([]);
    source.answer = "denied";
    expect(await askForHealthRuns(UID, source)).toBe("denied");
    expect(askedHealthRunsHere(UID)).toBe(false);
  });
});

describe("finding the runs Health holds and the app does not", () => {
  it(`reads the last ${HEALTH_RUN_LOOK_BACK_DAYS} days, to now`, async () => {
    const source = health([]);
    const now = Date.now();
    await findHealthRuns(UID, { source, now });
    expect(source.reads).toHaveLength(1);
    expect(source.reads[0].end.getTime()).toBe(now);
    expect(source.reads[0].start.getTime()).toBe(
      now - HEALTH_RUN_LOOK_BACK_DAYS * DAY
    );
  });

  it("offers each new run, oldest first, with the account's answer", async () => {
    expect(await found(health([workout(2, 1), workout(1, 3)]))).toEqual([
      id(1),
      id(2),
    ]);
    // The account was read on the way, so its answer comes back with the
    // runs: not answered yet, then yes.
    expect(
      await findHealthRuns(UID, { source: health([workout(1, 3)]) })
    ).toMatchObject({ choice: null });
    seedFirestore({ [SETTINGS]: { runImport: "on" } });
    expect(
      await findHealthRuns(UID, { source: health([workout(1, 3)]) })
    ).toMatchObject({ choice: "on" });
    // Finding adds nothing: no run exists until the person or the switch
    // says so.
    expect(allPaths().filter((path) => path.startsWith(RUNS))).toEqual([]);
  });

  it("with nothing new, reads Health and nothing else", async () => {
    expect(await found(health([]))).toEqual([]);
    // Only Tropos's own workouts in Health: still nothing to look up.
    expect(
      await found(health([workout(1, 2, { sourceId: "com.tropos.app" })]))
    ).toEqual([]);
    expect(readLog()).toEqual([]);
  });

  it("does not offer a run the phone already recorded, and does not look at it again", async () => {
    seedFirestore({ [`${RUNS}/phone-1`]: phoneRun(2, 1) });
    const source = health([workout(1, 2), workout(2, 1)]);
    expect(await found(source)).toEqual([id(2)]);
    const reads = readLog().length;
    expect(reads).toBeGreaterThan(0);
    // The copy is judged. The run still on offer is the only reason the
    // next open reads the account at all.
    expect(await found(health([workout(1, 2)]))).toEqual([]);
    expect(readLog()).toHaveLength(reads);
  });

  it("counts a run saved on this phone and not yet sent as saved", async () => {
    online(false);
    const run = phoneRun(2);
    const { queueDurableWrite } = await import("../offlineQueue");
    queueDurableWrite(UID, RUNS, "phone-queued", run);
    online(true);
    failNextFirestore("commit", { code: "unavailable" });
    await flushQueue(db, UID);
    expect(readDoc(`${RUNS}/phone-queued`)).toBeUndefined();
    expect(await found(health([workout(1, 2)]))).toEqual([]);
  });

  it("does not offer a run the person removed, on any phone", async () => {
    seedFirestore({
      [SETTINGS]: {
        runImport: "on",
        runImportRemoved: { [id(1)]: Date.now() - DAY },
      },
    });
    expect(await found(health([workout(1, 2), workout(2, 1)]))).toEqual([
      id(2),
    ]);
  });

  it("offline, adds nothing: this phone's copy may lack a run another phone recorded", async () => {
    online(false);
    const source = health([workout(1, 2)]);
    expect(await findHealthRuns(UID, { source })).toEqual({
      state: "unreadable",
    });
    expect(source.reads).toEqual([]);
    expect(readLog()).toEqual([]);
  });

  it("'could not read' is never 'none': Health, the answer or the saved runs", async () => {
    expect(await findHealthRuns(UID, { source: health(null) })).toEqual({
      state: "unreadable",
    });

    failNextFirestore("getDoc", { path: SETTINGS, code: "unavailable" });
    expect(
      await findHealthRuns(UID, { source: health([workout(1, 2)]) })
    ).toEqual({ state: "unreadable" });

    failNextFirestore("getDocs", { code: "unavailable" });
    expect(
      await findHealthRuns(UID, { source: health([workout(1, 2)]) })
    ).toEqual({ state: "unreadable" });

    // Nothing was judged on the way: the next open still offers the run.
    expect(await found(health([workout(1, 2)]))).toEqual([id(1)]);
  });
});

describe("adding them", () => {
  it("saves each as the person's run, under its workout's id", async () => {
    const source = health([workout(1, 3), workout(2, 1)]);
    const result = await findHealthRuns(UID, { source });
    if (result.state !== "read") throw new Error("unread");
    const now = Date.now();
    await addHealthRuns(UID, result.runs, { weightKg: 80, tell: false, now });

    expect(allPaths().filter((path) => path.startsWith(RUNS))).toEqual([
      `${RUNS}/${healthRunId(id(1))}`,
      `${RUNS}/${healthRunId(id(2))}`,
    ]);
    const stored = readDoc(`${RUNS}/${healthRunId(id(1))}`)!;
    expect(stored).toMatchObject({
      distance: 5000,
      duration: 1500,
      activityType: "freerun",
      points: [],
      healthImport: {
        workoutId: id(1),
        sourceName: "Ana’s Apple Watch",
        sourceId: WATCH,
        recordedByDevice: true,
        addedAt: now,
      },
    });
    // It is read back as a run on the day it was run, three days ago.
    const saved = parseSavedRun(healthRunId(id(1)), stored);
    expect(saved?.day).toBe(
      localDateString(new Date(result.runs[0].startedAt))
    );
    expect(saved?.healthImport?.recordedByDevice).toBe(true);
  });

  it("never adds the same run twice: not on this phone, not on another", async () => {
    const both = () => health([workout(1, 3), workout(2, 1)]);
    const first = await findHealthRuns(UID, { source: both() });
    if (first.state !== "read") throw new Error("unread");
    await addHealthRuns(UID, first.runs, { weightKg: 80, tell: false });

    // This phone has judged them: the next open reads Health alone.
    const reads = readLog().length;
    expect(await found(both())).toEqual([]);
    expect(readLog()).toHaveLength(reads);

    // Another phone, which remembers nothing, finds them saved.
    localStorage.clear();
    expect(await found(both())).toEqual([]);
    expect(allPaths().filter((path) => path.startsWith(RUNS))).toHaveLength(2);
  });

  it("offline, keeps them on the phone and sends them once", async () => {
    const result = await findHealthRuns(UID, {
      source: health([workout(1, 2)]),
    });
    if (result.state !== "read") throw new Error("unread");
    online(false);
    await addHealthRuns(UID, result.runs, { weightKg: 80, tell: true });
    expect(readDoc(`${RUNS}/${healthRunId(id(1))}`)).toBeUndefined();
    expect(pendingDocumentWrites(UID, RUNS).map((write) => write.id)).toEqual([
      healthRunId(id(1)),
    ]);
    online(true);
    expect(await flushQueue(db, UID)).toBe(1);
    expect(await flushQueue(db, UID)).toBe(0);
    expect(readDoc(`${RUNS}/${healthRunId(id(1))}`)).toMatchObject({
      distance: 5000,
    });
  });

  it("a run that arrived by itself goes on the list Home says; one the person said yes to does not", async () => {
    const heard = vi.fn();
    const stop = subscribeAddedHealthRuns(heard);
    const first = await findHealthRuns(UID, {
      source: health([workout(1, 3)]),
    });
    if (first.state !== "read") throw new Error("unread");
    await addHealthRuns(UID, first.runs, { weightKg: 80, tell: false });
    expect(addedHealthRuns(UID)).toEqual([]);
    expect(heard).not.toHaveBeenCalled();

    const next = await findHealthRuns(UID, {
      source: health([workout(1, 3), workout(2, 1)]),
    });
    if (next.state !== "read") throw new Error("unread");
    expect(next.runs.map((run) => run.workoutId)).toEqual([id(2)]);
    await addHealthRuns(UID, next.runs, { weightKg: 80, tell: true });
    expect(addedHealthRuns(UID)).toEqual([
      {
        runId: healthRunId(id(2)),
        distance: 5000,
        startedAt: next.runs[0].startedAt,
        sourceName: "Ana’s Apple Watch",
        recordedByDevice: true,
      },
    ]);
    expect(heard).toHaveBeenCalledTimes(1);
    // Another account on this phone is told nothing of it.
    expect(addedHealthRuns("ben")).toEqual([]);

    dropAddedHealthRuns(UID);
    expect(addedHealthRuns(UID)).toEqual([]);
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
  });

  it("adds nothing when there is nothing to add", async () => {
    await addHealthRuns(UID, [], { weightKg: 80, tell: true });
    expect(allPaths()).toEqual([]);
    expect(addedHealthRuns(UID)).toEqual([]);
  });
});

describe("removing one", () => {
  it("stays removed: Health still holds it, and no phone adds it back", async () => {
    const source = () => health([workout(1, 2)]);
    const first = await findHealthRuns(UID, { source: source() });
    if (first.state !== "read") throw new Error("unread");
    await addHealthRuns(UID, first.runs, { weightKg: 80, tell: true });
    const runId = healthRunId(id(1));
    expect(addedHealthRuns(UID)).toHaveLength(1);

    await deleteLoggedSession({ uid: UID, kind: "run", id: runId });
    await settle();
    expect(readDoc(`${RUNS}/${runId}`)).toBeUndefined();
    // Home stops saying it was added.
    expect(addedHealthRuns(UID)).toEqual([]);
    const removed = readDoc(SETTINGS)?.runImportRemoved as Record<
      string,
      number
    >;
    expect(Object.keys(removed)).toEqual([id(1)]);

    expect(await found(source())).toEqual([]);
    localStorage.clear();
    expect(await found(source())).toEqual([]);
    expect(allPaths().filter((path) => path.startsWith(RUNS))).toEqual([]);
  });

  it("a second removal keeps the first", async () => {
    const runId = healthRunId(id(2));
    seedFirestore({
      [SETTINGS]: { runImport: "on", runImportRemoved: { [id(1)]: 5 } },
      [`${RUNS}/${runId}`]: phoneRun(2),
    });
    await deleteLoggedSession({ uid: UID, kind: "run", id: runId });
    const stored = readDoc(SETTINGS) as {
      runImport: string;
      runImportRemoved: Record<string, number>;
    };
    expect(stored.runImport).toBe("on");
    expect(Object.keys(stored.runImportRemoved).sort()).toEqual([id(1), id(2)]);
  });

  it("a run that was not added from Health leaves nothing behind", async () => {
    for (const runId of ["phone-1", "gpx-1a2b3c4d"]) {
      seedFirestore({ [`${RUNS}/${runId}`]: phoneRun(2) });
      await deleteLoggedSession({ uid: UID, kind: "run", id: runId });
      expect(readDoc(`${RUNS}/${runId}`)).toBeUndefined();
    }
    expect(readDoc(SETTINGS)).toBeUndefined();
  });
});

describe("when a saved run started and ended", () => {
  const start = new Date("2026-12-10T07:00:00Z");

  it("is its start and the time it took, not when Save was tapped", () => {
    const run = parseSavedRun("r1", {
      distance: 5000,
      duration: 1500,
      // Two minutes stood at a crossing: elapsed time, not moving time.
      recordingStartedAt: start.getTime(),
      recordingEndedAt: start.getTime() + 1620_000,
      startedAt: Timestamp.fromDate(start),
      // Saved an hour after the run ended.
      completedAt: Timestamp.fromMillis(start.getTime() + 87 * 60_000),
    })!;
    expect(savedRunSpan(run)).toEqual({
      id: "r1",
      start: start.getTime(),
      end: start.getTime() + 1620_000,
    });
  });

  it("an older run with no start is taken back from when it was saved", () => {
    const run = parseSavedRun("r2", {
      distance: 5000,
      duration: 1500,
      completedAt: Timestamp.fromDate(start),
    })!;
    expect(savedRunSpan(run)).toEqual({
      id: "r2",
      start: start.getTime() - 1500_000,
      end: start.getTime(),
    });
  });
});
