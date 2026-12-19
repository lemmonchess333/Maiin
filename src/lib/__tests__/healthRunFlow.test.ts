// @vitest-environment jsdom
/**
 * Runs from Apple Health (Run31): the flow a person goes through, from
 * the offer to the question to runs arriving by themselves. Health is a
 * fake source; Firestore is the one fake (ADR-0009), so what is asserted
 * is where the person stands and the documents that exist afterwards.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase/firestore";
import {
  allPaths,
  failNextFirestore,
  readDoc,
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
const platform = vi.hoisted(() => ({ native: true }));
vi.mock("@/lib/platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/platform")>()),
  isNativePlatform: () => platform.native,
}));

import {
  acknowledgeAddedHealthRuns,
  dropSampleRun,
  healthRunsState,
  primeHealthRuns,
  refreshHealthRuns,
  replaySample,
  resetHealthRunsFlow,
  setHealthRuns,
  settledPhase,
  subscribeHealthRuns,
  turnOffHealthRuns,
} from "../healthRunFlow";
import {
  answerHealthRuns,
  lookForHealthRuns,
  openHealthRuns,
  passHealthRuns,
  resetHealthRunSteps,
} from "../healthRunSteps";
import {
  askedHealthRunsHere,
  foundHealthRunsHere,
  markAskedHere,
  runImportChoiceHere,
  saveRunImportChoice,
} from "../healthRunMemory";
import { healthRunId } from "../healthRunRecord";
import { HEALTH_RUNS_SAMPLE_KEY } from "../healthRunSample";
import type { HealthRunSource } from "../healthRunStore";
import type { HealthRunningWorkout } from "../healthKit";

const UID = "ana";
const RUNS = `users/${UID}/runs`;
const SETTINGS = `users/${UID}/settings/healthKit`;
const DAY = 86_400_000;
const WATCH = "com.apple.health.9F1C2A6E-1111-4222-8333-ABCDEFABCDEF";
const id = (n: number) =>
  `5f0c2b1e-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A 5 km run from the watch that started `daysAgo` days ago. Its times
 *  come from the clock, so it stays inside the look-back on any day. */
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

/** Health holding these workouts; `workouts` can be changed between reads. */
function health(workouts: HealthRunningWorkout[] | null) {
  const source = {
    workouts,
    here: true,
    reads: 0,
    asked: 0,
    answer: "granted" as "granted" | "denied",
    available: async () => source.here,
    ask: async () => {
      source.asked++;
      return source.answer;
    },
    read: async () => {
      source.reads++;
      return source.workouts;
    },
  };
  return source satisfies HealthRunSource & Record<string, unknown>;
}

const savedRuns = () =>
  allPaths()
    .filter((path) => path.startsWith(`${RUNS}/`))
    .sort();
const phase = () => healthRunsState().phase;
/** Let a write that is not awaited land. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
/** The app closed and opened again: memory gone, the phone's storage kept. */
function restart(source: HealthRunSource) {
  resetHealthRunsFlow();
  resetHealthRunSteps(source);
}

function automated(value: boolean) {
  Object.defineProperty(navigator, "webdriver", { configurable: true, value });
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  platform.native = true;
  automated(false);
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    value: true,
  });
  auth.currentUser = { uid: UID };
  resetHealthRunsFlow();
  resetHealthRunSteps();
});
afterEach(async () => {
  await settle();
  expect(unfiredFailures()).toEqual([]);
  vi.restoreAllMocks();
});

describe("where the account's answer and the phone put a person", () => {
  it.each([
    // choice, asked here, runs in the open question → phase
    [null, false, 0, "offer"],
    [null, true, 0, "offer"],
    ["off", false, 0, "off"],
    ["off", true, 3, "off"],
    // Yes or "ask" on another phone: this phone has still to ask iOS.
    ["on", false, 0, "offer"],
    ["ask", false, 0, "offer"],
    ["on", true, 0, "watching"],
    ["ask", true, 0, "waiting"],
    ["ask", true, 2, "found"],
  ] as const)("%s, asked %s, %i found: %s", (choice, asked, found, want) => {
    expect(settledPhase(choice, asked, found)).toBe(want);
  });
});

