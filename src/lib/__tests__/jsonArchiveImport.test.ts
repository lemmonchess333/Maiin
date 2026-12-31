/**
 * The Tropos backup, out and back: what `exportBackupJson` writes and
 * `importBackupJson` puts back, against the one Firestore fake.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));

import { Timestamp } from "firebase/firestore";
import {
  allPaths,
  batchLog,
  failNextFirestore,
  readDoc,
  resetFirestore,
  seedFirestore,
  writeLog,
} from "@/test/firestoreHarness";
import { savedRunDoc, savedWorkoutDoc } from "@/test/sessionFixtures";
import { builtInCircuit } from "@/features/circuit/builtInCircuits";
import { BACKUP_KINDS } from "@/lib/backupFormat";
import { circuitWorkoutFields } from "@/lib/circuitCompletion";
import { exportBackupJson } from "@/lib/export";
import { ImportConnectionError } from "@/lib/importExisting";
import {
  JsonArchiveImportError,
  importBackupJson,
  parseBackupJson,
} from "@/lib/jsonArchiveImport";

const ME = "users/me";
const NEW = "users/new";
const TODAY = "2026-10-25";
const at = (iso: string) => Timestamp.fromDate(new Date(iso));

type Docs = Record<string, Record<string, unknown>>;

/** One of everything a backup holds, as the app saves it. */
function everything(): Docs {
  return {
    "workouts/bench": savedWorkoutDoc("2026-10-20", {
      notes: "Felt strong",
      totalVolume: 800,
      programmeCompletion: { context: { dayIndex: 1 }, policy: {} },
    }),
    "workouts/circuit": circuitWorkoutFields({
      uid: "me",
      completionId: "c1",
      startedAt: new Date(2026, 8, 7, 7).getTime(),
      circuit: builtInCircuit({ kit: "minimal", minutes: 10 }),
      outcome: {
        intervalsDone: 10,
        roundsDone: 2,
        workSecondsDone: 400,
        activeSeconds: 580,
        finished: true,
        effort: "hard",
      },
      bodyweightKg: 70,
    }),
    "runs/morning": savedRunDoc("2026-10-21", {
      notes: "Canal and back",
      relativeEffort: "harder",
      heartRate: { avg: 148, max: 171, source: "watch" },
      healthImport: { recordedByDevice: true, workoutId: "hk-1" },
      splits: [{ km: 1, seconds: 301.5 }],
      startedAt: at("2026-10-21T06:30:00.250Z"),
      points: [
        { lat: 51.507351, lon: -0.127758, altitude: 12.5, timestamp: 1.7e12 },
        { lat: 51.508, lon: -0.128, altitude: null, timestamp: 1.7e12 + 4000 },
      ],
      isInvalid: false,
      savedAnyway: false,
    }),
    "meals/oats": {
      date: "2026-10-22",
      foodName: "Oats and whey",
      meal: "breakfast",
      items: [{ name: "Oats", calories: 380 }],
      totalCalories: 520,
      totalProtein: 42,
      totalCarbs: 62,
      totalFat: 10,
      totalFiber: 9,
      totalMicros: { iron: 4.2 },
      createdAt: at("2026-10-22T07:10:00Z"),
      deletedAt: null,
    },
    "dailyNutrition/2026-10-22": {
      date: "2026-10-22",
      targetCalories: 2400,
      targetProtein: 150,
      targetCarbs: 260,
      targetFat: 80,
    },
    "bodyweightLogs/2026-10-20": {
      date: "2026-10-20",
      weight: 76.2,
      source: "manual",
      updatedAt: at("2026-10-20T07:00:00Z"),
    },
    "waterLog/2026-10-20": { ml: 2250, targetMl: 2500 },
    "savedRoutines/push": {
      name: "Push day",
      sourceAuthorId: "me",
      sourceAuthorName: "Sam",
      exercises: [
        {
          exerciseId: "bench-press",
          summary: "3 × 8 × 60 kg",
          setCount: 3,
          targetReps: 8,
          targetWeightKg: 60,
        },
      ],
      createdAt: at("2026-10-01T09:00:00Z"),
    },
    "savedRoutes/canal": {
      name: "Canal loop",
      distanceMeters: 5120,
      source: "run",
      coords: [-0.127758, 51.507351, -0.128, 51.508],
      createdAt: at("2026-10-02T09:00:00Z"),
    },
    "foodFavourites/flat-white": {
      name: "Flat white",
      calories: 120,
      protein: 6.5,
      carbs: 9,
      fat: 6,
      pinned: true,
      lastUsed: at("2026-10-23T09:00:00Z"),
      useCount: 14,
    },
    "shoes/daily": {
      name: "Daily",
      brand: "Asics",
      totalKm: 412.4,
      maxKm: 800,
      isDefault: true,
      retired: false,
      addedAt: at("2026-05-01T09:00:00Z"),
      role: "race",
    },
    "customExercises/custom-belt-squat-1": {
      name: "Belt Squat",
      category: "Legs",
      muscleGroup: "Quadriceps & Glutes",
      equipment: "Machine",
      caloriesPerMinute: 6.5,
      tip: "Feet low",
      createdAtMs: 1.79e12,
    },
    "customIntervals/custom-interval-1": {
      name: "Track 12 × 400",
      spec: { reps: 12, workDistance: 400, restDuration: 60 },
      createdAtMs: 1.79e12,
    },
    "crossTraining/xt-1": {
      date: "2026-10-22",
      sport: "bike",
      durationMin: 45,
      effort: "easy",
      distanceM: 22000,
      avgHr: 128,
      note: "Towpath",
      createdAtMs: 1.79e12,
    },
    "checkins/2026-10-12": {
      weekKey: "2026-10-12",
      feel: "good_fit",
      focus: "runs",
      createdAt: 1.79e12,
    },
  };
}

