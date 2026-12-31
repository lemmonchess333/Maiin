import { Timestamp } from "firebase/firestore";
import { describe, expect, it } from "vitest";
import type { QueuedChange } from "../offlineQueue";
import type { PhoneHolds } from "../phoneHolds";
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
const NOTHING: PhoneHolds = {
  saves: [],
  plan: [],
  weighIns: [],
  drinks: [],
  posts: [],
  weighInsFailed: false,
  drinksFailed: false,
};
const read = (
  saves: QueuedChange[],
  plan: { queuedAt: number }[] = [],
  distance: "km" | "mi" = "km",
  rest: Partial<PhoneHolds> = {},
  weight: "kg" | "lbs" | "st" = "kg"
) =>
  unsyncedChanges(
    { ...NOTHING, saves, plan, ...rest },
    { distance, weight },
    NOW
  ).map((c) => ({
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

  it("names a day's weight by the last one typed, in the reader's own unit", () => {
    const weighIns = [
      { id: "a", date: "2026-12-26", kg: 82 },
      { id: "b", date: "2026-12-25", kg: 82.6 },
      { id: "c", date: "2026-12-26", kg: 82.4 },
    ];
    const rows = (unit: "kg" | "st", weighInsFailed = false) =>
      read([], [], "km", { weighIns, weighInsFailed }, unit).map((r) => [
        r.title,
        r.detail,
        r.state,
        r.count,
      ]);
    expect(rows("kg")).toEqual([
      ["Weigh-in, 82.4 kg", "Today", "waiting", 1],
      ["Weigh-in, 82.6 kg", "Yesterday", "waiting", 1],
    ]);
    expect(rows("st", true)[0]).toEqual([
      "Weigh-in, 12 st 13.7 lb",
      "Today",
      "failed",
      1,
    ]);
    const undone = [...weighIns, { ...weighIns[2], id: "d", undoOf: "c" }];
    expect(read([], [], "km", { weighIns: undone })[0].title).toBe(
      "A change to a weigh-in"
    );
  });

  it("counts drinks, and says changes where one was taken back", () => {
    const drink = (id: string, hour: number, more = {}) => ({
      id,
      date: "2026-12-26",
      delta: 250,
      targetMl: 2000,
      queuedAt: at(26, hour).getTime(),
      ...more,
    });
    const row = (...drinks: ReturnType<typeof drink>[]) =>
      read([], [], "km", { drinks }).map((r) => [r.title, r.detail, r.count]);
    expect(row(drink("a", 9))).toEqual([["A drink", "Today 09:00", 1]]);
    expect(row(drink("a", 9), drink("b", 11))).toEqual([
      ["2 drinks", "Today 11:00", 2],
    ]);
    expect(row(drink("a", 9), drink("b", 11, { undoOf: "a" }))).toEqual([
      ["2 changes to your water", "Today 11:00", 2],
    ]);
    expect(row(drink("b", 11, { undoOf: "z", delta: -250 }))).toEqual([
      ["A change to your water", "Today 11:00", 1],
    ]);
  });

  it("names a post by the session it is about", () => {
    const post = (
      key: string,
      payload: Record<string, unknown>,
      more = {}
    ) => ({
      id: key,
      uid: "u",
      key,
      payload,
      queuedAt: at(26, 18, key.length).getTime(),
      ...more,
    });
    const rows = read([], [], "km", {
      posts: [
        post("a", { type: "run" }),
        post("bb", { type: "workout", workoutName: "Push A" }),
        post("ccc", { type: "run", runName: "Hills" }, { trouble: "refused" }),
      ],
    });
    expect(rows.map((r) => [r.key, r.title, r.state])).toEqual([
      ["ccc", "Post, Hills", "refused"],
      ["bb", "Post, Push A", "waiting"],
      ["a", "Post about a run", "waiting"],
    ]);
  });
});
