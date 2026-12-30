// @vitest-environment jsdom
/**
 * Runs from Apple Health (Run31), when the answer changes while a step is
 * waiting: turned off, another account, another phone. A read of Health can
 * take seconds and iOS's permission sheet as long as the person likes, and
 * what comes back must be judged by the answer as it is then, not as it was
 * when the step began. A run that was removed is not brought back by an add
 * that was already on its way.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase/firestore";
import {
  allPaths,
  deferReads,
  failNextFirestore,
  pendingReads,
  readDoc,
  releaseRead,
  resetFirestore,
  resumeReads,
  seedFirestore,
  setSnapshotMetadata,
  unfiredFailures,
} from "@/test/firestoreHarness";

vi.mock("firebase/firestore");
const { auth, db } = vi.hoisted(() => ({
  auth: { currentUser: { uid: "ana" } as { uid: string } | null },
  db: {} as Firestore,
}));
vi.mock("@/lib/firebase", () => ({ auth, db }));
vi.mock("@/lib/errorReporting", () => ({ captureError: vi.fn() }));
vi.mock("@/lib/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/platform")>()),
  isNativePlatform: () => true,
}));
vi.mock("@/lib/healthWorkoutExport", () => ({
  queueHealthWorkoutDeletion: () => true,
  reconcilePendingHealthExports: async () => {},
}));

import {
  healthRunsState,
  primeHealthRuns,
  refreshHealthRuns,
  resetHealthRunsFlow,
  turnOffHealthRuns,
} from "../healthRunFlow";
import {
  answerHealthRuns,
  lookForHealthRuns,
  openHealthRuns,
  passHealthRuns,
  resetHealthRunSteps,
} from "../healthRunSteps";
import { markAskedHere, runImportChoiceHere } from "../healthRunMemory";
import { addHealthRuns, findHealthRuns } from "../healthRunStore";
import { healthRunId } from "../healthRunRecord";
import { flushQueue, pendingDocumentWrites } from "../offlineQueue";
import { deleteLoggedSession } from "../sessionDelete";
import type { HealthRunningWorkout } from "../healthKit";

const UID = "ana";
const RUNS = `users/${UID}/runs`;
const SETTINGS = `users/${UID}/settings/healthKit`;
const DAY = 86_400_000;
const id = (n: number) =>
  `5f0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;

function workout(n: number, daysAgo: number): HealthRunningWorkout {
  const start = Date.now() - daysAgo * DAY;
  return {
    platformId: id(n).toUpperCase(),
    startDate: new Date(start).toISOString(),
    endDate: new Date(start + 26 * 60_000).toISOString(),
    duration: 1500,
    totalDistance: 5000,
    sourceName: "Ana’s Apple Watch",
    sourceId: "com.apple.health.9F1C2A6E-1111-4222-8333-ABCDEFABCDEF",
  };
}

/** Health with these runs. Held, a read or iOS's sheet waits for `go`. */
function health(workouts: HealthRunningWorkout[]) {
  const waiting: (() => void)[] = [];
  const source = {
    workouts,
    hold: null as null | "read" | "ask",
    go: () => waiting.splice(0).forEach((resolve) => resolve()),
    available: async () => true,
    ask: async () => {
      if (source.hold === "ask")
        await new Promise<void>((r) => waiting.push(r));
      return "granted" as const;
    },
    read: async () => {
      if (source.hold === "read")
        await new Promise<void>((r) => waiting.push(r));
      return source.workouts;
    },
  };
  return source;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const online = (value: boolean) =>
  Object.defineProperty(navigator, "onLine", { configurable: true, value });
const phase = () => healthRunsState().phase;
/** Runs the account has, or this phone is about to give it. */
const runs = () => [
  ...allPaths().filter((path) => path.startsWith(`${RUNS}/`)),
  ...pendingDocumentWrites(UID, RUNS).map((write) => write.id),
];
const later = () => Date.now() + 10 * 60_000;

/** The account said yes, and this phone is adding what arrives. */
async function watching(workouts: HealthRunningWorkout[] = []) {
  seedFirestore({ [SETTINGS]: { runImport: "on" } });
  markAskedHere(UID);
  const source = health([]);
  resetHealthRunSteps(source);
  await openHealthRuns(UID, 70);
  expect(phase()).toBe("watching");
  source.workouts = workouts;
  return source;
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  online(true);
  auth.currentUser = { uid: UID };
  resetHealthRunsFlow();
  resetHealthRunSteps();
});
afterEach(() => {
  resumeReads();
  expect(unfiredFailures()).toEqual([]);
});