const under = (root: string, docs: Docs): Docs =>
  Object.fromEntries(
    Object.entries(docs).map(([path, data]) => [`${root}/${path}`, data])
  );

/** An account's documents, by collection and id. */
function account(root: string): Docs {
  return Object.fromEntries(
    allPaths()
      .filter((path) => path.startsWith(`${root}/`))
      .map((path) => [path.slice(root.length + 1), readDoc(path)!])
      .filter(([path]) => !String(path).startsWith("stats/"))
  );
}

const online = (onLine: boolean) =>
  Object.defineProperty(globalThis, "navigator", {
    value: { onLine },
    configurable: true,
  });

beforeEach(() => {
  resetFirestore();
  online(true);
});
afterEach(() => online(true));

describe("a Tropos backup", () => {
  it("holds one of everything here, so nothing it names is untested", () => {
    const kinds = new Set(
      Object.keys(everything()).map((p) => p.split("/")[0])
    );
    expect([...kinds].sort()).toEqual(
      BACKUP_KINDS.map((kind) => kind.collection).sort()
    );
  });

  it("puts every record back as it was, under its own id, in an empty account", async () => {
    seedFirestore(under(ME, everything()));
    const file = await exportBackupJson("me");

    const count = Object.keys(everything()).length;
    expect(await importBackupJson("new", file, { todayKey: TODAY })).toEqual({
      restored: count,
      alreadyHere: 0,
      unread: 0,
    });
    const back = everything();
    // The person's own routine is theirs on the new account too, so its
    // loads still show.
    back["savedRoutines/push"].sourceAuthorId = "new";
    expect(account(NEW)).toStrictEqual(back);
  });

  it("adds nothing to the account it came from", async () => {
    seedFirestore(under(ME, everything()));
    const file = await exportBackupJson("me");

    const count = Object.keys(everything()).length;
    expect(await importBackupJson("me", file, { todayKey: TODAY })).toEqual({
      restored: 0,
      alreadyHere: count,
      unread: 0,
    });
    expect(writeLog()).toEqual([]);
    expect(account(ME)).toEqual(everything());
  });

  it("brings back what was deleted since, and leaves later edits alone", async () => {
    seedFirestore(under(ME, everything()));
    const file = await exportBackupJson("me");

    resetFirestore();
    const now = everything();
    delete now["runs/morning"];
    now["workouts/bench"].notes = "Edited since";
    // A deleted meal is kept a while, marked.
    now["meals/oats"].deletedAt = at("2026-10-24T08:00:00Z");
    // One of the person's own things leaves a mark, and nothing else.
    const ride = "crossTraining/xt-1";
    now[ride] = { deletedAt: at("2026-10-24T08:00:00Z") };
    seedFirestore(under(ME, now));

    expect(
      await importBackupJson("me", file, { todayKey: TODAY })
    ).toMatchObject({ restored: 3 });
    const back = {
      ...everything(),
      "workouts/bench": now["workouts/bench"],
      // The rules take an item back over its mark only when it says so.
      [ride]: { ...everything()[ride], deletedAt: null },
    };
    expect(account(ME)).toEqual(back);

    // And a second time, nothing more.
    expect(
      await importBackupJson("me", file, { todayKey: TODAY })
    ).toMatchObject({ restored: 0 });
    expect(account(ME)).toEqual(back);
  });

  it("leaves out what was deleted, and what only means something where it is", async () => {
    const docs = everything();
    docs["workouts/bench"].sharedActivityId = "post-1";
    docs["bodyweightLogs/2026-10-20"].editReceipt = { before: null };
    docs["waterLog/2026-10-20"].waterReceipts = { a: { ml: 250 } };
    docs["meals/gone"] = {
      ...docs["meals/oats"],
      deletedAt: at("2026-10-24T08:00:00Z"),
    };
    docs["customExercises/custom-dropped-1"] = {
      deletedAt: at("2026-10-24T08:00:00Z"),
    };
    docs["runs/thrown-away"] = savedRunDoc("2026-10-19", {
      isInvalid: true,
      savedAnyway: false,
    });
    // Someone else's session, kept as a routine before loads were left out.
    docs["savedRoutines/push"].sourceAuthorId = "someone";
    seedFirestore(under(ME, docs));

    const file = await exportBackupJson("me");
    expect(file).not.toMatch(
      /post-1|editReceipt|waterReceipts|"gone"|custom-dropped|thrown-away|60 kg/
    );
    expect(JSON.parse(file).savedRoutines[0]).toMatchObject({
      sourceAuthorId: "someone",
      exercises: [{ summary: "3 × 8", targetWeightKg: 0 }],
    });
    expect(JSON.parse(file).meals).toHaveLength(1);
    expect(JSON.parse(file).runs).toHaveLength(1);
  });

  it("keeps the account’s own default shoe the default", async () => {
    seedFirestore(under(ME, everything()));
    const file = await exportBackupJson("me");
    seedFirestore({
      [`${NEW}/shoes/race`]: { ...everything()["shoes/daily"], name: "Race" },
    });
    await importBackupJson("new", file, { todayKey: TODAY });
    expect(readDoc(`${NEW}/shoes/daily`)).toMatchObject({ isDefault: false });
    expect(readDoc(`${NEW}/shoes/race`)).toMatchObject({ isDefault: true });
  });

  it("restores the exercises a person made before the workouts that name them", () => {
    const order = BACKUP_KINDS.map((kind) => kind.collection);
    expect(order.indexOf("customExercises")).toBeLessThan(
      order.indexOf("workouts")
    );
  });

  it("writes nothing the rules would turn the whole restore down for", async () => {
    const docs = everything();
    docs["shoes/daily"].role = "slippers";
    docs["customExercises/custom-belt-squat-1"].madeUp = true;
    seedFirestore(under(ME, docs));
    const file = await exportBackupJson("me");
    await importBackupJson("new", file, { todayKey: TODAY });
    expect(readDoc(`${NEW}/shoes/daily`)).not.toHaveProperty("role");
    expect(
      readDoc(`${NEW}/customExercises/custom-belt-squat-1`)
    ).not.toHaveProperty("madeUp");
  });

  it("sends no more than a commit can carry when the runs hold their routes", async () => {
    const points = Array.from({ length: 500 }, (_, i) => ({
      lat: 51.5 + i / 1e5,
      lon: -0.12 - i / 1e5,
      altitude: 12.345678901234,
      accuracy: 5.4321,
      speed: 2.987654321,
      timestamp: 1.7e12 + i * 4000,
      rawLat: 51.5 + i / 1e5,
      rawLon: -0.12 - i / 1e5,
    }));
    seedFirestore(
      Object.fromEntries(
        Array.from({ length: 60 }, (_, i) => [
          `${ME}/runs/r${i}`,
          savedRunDoc("2026-10-20", { points }),
        ])
      )
    );
    const file = await exportBackupJson("me");
    expect(
      await importBackupJson("new", file, { todayKey: TODAY })
    ).toMatchObject({ restored: 60 });
    expect(batchLog().length).toBeGreaterThan(1);
    for (const batch of batchLog()) expect(batch.length).toBeLessThan(25);
  });

  it("is all of it or nothing: no file without the server’s answer", async () => {
    seedFirestore(under(ME, everything()));
    failNextFirestore("getDocs", { path: `${ME}/runs`, code: "unavailable" });
    await expect(exportBackupJson("me")).rejects.toThrow(ImportConnectionError);
    online(false);
    await expect(exportBackupJson("me")).rejects.toThrow(ImportConnectionError);
  });

  it("does not restore offline, where it could not see what is here", async () => {
    seedFirestore(under(ME, everything()));
    const file = await exportBackupJson("me");
    online(false);
    await expect(
      importBackupJson("me", file, { todayKey: TODAY })
    ).rejects.toThrow(ImportConnectionError);
    expect(writeLog()).toEqual([]);
  });
});