describe("opening the app", () => {
  it("draws what the phone knows before anything is awaited", () => {
    saveRunImportChoice(UID, "on");
    markAskedHere(UID);
    primeHealthRuns(UID);
    expect(phase()).toBe("watching");
  });

  it("leaves an account new to this phone unknown until it is read", async () => {
    const source = health([workout(1, 2)]);
    resetHealthRunSteps(source);
    primeHealthRuns(UID);
    expect(phase()).toBe("unknown");
    await openHealthRuns(UID, 70);
    // Not answered: offered, and neither iOS nor Health was asked.
    expect(phase()).toBe("offer");
    expect(source.asked).toBe(0);
    expect(source.reads).toBe(0);
  });

  it("stays unknown when the account cannot be read, and tries again", async () => {
    resetHealthRunSteps(health([]));
    seedFirestore({ [SETTINGS]: { runImport: "off" } });
    failNextFirestore("getDoc", { path: SETTINGS, code: "unavailable" });
    await openHealthRuns(UID, 70);
    expect(phase()).toBe("unknown");
    await openHealthRuns(UID, 70);
    expect(phase()).toBe("off");
  });

  it("says unavailable where there is no Health", async () => {
    const source = health([]);
    source.here = false;
    resetHealthRunSteps(source);
    await openHealthRuns(UID, 70);
    expect(phase()).toBe("unavailable");
    expect(source.reads).toBe(0);
  });

  it("never asks again after no, on this phone or another", async () => {
    seedFirestore({ [SETTINGS]: { runImport: "off" } });
    const source = health([workout(1, 2)]);
    resetHealthRunSteps(source);
    await openHealthRuns(UID, 70);
    expect(phase()).toBe("off");
    expect(source.reads).toBe(0);
    expect(savedRuns()).toEqual([]);
  });

  it("offers again on a new phone after yes elsewhere, and then adds with no question", async () => {
    seedFirestore({ [SETTINGS]: { runImport: "on" } });
    const source = health([workout(1, 2), workout(2, 4)]);
    resetHealthRunSteps(source);
    await openHealthRuns(UID, 70);
    // The permission is the phone's: nothing is read until iOS is asked.
    expect(phase()).toBe("offer");
    expect(source.reads).toBe(0);
    expect(await lookForHealthRuns(UID, { weightKg: 70 })).toEqual({
      outcome: "added",
      count: 2,
    });
    expect(phase()).toBe("watching");
    expect(savedRuns()).toEqual([
      `${RUNS}/${healthRunId(id(1))}`,
      `${RUNS}/${healthRunId(id(2))}`,
    ]);
  });
});

