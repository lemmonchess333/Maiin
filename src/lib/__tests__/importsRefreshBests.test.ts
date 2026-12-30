// @vitest-environment jsdom
/**
 * Importing history refreshes the best-lift map. A stored map wins over a
 * rebuild (`loadLiftRecords`), so an import that wrote workouts and left
 * the map as it was would never be seen by it: the workout screen would
 * celebrate a "new best" an imported session already beat, and the
 * three-session count would miss every imported session. Both importers,
 * saved at once and through the offline queue, against the one Firestore fake
 * (ADR-0009). (jsdom: the queue lives in localStorage.)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore");
const owner = vi.hoisted(() => ({ currentUser: { uid: "u1" } }));
vi.mock("@/lib/firebase", () => ({ db: {}, auth: owner }));
vi.mock("@/lib/errorReporting", () => ({ captureError: vi.fn() }));

import { commitLiftRecords, loadLiftRecords } from "../liftRecordsStore";
import { importBackupJson } from "../jsonArchiveImport";
import { ImportConnectionError } from "../importExisting";
import { importWorkoutsCsv } from "../workoutCsvImport";
import { flushQueue, getQueueLength } from "../offlineQueue";
import {
  failNextFirestore,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { savedWorkoutDoc } from "@/test/sessionFixtures";

const benchBest = (records: { map: Record<string, unknown> }) =>
  (records.map["Bench Press"] as Record<string, { weight: number } | null>)?.[
    "5rm"
  ]?.weight;

/** One Tropos session of bench at 60 kg, and the map it left stored. */
async function storedMapAfterOneSession() {
  seedFirestore({
    "users/u1/workouts/first": savedWorkoutDoc("2026-11-02", {
      exercises: [
        {
          exerciseId: "bench-press",
          exerciseName: "Bench Press",
          category: "chest",
          caloriesBurned: 0,
          sets: [{ setNumber: 1, weightKg: 60, reps: 5 }],
        },
      ],
    }),
  });
  const loaded = await loadLiftRecords("u1");
  await commitLiftRecords("u1", loaded, {
    map: loaded.map,
    lifts: [],
    date: "2026-11-02",
  });
  const stored = await loadLiftRecords("u1");
  expect(benchBest(stored)).toBe(60);
  expect(stored.sessionCounts).toEqual({ "Bench Press": 1 });
}

const bench = (weightKg: number) => [
  {
    exerciseId: "bench-press",
    exerciseName: "Bench Press",
    category: "chest",
    caloriesBurned: 0,
    sets: [{ setNumber: 1, weightKg, reps: 5, type: "working" }],
  },
];

const BACKUP = JSON.stringify({
  schemaVersion: 2,
  workouts: [
    { id: "a", date: "2026-09-14", exercises: bench(100) },
    { id: "b", date: "2026-09-21", exercises: bench(95) },
  ],
});

const CSV = [
  "Date,Exercise,Set,Weight (kg),Reps,Type,RPE",
  '2026-09-14,"Bench Press",1,100,5,working,8',
  '2026-09-21,"Bench Press",1,95,5,working,8',
].join("\n");

const importers = [
  ["a Tropos JSON backup", () => importBackupJson("u1", BACKUP)],
  ["a workout CSV", () => importWorkoutsCsv("u1", CSV)],
] as const;

function setOnline(onLine: boolean) {
  Object.defineProperty(navigator, "onLine", {
    value: onLine,
    configurable: true,
  });
}

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  setOnline(true);
});

afterEach(() => setOnline(true));

describe("importing workouts over a stored best-lift map", () => {
  it.each(importers)(
    "rebuilds the map from every workout after %s",
    async (_name, runImport) => {
      await storedMapAfterOneSession();

      await runImport();

      const records = await loadLiftRecords("u1");
      expect(benchBest(records)).toBe(100);
      expect(records.sessionCounts).toEqual({ "Bench Press": 3 });
    }
  );

  it.each(importers)(
    "does not start %s offline, where it could not see what is here",
    async (_name, runImport) => {
      setOnline(false);
      await expect(runImport()).rejects.toThrow(ImportConnectionError);
      expect(getQueueLength("u1")).toBe(0);
    }
  );

  it.each(importers)(
    "rebuilds the map once %s that lost its connection part-way reaches the server",
    async (_name, runImport) => {
      await storedMapAfterOneSession();

      failNextFirestore("commit", { code: "unavailable" });
      await runImport();
      expect(getQueueLength("u1")).toBe(2);
      await flushQueue({} as never, "u1");
      expect(getQueueLength("u1")).toBe(0);

      const records = await loadLiftRecords("u1");
      expect(benchBest(records)).toBe(100);
      expect(records.sessionCounts).toEqual({ "Bench Press": 3 });
    }
  );
});