describe("parseBackupJson", () => {
  const backup = (kinds: Record<string, unknown>) =>
    JSON.stringify({ schemaVersion: 2, ...kinds });
  const code = (text: string) => {
    try {
      parseBackupJson(text, TODAY);
    } catch (error) {
      return (error as JsonArchiveImportError).code;
    }
    return null;
  };

  it("counts the records it cannot read, and keeps the rest", () => {
    const { kinds, unread } = parseBackupJson(
      backup({
        bodyweightLogs: [
          { id: "2026-10-20", date: "2026-10-20", weight: 76 },
          { id: "2026-10-21", date: "2026-10-20", weight: 76 },
          { id: "2026-10-22", date: "2026-10-22", weight: 7600 },
          // Dated after today.
          { id: "2026-11-20", date: "2026-11-20", weight: 76 },
        ],
        workouts: [
          { date: "2026-10-20", exercises: [] },
          { id: "a/meals/b", date: "2026-10-20", exercises: [] },
          { id: "ok", date: "2026-10-20", exercises: [] },
          { id: "bad", date: "2026-10-20", exercises: ["Bench"] },
          null,
        ],
        runs: [{ id: "r", distance: 5000, duration: 1500, completedAt: "now" }],
      }),
      TODAY
    );
    expect(kinds.flatMap(({ records }) => [...records.keys()])).toEqual([
      "ok",
      "2026-10-20",
    ]);
    expect(unread).toBe(8);
  });

  it("says why a file is not one it can restore", () => {
    expect(code("{bad json")).toBe("ARCHIVE_INVALID_JSON");
    expect(code("[]")).toBe("ARCHIVE_UNSUPPORTED_SCHEMA");
    expect(code(JSON.stringify({ schemaVersion: 1, workouts: [] }))).toBe(
      "ARCHIVE_UNSUPPORTED_SCHEMA"
    );
    expect(code(backup({ workouts: [], runs: [] }))).toBe("ARCHIVE_EMPTY");
  });
});
