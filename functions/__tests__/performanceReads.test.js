/**
 * What one person's performance compute reads.
 *
 * The daily and weekly jobs hold ten people's reads in memory at once, so
 * each read is bounded, newest first, and leaves out what the compute never
 * looks at: a run's recorded route, a meal's items. The answer is the one
 * the whole documents gave.
 *
 * Driven through `computeAndWritePerformanceForUser` over a small database
 * that orders, limits and selects as Firestore does.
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
  _internal: { WINDOW_READ_LIMITS },
} = require("../performanceEngine");

const TODAY = "2026-10-14";
const ts = (iso) => admin.firestore.Timestamp.fromDate(new Date(iso));
const comparable = (v) => (v && v.toMillis ? v.toMillis() : v);

afterEach(() => vi.restoreAllMocks());

/** `rows` is `{ workouts: [...], runs: [...], ... }`. Returns the document
 *  written, every field each collection handed over, and the most documents
 *  any one read of it returned. */
async function compute(rows, { select = true } = {}) {
  const handedOver = {};
  const mostRead = {};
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
      let found = (rows[name] || []).filter((row) =>
        (ops.where || []).every(([field, op, value]) => {
          const a = comparable(row[field]);
          const b = comparable(value);
          return op === ">=" ? a >= b : a <= b;
        })
      );
      const [field, direction] = ops.order || ["date", "asc"];
      found = [...found].sort((x, y) => {
        const by = comparable(x[field]) < comparable(y[field]) ? -1 : 1;
        return direction === "desc" ? -by : by;
      });
      found = found.slice(0, ops.limit ?? Infinity);
      const docs = found.map((row, i) => {
        const data = ops.fields
          ? Object.fromEntries(
              ops.fields.filter((f) => f in row).map((f) => [f, row[f]])
            )
          : row;
        for (const key of Object.keys(data))
          (handedOver[name] ||= new Set()).add(key);
        return { id: `${name}${i}`, data: () => data };
      });
      mostRead[name] = Math.max(mostRead[name] || 0, docs.length);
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
  return { written, handedOver, mostRead };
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
      exercises: [{ category: "chest", sets: [{ reps: 5, weightKg: 100 }] }],
    },
  ],
  bodyweightLogs: [{ date: "2026-10-13", weight: 80 }],
};

describe("what one compute reads", () => {
  it("takes neither a run's route nor a meal's items", async () => {
    const { handedOver } = await compute(WEEK);
    expect([...handedOver.runs]).not.toContain("routePoints");
    expect([...handedOver.runs]).not.toContain("splits");
    expect([...handedOver.meals]).not.toContain("items");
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
      liftSessions: 1,
    });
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
        date: "2026-10-01",
        completedAt: ts("2026-10-01T09:00:00Z"),
        weight: 80,
      };
      const limit = WINDOW_READ_LIMITS[name];
      await compute({ [name]: Array(limit - 1).fill(row) });
      expect(warn).not.toHaveBeenCalled();
      const { mostRead } = await compute({
        [name]: Array(limit + 1).fill(row),
      });
      expect(mostRead[name]).toBe(limit);
      expect(warn).toHaveBeenCalledWith(
        "fetchWindowData: read limit reached",
        expect.objectContaining({ collection: name })
      );
    }
  );
});