describe("taking up the offer", () => {
  beforeEach(async () => {
    resetHealthRunSteps(health([]));
    await openHealthRuns(UID, 70);
  });

  it("asks iOS then and not before, and names what it found without adding it", async () => {
    const source = health([workout(1, 2), workout(2, 4)]);
    resetHealthRunSteps(source);
    expect(askedHealthRunsHere(UID)).toBe(false);
    const seen: string[] = [];
    const stop = subscribeHealthRuns(() => seen.push(phase()));
    expect(await lookForHealthRuns(UID, { weightKg: 70 })).toEqual({
      outcome: "found",
    });
    stop();
    expect(source.asked).toBe(1);
    expect(seen).toEqual(["looking", "found"]);
    expect(healthRunsState().found.map((run) => run.workoutId)).toEqual([
      id(2),
      id(1),
    ]);
    expect(savedRuns()).toEqual([]);
    await settle();
    // Health may be read now; the question is open.
    expect(readDoc(SETTINGS)?.runImport).toBe("ask");
  });

  it("goes back to the offer when iOS's request does not go through", async () => {
    const source = health([workout(1, 2)]);
    source.answer = "denied";
    resetHealthRunSteps(source);
    expect(await lookForHealthRuns(UID, { weightKg: 70 })).toEqual({
      outcome: "unreadable",
    });
    expect(phase()).toBe("offer");
    expect(askedHealthRunsHere(UID)).toBe(false);
    expect(readDoc(SETTINGS)).toBeUndefined();
  });

  it("goes back to the offer when Health cannot be read", async () => {
    resetHealthRunSteps(health(null));
    expect(await lookForHealthRuns(UID, { weightKg: 70 })).toEqual({
      outcome: "unreadable",
    });
    expect(phase()).toBe("offer");
  });

  it("waits, with the question open, when Health holds no run yet", async () => {
    const source = health([]);
    resetHealthRunSteps(source);
    expect(await lookForHealthRuns(UID, { weightKg: 70 })).toEqual({
      outcome: "none",
      on: false,
    });
    expect(phase()).toBe("waiting");
    // A run arrives: the next pass asks about it, and adds nothing.
    source.workouts = [workout(1, 0)];
    await passHealthRuns(UID, 70, Date.now() + 10 * 60_000);
    expect(phase()).toBe("found");
    expect(savedRuns()).toEqual([]);
  });

  it("does one thing at a time", async () => {
    resetHealthRunSteps(health([workout(1, 2)]));
    const first = lookForHealthRuns(UID, { weightKg: 70 });
    expect(await lookForHealthRuns(UID, { weightKg: 70 })).toEqual({
      outcome: "busy",
    });
    expect(await first).toEqual({ outcome: "found" });
  });

  it("✕ on the offer is no", async () => {
    turnOffHealthRuns(UID);
    expect(phase()).toBe("off");
    await settle();
    expect(readDoc(SETTINGS)?.runImport).toBe("off");
  });
});

describe("the question", () => {
  const source = () => health([workout(1, 2), workout(2, 4)]);
  beforeEach(async () => {
    resetHealthRunSteps(source());
    await openHealthRuns(UID, 70);
    await lookForHealthRuns(UID, { weightKg: 70 });
  });

  it("yes adds the runs it named and turns adding on", async () => {
    expect(await answerHealthRuns(UID, true, 70)).toBe(2);
    expect(phase()).toBe("watching");
    expect(savedRuns()).toHaveLength(2);
    expect(readDoc(`${RUNS}/${healthRunId(id(1))}`)).toMatchObject({
      distance: 5000,
      healthImport: { workoutId: id(1), recordedByDevice: true },
    });
    // The person was just told: nothing is left for Home's line.
    expect(healthRunsState().added).toEqual([]);
    expect(foundHealthRunsHere(UID)).toEqual([]);
    await settle();
    expect(readDoc(SETTINGS)?.runImport).toBe("on");
  });

  it("no adds none and is never asked again", async () => {
    expect(await answerHealthRuns(UID, false, 70)).toBe(0);
    expect(phase()).toBe("off");
    expect(savedRuns()).toEqual([]);
    expect(foundHealthRunsHere(UID)).toEqual([]);
    await settle();
    expect(readDoc(SETTINGS)?.runImport).toBe("off");
    // The next open reads nothing and asks nothing.
    const next = source();
    restart(next);
    await openHealthRuns(UID, 70);
    expect(phase()).toBe("off");
    expect(next.reads).toBe(0);
  });

  it("left unanswered, is there when the app is next opened, before anything is read", async () => {
    const next = source();
    restart(next);
    primeHealthRuns(UID);
    expect(phase()).toBe("found");
    expect(healthRunsState().found).toHaveLength(2);
    expect(next.reads).toBe(0);
  });

  it("is let go when its runs are no longer there to add", async () => {
    const next = health([]);
    restart(next);
    await openHealthRuns(UID, 70);
    expect(phase()).toBe("waiting");
    expect(foundHealthRunsHere(UID)).toEqual([]);
  });

  it("answers only for the account that was asked", async () => {
    expect(await answerHealthRuns("ben", true, 70)).toBeNull();
    primeHealthRuns("ben");
    expect(await answerHealthRuns(UID, true, 70)).toBeNull();
    expect(savedRuns()).toEqual([]);
  });
});

