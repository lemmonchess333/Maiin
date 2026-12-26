import { Timestamp } from "firebase/firestore";
import { describe, expect, it } from "vitest";
import type { QueuedChange } from "../offlineQueue";
import { unsyncedChanges } from "../unsynced";

const NOW = new Date(2026, 11, 26, 19, 0);
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute);
const stamp = (d: Date) => Timestamp.fromDate(d);

let n = 0;
const change = (
  collection: string,
  doc: string,
  data: Record<string, unknown>,
  more: Partial<QueuedChange> = {}
): QueuedChange => ({
  id: `q${++n}`,
  target: `users/u/${collection}/${doc}`,
  collectionPath: `users/u/${collection}`,
  merge: false,
  data,
  queuedAt: at(26, 18).getTime() + n,
  failed: false,
  refused: false,
  ...more,
});
const plain = (s: string) => s.replace(/\u00a0/g, " ");
const read = (
  queued: QueuedChange[],
  plan: { queuedAt: number }[] = [],
  unit: "km" | "mi" = "km"
) =>
  unsyncedChanges(queued, plan, unit, NOW).map((c) => ({
    ...c,
    title: plain(c.title),
    detail: plain(c.detail),
  }));

describe("unsyncedChanges", () => {
  it("names a run, a workout and a meal as their owner would", () => {
    const rows = read([
      change("runs", "r", {
        name: "Easy run",
        distance: 5000,
        startedAt: stamp(at(26, 18, 32)),
      }),
      change("workouts", "w", {
        notes: "Push A — Week 3",
        completedAt: stamp(at(25, 7, 2)),
      }),
      change("meals", "m", {
        foodName: "Salmon and rice",
        totalCalories: 600,
        createdAt: stamp(at(24, 13, 5)),
      }),
    ]);
    // Newest first.
    expect(rows.map((r) => [r.kind, r.title, r.detail])).toEqual([
      ["meal", "Salmon and rice", "Thu 24 Dec 13:05 · 600 kcal"],
      ["workout", "Push A", "Yesterday 07:02"],
      ["run", "Easy run, 5.0 km", "Today 18:32"],
    ]);
    expect(rows[0].art).toBeDefined();
  });

  it("gives a run in the reader's own distance", () => {
    expect(
      read([change("runs", "r", { distance: 16093.44 })], [], "mi")[0].title
    ).toBe("Run, 10.0 mi");
  });

  it("is one line for a thing however many changes to it wait, by its worst", () => {
    const rows = read([
      change("meals", "m", { foodName: "Oats", totalCalories: 420 }),
      change(
        "meals",
        "m",
        { foodName: "Big oats", totalCalories: 500 },
        { merge: true, failed: true }
      ),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: "Big oats",
      state: "failed",
      count: 1,
    });
    expect(rows[0].detail).toContain("500 kcal");
  });

  it("says a meal logged and then deleted is deleted", () => {
    expect(
      read([
        change("meals", "m", { foodName: "Oats", totalCalories: 420 }),
        change("meals", "m", { deletedAt: 1 }, { merge: true }),
      ])[0]
    ).toMatchObject({
      title: "Oats",
      detail: expect.stringMatching(/deleted$/),
    });
  });

  it("does not guess at what an edit was made to", () => {
    const edit = (
      collection: string,
      doc: string,
      data: Record<string, unknown>
    ) => read([change(collection, doc, data, { merge: true })])[0].title;
    expect(edit("meals", "m", { deletedAt: 1 })).toBe("A deleted meal");
    expect(edit("meals", "m", { deletedAt: null })).toBe("A restored meal");
    expect(edit("meals", "m", { totalCalories: 1 })).toBe("A change to a meal");
    expect(edit("runs", "r", { name: "Canal loop" })).toBe(
      "Run renamed Canal loop"
    );
    expect(edit("runs", "r", { shoeId: "s" })).toBe("A change to a run");
    expect(edit("workouts", "w", { sharedActivityId: "p" })).toBe(
      "A change to a workout"
    );
    expect(edit("settings", "x", { dates: [] })).toBe("A change in Settings");
  });

  it("knows one the server will never take from one that may land", () => {
    expect(
      read([
        change("meals", "a", {}, { failed: true, refused: true }),
        change("meals", "b", {}, { failed: true }),
        change("meals", "c", {}),
      ]).map((r) => r.state)
    ).toEqual(["waiting", "failed", "refused"]);
  });

  it("puts the plan's changes on one line that counts them", () => {
    const queuedAt = at(26, 9, 15).getTime();
    expect(read([], [{ queuedAt }])[0]).toMatchObject({
      kind: "plan",
      title: "A change to your plan",
      detail: "Today 09:15",
      count: 1,
    });
    expect(read([], [{ queuedAt: 0 }, { queuedAt }])[0]).toMatchObject({
      title: "2 changes to your plan",
      count: 2,
    });
  });
});
