/**
 * The scheduled jobs' reads of one person's sessions and meals
 * (lib/boundedReads.js): a few documents at a time, newest first, up to a
 * limit, keeping only plain values of each.
 */
import { describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  PAGES_AT_ONCE,
  PAGE_SIZE,
  WEEK_READ_LIMIT,
  readLogsSince,
  readNewest,
  readRunsDated,
} = require("../lib/boundedReads");
const { activeDateKeysFromLogs } = require("../lib/activeDates");
const { RACE_RUN_FIELDS, takeRaceRun } = require("../lib/raceDayCompletion");

const at = (iso) => ({
  toDate: () => new Date(iso),
  toMillis: () => new Date(iso).getTime(),
});
const comparable = (v) => (v && v.toMillis ? v.toMillis() : v);

/** A person whose collections hold `rows`, ordered, limited, paged and
 *  selected as Firestore does. `pages` is how many each read returned. */
function person(rows) {
  const pages = [];
  const query = (name, ops = {}) => ({
    where: (field, op, value) =>
      query(name, {
        ...ops,
        where: [...(ops.where || []), [field, op, value]],
      }),
    orderBy: (field) => query(name, { ...ops, order: field }),
    limit: (limit) => query(name, { ...ops, limit }),
    startAfter: (doc) => query(name, { ...ops, after: doc.at }),
    select: (...fields) => query(name, { ...ops, fields }),
    get: async () => {
      if (!ops.fields.includes(ops.order))
        throw new Error(`a cursor needs ${ops.order} among the fields`);
      const found = (rows[name] || [])
        .filter((row) =>
          (ops.where || []).every(([field, op, value]) => {
            const a = comparable(row[field]);
            const b = comparable(value);
            return op === ">=" ? a >= b : a <= b;
          })
        )
        .sort((a, b) =>
          comparable(a[ops.order]) < comparable(b[ops.order]) ? 1 : -1
        );
      const from = (ops.after ?? -1) + 1;
      const docs = found.slice(from, from + ops.limit).map((row, i) => ({
        at: from + i,
        data: () =>
          Object.fromEntries(
            ops.fields.filter((f) => f in row).map((f) => [f, row[f]])
          ),
      }));
      pages.push(docs.length);
      return { docs };
    },
  });
  return { ref: { collection: (name) => query(name) }, pages };
}

const run = (date, more = {}) => ({
  date,
  completedAt: at(`${date}T09:00:00Z`),
  distance: 5000,
  duration: 1800,
  routePoints: [1, 2, 3],
  ...more,
});

describe("reading one person's documents", () => {
  const days = (n) =>
    Array.from({ length: n }, (_, i) => ({
      date: `2026-10-${String(i + 1).padStart(2, "0")}`,
    }));
  const read = ({ ref }, options) =>
    readNewest(ref.collection("workouts"), {
      orderBy: "date",
      fields: ["date"],
      limit: 1000,
      take: (data) => data.date,
      ...options,
    });

  it("goes a page at a time, newest first, to the end", async () => {
    const who = person({ workouts: days(12) });
    const found = await read(who);
    expect(found).toEqual(
      days(12)
        .map((d) => d.date)
        .reverse()
    );
    expect(who.pages).toEqual([PAGE_SIZE, PAGE_SIZE, 2]);
  });

  it("stops at its limit, and says so only when it met it", async () => {
    const onLimit = vi.fn();
    expect(
      await read(person({ workouts: days(7) }), { limit: 8, onLimit })
    ).toHaveLength(7);
    expect(onLimit).not.toHaveBeenCalled();
    const who = person({ workouts: days(12) });
    expect(await read(who, { limit: 8, onLimit })).toEqual(
      days(12)
        .map((d) => d.date)
        .reverse()
        .slice(0, 8)
    );
    expect(who.pages).toEqual([PAGE_SIZE, 3]);
    expect(onLimit).toHaveBeenCalledOnce();
  });

  it("leaves out what does not count, and still reads on past it", async () => {
    const who = person({
      runs: [
        ...Array.from({ length: 7 }, () => run("2026-10-13", { distance: 10 })),
        run("2026-10-12"),
      ],
    });
    expect(
      await readRunsDated(who.ref, "2026-10-12", "2026-10-18")
    ).toMatchObject([{ date: "2026-10-12", distance: 5000 }]);
  });

  it("reads a few people's pages at once, and gives up its place on a fault", async () => {
    let open = 0;
    let most = 0;
    const slow = (fault) => {
      const { ref } = person({ workouts: days(7) });
      const query = ref.collection("workouts");
      const watch = (q) => ({
        ...q,
        orderBy: (...a) => watch(q.orderBy(...a)),
        select: (...a) => watch(q.select(...a)),
        limit: (n) => watch(q.limit(n)),
        startAfter: (d) => watch(q.startAfter(d)),
        get: async () => {
          most = Math.max(most, (open += 1));
          await new Promise((resolve) => setImmediate(resolve));
          open -= 1;
          if (fault) throw new Error("unavailable");
          return q.get();
        },
      });
      return { ref: { collection: () => watch(query) } };
    };
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) => read(slow(i % 2 === 0)))
    );
    expect(most).toBe(PAGES_AT_ONCE);
    expect(results.map((r) => r.value?.length)).toEqual(
      Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? undefined : 7))
    );
    most = 0;
    await Promise.all(Array.from({ length: 10 }, () => read(slow(false))));
    expect(most).toBe(PAGES_AT_ONCE);
  });

  it("stops at a week's limit for someone with thousands", async () => {
    const who = person({
      runs: Array.from({ length: WEEK_READ_LIMIT + 60 }, () =>
        run("2026-10-13")
      ),
    });
    const runs = await readRunsDated(who.ref, "2026-10-12", "2026-10-18");
    expect(runs).toHaveLength(WEEK_READ_LIMIT);
    expect(Math.max(...who.pages)).toBe(PAGE_SIZE);
  });
});

