/**
 * What one person's performance compute reads.
 *
 * The daily and weekly jobs compute ten people at once in one process, and
 * a person may save any document up to Firestore's one megabyte. So each
 * read names its fields, takes a few documents at a time, newest first, and
 * keeps only totals of them. The answer is the one the whole documents gave.
 *
 * Driven through `computeAndWritePerformanceForUser` over a small database
 * that orders, limits, pages and selects as Firestore does.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "demo-tropos";
const admin = require("../lib/adminSdk");
if (!admin.apps.length) admin.initializeApp();
const real = admin.firestore();
const {
  computeAndWritePerformanceForUser,
  _internal: { WINDOW_READ_LIMITS, WINDOW_READS },
} = require("../performanceEngine");
const { PAGE_SIZE } = require("../lib/boundedReads");

const TODAY = "2026-10-14";
const ts = (iso) => admin.firestore.Timestamp.fromDate(new Date(iso));
const comparable = (v) => (v && v.toMillis ? v.toMillis() : v);

afterEach(() => vi.restoreAllMocks());

/** `rows` is `{ workouts: [...], runs: [...], ... }`. Returns the document
 *  written, every field each collection handed over, how many documents
 *  were read of each, and the most of the person's documents in memory at
 *  once: a page is let go when the next one is asked for. */