describe("the switch in Settings", () => {
  it("is the yes: it adds the month's runs with no question", async () => {
    const source = health([workout(1, 2), workout(2, 4)]);
    resetHealthRunSteps(source);
    await openHealthRuns(UID, 70);
    expect(
      await lookForHealthRuns(UID, { weightKg: 70, viaSwitch: true })
    ).toEqual({ outcome: "added", count: 2 });
    expect(source.asked).toBe(1);
    expect(phase()).toBe("watching");
    expect(savedRuns()).toHaveLength(2);
    await settle();
    expect(readDoc(SETTINGS)?.runImport).toBe("on");
  });

  it("turns adding on with nothing to add yet", async () => {
    resetHealthRunSteps(health([]));
    await openHealthRuns(UID, 70);
    expect(
      await lookForHealthRuns(UID, { weightKg: 70, viaSwitch: true })
    ).toEqual({ outcome: "none", on: true });
    expect(phase()).toBe("watching");
  });

  it("turns it back on after no", async () => {
    seedFirestore({ [SETTINGS]: { runImport: "off" } });
    resetHealthRunSteps(health([workout(1, 2)]));
    await openHealthRuns(UID, 70);
    expect(phase()).toBe("off");
    await lookForHealthRuns(UID, { weightKg: 70, viaSwitch: true });
    expect(phase()).toBe("watching");
    expect(savedRuns()).toHaveLength(1);
  });

  it("off stops adding and leaves the runs already added", async () => {
    resetHealthRunSteps(health([workout(1, 2)]));
    await openHealthRuns(UID, 70);
    await lookForHealthRuns(UID, { weightKg: 70, viaSwitch: true });
    turnOffHealthRuns(UID);
    expect(phase()).toBe("off");
    expect(savedRuns()).toHaveLength(1);
    await settle();
    expect(readDoc(SETTINGS)?.runImport).toBe("off");
  });

  it("reads the account again when Settings opens: off on another phone is off here", async () => {
    resetHealthRunSteps(health([]));
    await openHealthRuns(UID, 70);
    await lookForHealthRuns(UID, { weightKg: 70, viaSwitch: true });
    await settle();
    seedFirestore({ [SETTINGS]: { runImport: "off" } });
    await refreshHealthRuns(UID);
    expect(phase()).toBe("off");
    expect(runImportChoiceHere(UID)).toBe("off");
  });
});