describe("turned off while a look is under way", () => {
  it("adds nothing Health hands back afterwards, and stays off", async () => {
    const source = await watching([workout(1, 1)]);
    source.hold = "read";
    const pass = passHealthRuns(UID, 70, later());
    await settle();
    turnOffHealthRuns(UID);
    source.go();
    await pass;
    await settle();
    expect(runs()).toEqual([]);
    expect(phase()).toBe("off");
    expect(runImportChoiceHere(UID)).toBe("off");
    expect(readDoc(SETTINGS)?.runImport).toBe("off");
  });

  it("adds nothing when the account's old yes is what comes back last", async () => {
    await watching([workout(1, 1)]);
    deferReads();
    const pass = passHealthRuns(UID, 70, later());
    await vi.waitFor(() => expect(pendingReads()).toEqual([SETTINGS]));
    turnOffHealthRuns(UID);
    await settle();
    // Read before the switch was turned: it still says "on".
    releaseRead(0);
    resumeReads();
    await pass;
    await settle();
    expect(runs()).toEqual([]);
    expect(phase()).toBe("off");
    expect(runImportChoiceHere(UID)).toBe("off");
  });

  it("off stays off here when the account could not be told, and is sent again", async () => {
    await watching([workout(1, 1)]);
    failNextFirestore("setDoc", { path: SETTINGS, code: "permission-denied" });
    turnOffHealthRuns(UID);
    await settle();
    expect(readDoc(SETTINGS)?.runImport).toBe("on");

    // The app closed and opened, then Settings reads the account.
    resetHealthRunsFlow();
    primeHealthRuns(UID);
    expect(phase()).toBe("off");
    await refreshHealthRuns(UID);
    expect(phase()).toBe("off");
    await settle();
    expect(readDoc(SETTINGS)?.runImport).toBe("off");
    expect(runs()).toEqual([]);
  });

  it("a yes given again after that is a yes", async () => {
    const source = await watching();
    failNextFirestore("setDoc", { path: SETTINGS, code: "permission-denied" });
    turnOffHealthRuns(UID);
    await settle();
    source.workouts = [workout(1, 1)];
    expect(
      await lookForHealthRuns(UID, { weightKg: 70, viaSwitch: true })
    ).toEqual({ outcome: "added", count: 1 });
    await settle();
    expect(phase()).toBe("watching");
    expect(readDoc(SETTINGS)?.runImport).toBe("on");
    await refreshHealthRuns(UID);
    expect(phase()).toBe("watching");
  });

  it("turned off on another phone, and the account cannot be asked: adds nothing", async () => {
    await watching([workout(1, 1)]);
    failNextFirestore("getDoc", { path: SETTINGS });
    await passHealthRuns(UID, 70, later());
    expect(runs()).toEqual([]);
    expect(phase()).toBe("watching");
  });

  it("adds nothing on a saved-run list only this phone vouches for", async () => {
    // Another phone may have recorded the same run.
    await watching([workout(1, 1)]);
    setSnapshotMetadata(RUNS, { fromCache: true });
    await passHealthRuns(UID, 70, later());
    expect(runs()).toEqual([]);
  });
});