describe("the days someone logged something", () => {
  const LOGS = {
    workouts: [{ date: "2026-11-12", exercises: [{ sets: [{}] }] }],
    runs: [
      run("2026-11-11"),
      // Before runs had a day: by when it finished, where the person is.
      run("2026-11-10", {
        date: undefined,
        completedAt: at("2026-11-10T22:30:00Z"),
      }),
      run("2026-11-08", { savedAnyway: true }),
    ],
    meals: [
      { date: "2026-11-09", items: [{ name: "Porridge" }] },
      { date: "2026-11-13", items: [] },
      { date: "2026-11-14", items: [{}], deletedAt: "2026-11-14" },
    ],
  };
  const since = (logs) =>
    readLogsSince(person(logs).ref, {
      from: "2026-11-08",
      fromTimestamp: at("2026-11-08T00:00:00Z"),
    });

  it("are the days the whole documents gave", async () => {
    const whole = {
      ...LOGS,
      runs: LOGS.runs.map((r) => ({
        ...r,
        completedAtMs: r.completedAt.toMillis(),
      })),
    };
    for (const zone of ["Europe/London", "Asia/Tokyo"]) {
      const keys = activeDateKeysFromLogs(await since(LOGS), zone);
      expect(keys.sort(), zone).toEqual(
        activeDateKeysFromLogs(whole, zone).sort()
      );
    }
    expect(activeDateKeysFromLogs(await since(LOGS), "Asia/Tokyo")).toContain(
      "2026-11-11"
    );
  });
});

describe("what is kept of a document", () => {
  it("is a few plain values, whatever was put in it", async () => {
    const deep = Array.from({ length: 2000 }, (_, i) => ({ a: [i, "x"] }));
    const huge = [deep, { deep }, { toDate: deep }, "x".repeat(100_000)];
    const size = (rows) => JSON.stringify(rows).length;
    for (const value of huge) {
      for (const field of ["date", "distance", "duration", "isInvalid"]) {
        const row = run("2026-11-10", { [field]: value });
        const { ref } = person({ runs: [row], workouts: [row], meals: [row] });
        const logs = await readLogsSince(ref, {
          from: "2026-11-08",
          fromTimestamp: at("2026-11-08T00:00:00Z"),
        });
        expect(size(logs), field).toBeLessThan(300);
      }
      const odd = run("2026-11-10", { completedAt: value });
      const runs = await readRunsDated(
        person({ runs: [odd] }).ref,
        "2026-11-08",
        "2026-11-12"
      );
      expect(size(runs), "completedAt").toBeLessThan(300);
      for (const field of RACE_RUN_FIELDS)
        expect(
          size(takeRaceRun({ ...run("2026-11-10"), [field]: value })),
          field
        ).toBeLessThan(300);
    }
  });
});