describe("runs that arrive by themselves", () => {
  let source: ReturnType<typeof health>;
  const later = (minutes: number) => Date.now() + minutes * 60_000;
  beforeEach(async () => {
    source = health([]);
    resetHealthRunSteps(source);
    await openHealthRuns(UID, 70);
    await lookForHealthRuns(UID, { weightKg: 70, viaSwitch: true });
  });

  it("are added when the app is next opened, and put on Home's line", async () => {
    source.workouts = [workout(1, 0)];
    restart(source);
    await openHealthRuns(UID, 70);
    expect(savedRuns()).toEqual([`${RUNS}/${healthRunId(id(1))}`]);
    expect(healthRunsState().added).toEqual([
      expect.objectContaining({
        runId: healthRunId(id(1)),
        distance: 5000,
        sourceName: "Ana’s Apple Watch",
        recordedByDevice: true,
      }),
    ]);
  });

  it("stay on Home's line across a restart until Home has said them", async () => {
    source.workouts = [workout(1, 0)];
    await passHealthRuns(UID, 70, later(10));
    restart(source);
    primeHealthRuns(UID);
    expect(healthRunsState().added).toHaveLength(1);
    acknowledgeAddedHealthRuns(UID);
    expect(healthRunsState().added).toEqual([]);
    restart(source);
    primeHealthRuns(UID);
    expect(healthRunsState().added).toEqual([]);
    // Said, not removed: the run is still the person's.
    expect(savedRuns()).toHaveLength(1);
  });

  it("are looked for once when the app is opened and reopened within two minutes", async () => {
    const before = source.reads;
    await passHealthRuns(UID, 70, later(10));
    await passHealthRuns(UID, 70, later(11));
    expect(source.reads).toBe(before + 1);
    await passHealthRuns(UID, 70, later(13));
    expect(source.reads).toBe(before + 2);
  });

  it("stop when the account was turned off on another phone", async () => {
    await settle();
    seedFirestore({ [SETTINGS]: { runImport: "off" } });
    source.workouts = [workout(1, 0)];
    await passHealthRuns(UID, 70, later(10));
    expect(phase()).toBe("off");
    expect(savedRuns()).toEqual([]);
  });

  it("change nothing when Health cannot be read", async () => {
    source.workouts = null;
    await passHealthRuns(UID, 70, later(10));
    expect(phase()).toBe("watching");
    expect(savedRuns()).toEqual([]);
  });
});

describe("another account on the phone", () => {
  it("starts from nothing, and a step still waiting for the first cannot move it", async () => {
    const source = health([workout(1, 2)]);
    resetHealthRunSteps(source);
    await openHealthRuns(UID, 70);
    const looking = lookForHealthRuns(UID, { weightKg: 70 });
    primeHealthRuns("ben");
    expect(healthRunsState()).toMatchObject({ uid: "ben", phase: "unknown" });
    await looking;
    expect(healthRunsState()).toMatchObject({ uid: "ben", phase: "unknown" });
    expect(setHealthRuns(UID, { phase: "watching" })).toBe(false);
  });
});

describe("the web's sample", () => {
  beforeEach(() => {
    platform.native = false;
  });

  it("walks through the question and Home's line, and saves nothing", async () => {
    await openHealthRuns(UID, 70);
    expect(healthRunsState()).toMatchObject({ phase: "offer", sample: true });
    expect(await lookForHealthRuns(UID, { weightKg: 70 })).toEqual({
      outcome: "found",
    });
    const { found } = healthRunsState();
    expect(found).toHaveLength(3);
    // One typed into Health, so the note about what counts where shows.
    expect(found.filter((run) => !run.recordedByDevice)).toHaveLength(1);
    expect(await answerHealthRuns(UID, true, 70)).toBe(3);
    const { added } = healthRunsState();
    expect(added).toHaveLength(1);
    dropSampleRun(UID, added[0].runId);
    expect(healthRunsState().added).toEqual([]);
    await settle();
    expect(allPaths()).toEqual([]);
    expect(runImportChoiceHere(UID)).toBeUndefined();
    expect(foundHealthRunsHere(UID)).toEqual([]);
  });

  it("is not offered twice, until Settings asks for it again", async () => {
    primeHealthRuns(UID);
    turnOffHealthRuns(UID);
    expect(phase()).toBe("unavailable");
    resetHealthRunsFlow();
    primeHealthRuns(UID);
    expect(phase()).toBe("unavailable");
    replaySample(UID);
    expect(phase()).toBe("offer");
    await settle();
    expect(allPaths()).toEqual([]);
  });

  it("never shows under automation unless a capture spec asks for it", () => {
    automated(true);
    primeHealthRuns(UID);
    expect(healthRunsState()).toMatchObject({
      phase: "unavailable",
      sample: false,
    });
    resetHealthRunsFlow();
    localStorage.setItem(HEALTH_RUNS_SAMPLE_KEY, "on");
    primeHealthRuns(UID);
    expect(healthRunsState()).toMatchObject({ phase: "offer", sample: true });
  });
});