async function compute(rows, { select = true } = {}) {
  const handedOver = {};
  const read = {};
  const inMemory = {};
  let mostInMemory = 0;
  let written = null;
  const query = (name, ops = {}) => ({
    where: (field, op, value) =>
      query(name, {
        ...ops,
        where: [...(ops.where || []), [field, op, value]],
      }),
    orderBy: (field, direction = "asc") =>
      query(name, { ...ops, order: [field, direction] }),
    limit: (n) => query(name, { ...ops, limit: n }),
    startAfter: (doc) => query(name, { ...ops, after: doc.at }),
    select: (...fields) =>
      select ? query(name, { ...ops, fields }) : query(name, ops),
    count: () => ({
      get: async () => ({ data: () => ({ count: (rows[name] || []).length }) }),
    }),
    doc: (id) => ({
      get: async () => ({ exists: false, data: () => undefined }),
      set: async (value) => {
        if (name === "performance") written = { id, ...value };
      },
    }),
    get: async () => {
      const found = (rows[name] || []).filter((row) =>
        (ops.where || []).every(([field, op, value]) => {
          const a = comparable(row[field]);
          const b = comparable(value);
          return op === ">=" ? a >= b : a <= b;
        })
      );
      const [field, direction] = ops.order || ["date", "asc"];
      found.sort((x, y) => {
        const a = comparable(x[field]);
        const b = comparable(y[field]);
        const by = a < b ? -1 : a > b ? 1 : 0;
        return direction === "desc" ? -by : by;
      });
      const from = (ops.after ?? -1) + 1;
      const docs = found
        .slice(from, from + (ops.limit ?? Infinity))
        .map((row, i) => {
          const data = ops.fields
            ? Object.fromEntries(
                ops.fields.filter((f) => f in row).map((f) => [f, row[f]])
              )
            : row;
          for (const key of Object.keys(data))
            (handedOver[name] ||= new Set()).add(key);
          return { id: `${name}${from + i}`, at: from + i, data: () => data };
        });
      // The window's reads are the ones with a range; the last session's
      // day is a read of one.
      if (ops.where) {
        read[name] = (read[name] || 0) + docs.length;
        inMemory[name] = docs.length;
        mostInMemory = Math.max(
          mostInMemory,
          Object.values(inMemory).reduce((a, b) => a + b, 0)
        );
        // Not answered at once, so reads made together would overlap here.
        await Promise.resolve();
        inMemory[name] = 0;
      }
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  });
  vi.spyOn(real, "collection").mockReturnValue({
    doc: () => ({
      get: async () => ({ exists: true, data: () => ({}) }),
      collection: (name) => query(name),
    }),
  });
  await computeAndWritePerformanceForUser("ann", TODAY);
  return { written, handedOver, read, mostInMemory };
}

const run = (day, more = {}) => ({
  date: day,
  completedAt: ts(`${day}T09:00:00Z`),
  distance: 5000,
  duration: 1800,
  activityType: "easy",
  routePoints: [{ lat: 1, lng: 2 }],
  splits: [300, 301],
  ...more,
});
const meal = (day, more = {}) => ({
  date: day,
  totalCalories: 2200,
  totalProtein: 140,
  items: [{ name: "Porridge" }],
  ...more,
});

const WEEK = {
  runs: [
    run("2026-10-12"),
    run("2026-10-13", { activityType: "tempo" }),
    run("2026-10-13", { intervalData: { reps: 6 }, distance: 7000 }),
    run("2026-10-10", { isInvalid: true, distance: 90000 }),
    run("2026-10-11", { savedAnyway: true, distance: 90000 }),
    run("2026-09-25", { distance: 8000 }),
  ],
  meals: [
    meal("2026-10-12"),
    meal("2026-10-13", { deletedAt: "2026-10-13" }),
    meal("2026-10-14"),
  ],
  workouts: [
    {
      date: "2026-10-13",
      totalVolume: 4000,
      notes: "Felt strong",
      exercises: [{ category: "chest", sets: [{ reps: 5, weightKg: 100 }] }],
    },
    // Saved before a workout stated its volume: added up from its sets.
    {
      date: "2026-10-12",
      exercises: [
        {
          category: "back",
          sets: [
            { reps: 10, weightKg: 100 },
            { reps: 5, weightKg: 100 },
          ],
        },
        { category: "Cardio", sets: [{ reps: 1 }] },
        { category: "arms", sets: [] },
      ],
    },
  ],
  bodyweightLogs: [
    { date: "2026-10-13", weight: 80 },
    { date: "2026-10-05", weight: 82 },
    { date: "2026-10-12", weight: "eighty" },
  ],
};

describe("what one compute reads", () => {
  it("takes neither a run's route, a meal's items nor a workout's notes", async () => {
    const { handedOver } = await compute(WEEK);
    expect([...handedOver.runs]).not.toContain("routePoints");
    expect([...handedOver.runs]).not.toContain("splits");
    expect([...handedOver.meals]).not.toContain("items");
    expect([...handedOver.workouts]).not.toContain("notes");
  });

  it("comes to the same answer as reading each document whole", async () => {
    const { written: trimmed } = await compute(WEEK);
    vi.restoreAllMocks();
    const { written: whole } = await compute(WEEK, { select: false });
    const answer = ({ computedAt: _c, updatedAt: _u, ...rest }) => rest;
    expect(answer(trimmed)).toEqual(answer(whole));
    expect(trimmed.aggregates).toMatchObject({
      runSessions: 3,
      runKm: 17,
      runQualityCount: 2,
      mealDaysLogged: 2,
      liftSessions: 2,
      liftTonnage: 4000 + 1500,
      liftHardSets: 2,
      bwCurrent7dAvg: 80,
      bwPrevious7dAvg: 82,
    });
    expect(trimmed.baseline).toMatchObject({ weeksUsed: 1, runKm: 8 });
  });

  it("holds one page of a person's documents at a time, however many they have", async () => {
    const busy = (row) => Array.from({ length: 60 }, () => row);
    const { mostInMemory, read, written } = await compute({
      workouts: busy(WEEK.workouts[0]),
      runs: busy(run("2026-10-13")),
      meals: busy(meal("2026-10-13")),
      bodyweightLogs: busy({ date: "2026-10-13", weight: 80 }),
    });
    expect(mostInMemory).toBe(PAGE_SIZE);
    expect(read).toEqual({
      workouts: 60,
      runs: 60,
      meals: 60,
      bodyweightLogs: 60,
    });
    expect(written.aggregates).toMatchObject({
      liftSessions: 60,
      runSessions: 60,
      avgDailyCalories: 60 * 2200,
      bwCurrent7dAvg: 80,
    });
  });

  it("keeps the same few plain values of a document, whatever was put in it", () => {
    // A document as large as Firestore takes, in every field a read names.
    const deep = Array.from({ length: 2000 }, (_, i) => ({
      a: { b: [i, "x"] },
    }));
    const text = "x".repeat(100_000);
    for (const [name, { fields, take }] of Object.entries(WINDOW_READS))
      for (const value of [deep, { deep }, text])
        for (const field of fields) {
          const plain = {
            date: "2026-10-13",
            distance: 5000,
            duration: 1800,
            weight: 80,
          };
          const row = take({ ...plain, [field]: value });
          expect(JSON.stringify(row).length, `${name}.${field}`).toBeLessThan(
            200
          );
        }
  });

  it("stops at its limit, keeps the newest, and says so", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    // More than the limit in the weeks before, and one run this week.
    const runs = Array.from({ length: WINDOW_READ_LIMITS.runs + 50 }, () =>
      run("2026-09-20")
    );
    const { written } = await compute({ runs: [...runs, run("2026-10-13")] });
    expect(written.aggregates.runSessions).toBe(1);
    expect(warn).toHaveBeenCalledWith("fetchWindowData: read limit reached", {
      uid: "ann",
      collection: "runs",
      limit: WINDOW_READ_LIMITS.runs,
    });
  });

  it.each(Object.keys(WINDOW_READ_LIMITS))(
    "has a limit on %s, and is quiet below it",
    async (name) => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const row = {
        date: "2026-10-13",
        completedAt: ts("2026-10-13T09:00:00Z"),
        weight: 80,
      };
      const limit = WINDOW_READ_LIMITS[name];
      await compute({ [name]: Array(limit - 1).fill(row) });
      expect(warn).not.toHaveBeenCalled();
      const { read } = await compute({ [name]: Array(limit + 1).fill(row) });
      expect(read[name]).toBe(limit);
      expect(warn).toHaveBeenCalledWith(
        "fetchWindowData: read limit reached",
        expect.objectContaining({ collection: name })
      );
    }
  );
});