describe("another account signs in while a step waits", () => {
  it.each([
    ["nobody", null],
    ["someone else", { uid: "ben" }],
  ])("a look that ends with %s signed in saves nothing", async (_, next) => {
    const source = await watching([workout(1, 1)]);
    source.hold = "read";
    const pass = passHealthRuns(UID, 70, later());
    await settle();
    auth.currentUser = next;
    source.go();
    await pass;
    await settle();
    expect(runs()).toEqual([]);
    expect(allPaths()).toEqual([SETTINGS]);
  });

  it("iOS's sheet answered under another account turns nothing on for the first", async () => {
    const source = health([]);
    resetHealthRunSteps(source);
    await openHealthRuns(UID, 70);
    source.workouts = [workout(1, 1)];
    source.hold = "ask";
    const look = lookForHealthRuns(UID, { weightKg: 70, viaSwitch: true });
    await settle();
    auth.currentUser = { uid: "ben" };
    source.go();
    expect(await look).toEqual({ outcome: "busy" });
    await settle();
    expect(allPaths()).toEqual([]);
    expect(runs()).toEqual([]);
    // Ana comes back to where she was, not to a look that never ends.
    expect(phase()).toBe("offer");
  });

  it("runs found for one account are never queued under another's sign-in", async () => {
    const found = await findHealthRuns(UID, {
      source: health([workout(1, 1)]),
    });
    if (found.state !== "read") throw new Error("unread");
    auth.currentUser = { uid: "ben" };
    await addHealthRuns(UID, found.runs, { weightKg: 70, tell: true });
    expect(runs()).toEqual([]);
  });
});

describe("a removed run", () => {
  const runId = healthRunId(id(1));
  const removedElsewhere = { runImportRemoved: { [id(1)]: Date.now() } };

  it("is not brought back by a yes to a question asked before it was removed", async () => {
    const source = health([workout(1, 2), workout(2, 1)]);
    resetHealthRunSteps(source);
    await openHealthRuns(UID, 70);
    await lookForHealthRuns(UID, { weightKg: 70 });
    expect(phase()).toBe("found");
    // Another phone added both, and the person took one off.
    seedFirestore({ [SETTINGS]: { runImport: "on", ...removedElsewhere } });
    expect(await answerHealthRuns(UID, true, 70)).toBe(1);
    expect(runs()).toEqual([`${RUNS}/${healthRunId(id(2))}`]);
  });

  it("yes adds only the runs the question named", async () => {
    const source = health([workout(1, 2)]);
    resetHealthRunSteps(source);
    await openHealthRuns(UID, 70);
    await lookForHealthRuns(UID, { weightKg: 70 });
    source.workouts = [workout(1, 2), workout(2, 1)];
    expect(await answerHealthRuns(UID, true, 70)).toBe(1);
    expect(runs()).toEqual([`${RUNS}/${runId}`]);
  });

  it("the question stands when Health or the account cannot be read at the yes", async () => {
    resetHealthRunSteps(health([workout(1, 2)]));
    await openHealthRuns(UID, 70);
    await lookForHealthRuns(UID, { weightKg: 70 });
    online(false);
    expect(await answerHealthRuns(UID, true, 70)).toBeNull();
    expect(phase()).toBe("found");
    expect(runs()).toEqual([]);
  });

  it("is not brought back by an add another phone still had to send", async () => {
    seedFirestore({ [SETTINGS]: { runImport: "on" } });
    const found = await findHealthRuns(UID, {
      source: health([workout(1, 1)]),
    });
    if (found.state !== "read") throw new Error("unread");
    online(false);
    await addHealthRuns(UID, found.runs, { weightKg: 70, tell: true });
    // Meanwhile the first phone added it, and the person removed it there.
    seedFirestore({ [SETTINGS]: { runImport: "on", ...removedElsewhere } });
    online(true);
    await flushQueue(db, UID);
    expect(readDoc(`${RUNS}/${runId}`)).toBeUndefined();
    // Settled, not left waiting or shown as a save that failed.
    expect(pendingDocumentWrites(UID, RUNS)).toEqual([]);
  });

  it("goes with the note that it was removed, or neither does", async () => {
    seedFirestore({
      [SETTINGS]: { runImport: "on" },
      [`${RUNS}/${runId}`]: { distance: 5000 },
    });
    failNextFirestore("commit", { code: "unavailable" });
    await expect(
      deleteLoggedSession({ uid: UID, kind: "run", id: runId })
    ).rejects.toThrow();
    expect(readDoc(`${RUNS}/${runId}`)).toBeDefined();
    expect(readDoc(SETTINGS)?.runImportRemoved).toBeUndefined();

    await deleteLoggedSession({ uid: UID, kind: "run", id: runId });
    expect(readDoc(`${RUNS}/${runId}`)).toBeUndefined();
    expect(readDoc(SETTINGS)?.runImportRemoved).toEqual({
      [id(1)]: expect.any(Number),
    });
  });
});
