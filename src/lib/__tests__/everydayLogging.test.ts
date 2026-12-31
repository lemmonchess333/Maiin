// @vitest-environment jsdom
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1" } },
}));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
import { flushQueue } from "../offlineQueue";
import { auth, db } from "@/lib/firebase";
import {
  resetFirestore,
  seedFirestore,
  readDoc,
  allPaths,
  failNextFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import {
  applyWaterAction,
  queueWater,
  pendingWater,
  flushWater,
  settledWater,
  retireSettled,
  waterSyncError,
  type WaterAction,
} from "../waterActions";
import {
  saveWeightEntry,
  restoreWeightEntry,
  readWeightCorrection,
  parseWeightEntry,
  validWeightDate,
} from "../weightEntry";
import { isDeficitStopUnsaid, PLAN_MOVED_EVENT } from "../deficitStopped";
import { saveQuickMeal, scaleQuickMeal } from "../quickMealEntry";
import { addLocalDays, localDateString } from "../dateHelpers";
import { toast } from "../toast";
import type { QuickAddItem } from "../quickAddOrder";
const today = localDateString();
const waterPath = `users/u1/waterLog/${today}`;
const weightPath = `users/u1/bodyweightLogs/${today}`;
const drink = (id: string, delta: number, undoOf?: string): WaterAction => ({
  id,
  delta,
  date: today,
  queuedAt: Date.now(),
  targetMl: 2000,
  ...(undoOf ? { undoOf } : {}),
});
const meal: QuickAddItem = {
  key: "eggs",
  name: "Eggs and toast",
  portionSize: "1 plate",
  cal: 300,
  pro: 20,
  carb: 30,
  fat: 11,
  bundle: {
    foodName: "Eggs and toast",
    items: [
      {
        name: "Eggs",
        portionSize: "2 eggs",
        calories: 160,
        protein: 14,
        carbs: 0,
        fat: 10,
      },
      {
        name: "Toast",
        portionSize: "1 slice",
        calories: 140,
        protein: 6,
        carbs: 30,
        fat: 1,
      },
    ],
  },
};
beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  vi.clearAllMocks();
  Object.assign(auth, { currentUser: { uid: "u1" } });
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
});
afterEach(async () => {
  await flushWater("u1");
  expect(unfiredFailures()).toEqual([]);
  vi.restoreAllMocks();
});
describe("durable water actions", () => {
  it("keeps offline taps and their original day across a remount, then adds to another device's total", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    queueWater("u1", drink("a", 500));
    queueWater("u1", drink("b", 250));
    await flushWater("u1");
    expect(pendingWater("u1")).toHaveLength(2);
    seedFirestore({ [waterPath]: { ml: 1000 } });
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    await flushWater("u1");
    expect(readDoc(waterPath)?.ml).toBe(1750);
    expect(pendingWater("u1")).toEqual([]);
  });
  it("retries a failed commit without losing the tap or duplicating it", async () => {
    failNextFirestore("commit");
    queueWater("u1", drink("a", 500));
    await flushWater("u1");
    expect(waterSyncError("u1")).toBeTruthy();
    expect(pendingWater("u1")).toHaveLength(1);
    await flushWater("u1");
    queueWater("u1", drink("a", 500));
    await flushWater("u1");
    expect(readDoc(waterPath)?.ml).toBe(500);
  });
  it("undo removes only that drink, even when repeated after later drinks", async () => {
    for (const action of [
      drink("a", 500),
      drink("b", 250),
      drink("undo", -500, "a"),
      drink("undo-again", -500, "a"),
    ])
      queueWater("u1", action);
    await flushWater("u1");
    expect(readDoc(waterPath)?.ml).toBe(250);
  });
  it("rejects a conflicting undo without blocking subsequent drinks", async () => {
    seedFirestore({
      [waterPath]: { ml: 100, waterReceipts: { a: { delta: 500 } } },
    });
    queueWater("u1", drink("undo", -500, "a"));
    queueWater("u1", drink("b", 250));
    await flushWater("u1");
    expect(readDoc(waterPath)?.ml).toBe(350);
    expect(pendingWater("u1")).toEqual([]);
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("Water changed")
    );
  });
  it("does not accept a tap if storage is full or the account changed", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(queueWater("u1", drink("a", 250))).toBe(false);
    expect(queueWater("u2", drink("b", 250))).toBe(false);
  });
  it("undo inverts the actual clamped delta", () => {
    const first = applyWaterAction(100, {}, drink("a", -250));
    expect(
      applyWaterAction(first.ml, first.receipts, drink("u", 250, "a")).ml
    ).toBe(100);
  });
});
describe("committed water awaiting its snapshot", () => {
  /* The queue entry has to go the moment the transaction commits or the
     flush loop spins on it, but the listener is a separate round-trip.
     Between the two the card had a fresh total nowhere to read and no
     queued action left to add, so it rendered the figure from BEFORE
     the tap. `waterFlash.auth.spec.ts` covers the window itself in a
     real browser — the fake here delivers snapshots on a drained
     microtask queue, so the gap does not exist in jsdom. What IS
     testable here is the overlay's own contract. */
  it("moves a committed tap out of the queue and into the overlay", async () => {
    queueWater("u1", drink("s1", 250));
    expect(pendingWater("u1")).toHaveLength(1);
    expect(settledWater("u1")).toHaveLength(0);

    await flushWater("u1");

    expect(
      pendingWater("u1"),
      "the flush loop would spin on a kept entry"
    ).toHaveLength(0);
    expect(settledWater("u1").map((a) => a.id)).toEqual(["s1"]);
  });

  it("holds the overlay while the snapshot still lacks the receipt", async () => {
    queueWater("u1", drink("s2", 250));
    await flushWater("u1");
    retireSettled("u1", {});
    expect(settledWater("u1").map((a) => a.id)).toEqual(["s2"]);
  });

  /* The cap has to age from the COMMIT, not the tap.
     On a weak connection a tap can sit in the queue for minutes before
     its transaction returns, so measuring from `queuedAt` meant it
     arrived on the bridge already past the cap — and the very next
     snapshot, one that predates the commit and carries no receipt for
     it, tore the bridge down. The total then fell by a whole drink
     until the receipt landed: a dip on exactly the connection the
     bridge exists to cover. The pair below is the contract — the wait
     does not age the bridge, and the backstop still fires. */
  it("holds the bridge for a tap that waited out the cap in the queue", async () => {
    const clock = vi.spyOn(Date, "now");
    const tapped = 1_700_000_000_000;
    clock.mockReturnValue(tapped);
    queueWater("u1", { ...drink("slow", 250), queuedAt: tapped });
    clock.mockReturnValue(tapped + 120_000);
    await flushWater("u1");

    retireSettled("u1", {});

    expect(
      settledWater("u1").map((a) => a.id),
      "a two-minute wait in the queue is not two minutes on the bridge"
    ).toEqual(["slow"]);
  });

  it("still drops a bridge entry no snapshot ever accounts for", async () => {
    const clock = vi.spyOn(Date, "now");
    const tapped = 1_700_000_000_000;
    clock.mockReturnValue(tapped);
    queueWater("u1", { ...drink("stuck", 250), queuedAt: tapped });
    await flushWater("u1");

    clock.mockReturnValue(tapped + 61_000);
    retireSettled("u1", {});

    expect(
      settledWater("u1"),
      "the backstop is what stops a lost receipt inflating the total forever"
    ).toHaveLength(0);
  });

  it("retires it the moment a snapshot carries its receipt", async () => {
    queueWater("u1", drink("s3", 250));
    await flushWater("u1");
    retireSettled("u1", { s3: { delta: 250 } });
    expect(settledWater("u1")).toHaveLength(0);
  });

  it("re-applying a retired-late tap is a no-op, never a double count", () => {
    /* Why holding the overlay is safe at all: once the receipt exists,
       applying the same action again returns the state untouched. If
       this stopped holding, the overlay would inflate the total for as
       long as it lived rather than merely bridging a gap. */
    const action = drink("s4", 250);
    const after = applyWaterAction(250, { s4: { delta: 250 } }, action);
    expect(after.ml).toBe(250);
  });

  it("scopes the overlay to the account that logged it", async () => {
    queueWater("u1", drink("s5", 250));
    await flushWater("u1");
    expect(settledWater("u1")).toHaveLength(1);
    expect(settledWater("u2")).toHaveLength(0);
  });
});

describe("weight correction", () => {
  it("accepts commas and pounds, rejects malformed or future dates", () => {
    expect(parseWeightEntry("78,4", "kg")).toBe(78.4);
    expect(parseWeightEntry("172.8", "lbs")).toBeCloseTo(78.381);
    expect(parseWeightEntry("78..4", "kg")).toBeNull();
    expect(parseWeightEntry("0", "kg")).toBeNull();
    expect(validWeightDate("2026-02-30", "2026-09-06")).toBe(false);
    expect(validWeightDate("2026-09-07", "2026-09-06")).toBe(false);
  });
  it("saves the row and profile atomically, then restores only this edit", async () => {
    seedFirestore({
      "users/u1": {
        weightKg: 80,
        targetCalories: 2200,
        targetProtein: 176,
        program: { goal: "cut" },
        theme: "dark",
      },
      [weightPath]: { date: today, weight: 80, source: "manual" },
    });
    failNextFirestore("commit");
    await expect(saveWeightEntry("u1", today, 78.412)).rejects.toThrow();
    expect(readDoc(weightPath)?.weight).toBe(80);
    expect(readDoc("users/u1")?.weightKg).toBe(80);
    const undo = await saveWeightEntry("u1", today, 78.412);
    expect(readDoc(weightPath)?.weight).toBe(78.412);
    expect(readDoc("users/u1")?.weightKg).toBe(78.412);
    expect(readDoc("users/u1")?.targetProtein).toBe(173);
    // The day's carbs and fat are worked out from the calorie target, not
    // stored (App1 Q21).
    expect(readDoc("users/u1")).not.toHaveProperty("targetCarbs");
    expect(readDoc("users/u1")).not.toHaveProperty("targetFat");
    await undo();
    expect(readDoc(weightPath)?.weight).toBe(80);
    expect(readDoc("users/u1")?.theme).toBe("dark");
    expect(readDoc("users/u1")?.weightKg).toBe(80);
  });
  it("undoes an older build's entry, whose receipt also mirrored carbs and fat", async () => {
    // Saved by a build from before App1 Q24, then the profile was stripped
    // of the retired fields: the undo must still put the weight back.
    seedFirestore({
      "users/u1": {
        weightKg: 78,
        targetCalories: 2200,
        targetProtein: 173,
        program: { goal: "cut" },
      },
      [weightPath]: {
        date: today,
        weight: 78,
        source: "manual",
        editId: "old-build",
        editReceipt: {
          before: { date: today, weight: 80, source: "manual" },
          profileBefore: {
            weightKg: 80,
            targetProtein: 176,
            targetCarbs: 210,
            targetFat: 62,
          },
          mirror: {
            weightKg: 78,
            targetProtein: 173,
            targetCarbs: 214,
            targetFat: 60,
          },
          targetCalories: 2200,
          goal: "cut",
        },
      },
    });
    await restoreWeightEntry("u1", today, 78, "old-build");
    expect(readDoc(weightPath)?.weight).toBe(80);
    expect(readDoc("users/u1")).toMatchObject({
      weightKg: 80,
      targetProtein: 176,
    });
    expect(readDoc("users/u1")).not.toHaveProperty("targetCarbs");
    expect(readDoc("users/u1")).not.toHaveProperty("targetFat");
  });
  it("backdating never changes the current profile anchor", async () => {
    seedFirestore({ "users/u1": { weightKg: 80 } });
    const undo = await saveWeightEntry("u1", "2025-01-01", 75);
    expect(readDoc("users/u1")?.weightKg).toBe(80);
    await undo();
    expect(readDoc("users/u1/bodyweightLogs/2025-01-01")).toBeUndefined();
  });
  it("cannot undo a newer same-day entry", async () => {
    const undo = await saveWeightEntry("u1", today, 80);
    await saveWeightEntry("u1", today, 81);
    await expect(undo()).rejects.toThrow("newer weight");
    expect(readDoc(weightPath)?.weight).toBe(81);
  });
  it("recovers the original undo when acknowledgement cleanup fails", async () => {
    seedFirestore({
      [weightPath]: { date: today, weight: 80, source: "manual" },
    });
    const remove = vi
      .spyOn(Storage.prototype, "removeItem")
      .mockImplementation(() => {
        throw new Error("storage");
      });
    await expect(saveWeightEntry("u1", today, 78)).rejects.toThrow(
      "Weight saved"
    );
    remove.mockRestore();
    const undo = await saveWeightEntry("u1", today, 78);
    await undo();
    expect(readDoc(weightPath)?.weight).toBe(80);
  });
});
describe("a weigh-in that ends a loss", () => {
  const PROGRAM = "users/u1/programState/current";
  const cutter = {
    weightKg: 54.4,
    heightCm: 170,
    age: 30,
    activityLevel: "moderate",
    sex: "female",
    goalWeightKg: 54,
    weeklyRateKg: -0.75,
    targetCalories: 1276,
    targetProtein: 120,
    program: { goal: "cut", currentPhase: "build" },
    theme: "dark",
  };
  const moved = vi.fn();
  beforeEach(() => {
    moved.mockClear();
    window.addEventListener(PLAN_MOVED_EVENT, moved);
    seedFirestore({
      "users/u1": cutter,
      [PROGRAM]: { goal: "cut", workouts: [] },
    });
  });
  afterEach(() => window.removeEventListener(PLAN_MOVED_EVENT, moved));

  it("saves the plan on the profile and the lifting plan, and marks it unsaid", async () => {
    expect(isDeficitStopUnsaid("u1")).toBe(false);
    await saveWeightEntry("u1", today, 53);
    expect(readDoc("users/u1")).toMatchObject({
      weightKg: 53,
      goalWeightKg: 53,
      weeklyRateKg: 0,
      program: { goal: "recomp", currentPhase: "build" },
      theme: "dark",
    });
    expect(readDoc("users/u1")?.targetCalories).toBeGreaterThan(1850);
    expect(readDoc(PROGRAM)).toEqual({ goal: "recomp", workouts: [] });
    expect(isDeficitStopUnsaid("u1")).toBe(true);
    expect(moved).toHaveBeenCalledTimes(1);
  });

  it("puts all of it back on Undo", async () => {
    const undo = await saveWeightEntry("u1", today, 53);
    await undo();
    expect(readDoc("users/u1")).toEqual(cutter);
    expect(readDoc(PROGRAM)).toEqual({ goal: "cut", workouts: [] });
    expect(isDeficitStopUnsaid("u1")).toBe(false);
    expect(moved).toHaveBeenCalledTimes(2);
  });

  it("keeps a plan chosen since on Undo, and puts the weight back", async () => {
    const undo = await saveWeightEntry("u1", today, 53);
    const chosen = {
      goalWeightKg: 58,
      weeklyRateKg: 0.25,
      targetCalories: 2200,
      program: { goal: "lean bulk", currentPhase: "build" },
    };
    seedFirestore({ "users/u1": { ...readDoc("users/u1"), ...chosen } });
    await undo();
    expect(readDoc("users/u1")).toMatchObject({ ...chosen, weightKg: 54.4 });
  });

  it("gives the loss back when the right weight is typed over a slip", async () => {
    // 45 for 65.
    seedFirestore({ "users/u1": { ...cutter, weightKg: 65.2 } });
    await saveWeightEntry("u1", today, 45);
    expect(readDoc("users/u1")?.weeklyRateKg).toBe(0);
    await saveWeightEntry("u1", today, 65);
    expect(readDoc("users/u1")).toMatchObject({
      weightKg: 65,
      goalWeightKg: 54,
      weeklyRateKg: -0.75,
      targetCalories: 1276,
      program: { goal: "cut", currentPhase: "build" },
    });
    expect(readDoc(PROGRAM)?.goal).toBe("cut");
    expect(isDeficitStopUnsaid("u1")).toBe(false);
    // And a third weigh-in that day is an ordinary one.
    await saveWeightEntry("u1", today, 64.9);
    expect(readDoc("users/u1")).toMatchObject({
      weightKg: 64.9,
      weeklyRateKg: -0.75,
    });
  });

  it("leaves the plan alone for an earlier day's weigh-in", async () => {
    await saveWeightEntry("u1", "2025-01-01", 50);
    expect(readDoc("users/u1")).toEqual(cutter);
    expect(isDeficitStopUnsaid("u1")).toBe(false);
  });

  describe("found later to be a slip", () => {
    const START = new Date(2026, 9, 5, 8);
    const dayKey = (n: number) => localDateString(addLocalDays(START, n));
    const onDay = (n: number) => vi.setSystemTime(addLocalDays(START, n));
    // 65 kg and 170 cm, losing half a kilo a week to 60.
    const losing = {
      ...cutter,
      weightKg: 65.2,
      goalWeightKg: 60,
      weeklyRateKg: -0.5,
      targetCalories: 1530,
      targetProtein: 143,
    };
    const lossBack = {
      goalWeightKg: 60,
      weeklyRateKg: -0.5,
      targetCalories: 1530,
      program: { goal: "cut", currentPhase: "build" },
    };
    const stopped = { weeklyRateKg: 0, program: { goal: "recomp" } };
    const profile = () => readDoc("users/u1");

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ["Date"], now: START });
      seedFirestore({ "users/u1": losing });
      await saveWeightEntry("u1", dayKey(0), 65);
      // 45 typed for 65 the next morning.
      onDay(1);
      await saveWeightEntry("u1", dayKey(1), 45);
      expect(profile()).toMatchObject({ ...stopped, goalWeightKg: 45 });
    });
    afterEach(() => vi.useRealTimers());

    it("gives the loss back at the next day's weigh-in", async () => {
      onDay(2);
      const undo = await saveWeightEntry("u1", dayKey(2), 64.9);
      expect(profile()).toMatchObject({ ...lossBack, weightKg: 64.9 });
      expect(readDoc(PROGRAM)?.goal).toBe("cut");
      expect(isDeficitStopUnsaid("u1")).toBe(false);
      await undo();
      expect(profile()).toMatchObject({ ...stopped, weightKg: 45 });
      expect(readDoc(PROGRAM)?.goal).toBe("recomp");
    });

    it("gives it back when the slip is put right the day after", async () => {
      onDay(2);
      await saveWeightEntry("u1", dayKey(1), 64.8);
      expect(profile()).toMatchObject({ ...lossBack, weightKg: 64.8 });
      expect(readDoc(PROGRAM)?.goal).toBe("cut");
    });

    it("gives it back at the weight since, once there is one", async () => {
      // 53 for 58: too near what they weigh next to be sure of.
      await saveWeightEntry("u1", dayKey(1), 53);
      onDay(2);
      await saveWeightEntry("u1", dayKey(2), 57);
      expect(profile()).toMatchObject({ ...stopped, weightKg: 57 });
      await saveWeightEntry("u1", dayKey(1), 58);
      expect(profile()).toMatchObject({ ...lossBack, weightKg: 57 });
    });

    it("gives it back when the slip is undone after another weigh-in", async () => {
      await saveWeightEntry("u1", dayKey(1), 53);
      onDay(2);
      await saveWeightEntry("u1", dayKey(2), 57);
      const { kg, editId } = (await readWeightCorrection("u1", dayKey(1)))!;
      await restoreWeightEntry("u1", dayKey(1), kg, editId!);
      expect(profile()).toMatchObject({ ...lossBack, weightKg: 57 });
      expect(readDoc(PROGRAM)?.goal).toBe("cut");
      expect(isDeficitStopUnsaid("u1")).toBe(false);
    });

    it("remembers the loss through a second slip, and its Undo", async () => {
      const undo = await saveWeightEntry("u1", dayKey(1), 46);
      expect(profile()).toMatchObject({ ...stopped, weightKg: 46 });
      await undo();
      await saveWeightEntry("u1", dayKey(1), 46);
      await saveWeightEntry("u1", dayKey(1), 65);
      expect(profile()).toMatchObject({ ...lossBack, weightKg: 65 });
    });

    it("moves a learned target back too, one that has moved since included", async () => {
      const [before, since] = ["2026-10-01T08:00:00Z", "2026-10-06T20:00:00Z"];
      const learned = (lastApplied: number, lastAppliedAt: string) => ({
        adaptiveCapState: { lastApplied, lastAppliedAt, maintenance: 2000 },
      });
      seedFirestore({ "users/u1": { ...losing, ...learned(1450, before) } });
      await saveWeightEntry("u1", dayKey(1), 65.1);
      await saveWeightEntry("u1", dayKey(1), 45);
      expect(profile()).toMatchObject(learned(2000, before));
      seedFirestore({ "users/u1": { ...profile(), ...learned(2010, since) } });
      onDay(2);
      await saveWeightEntry("u1", dayKey(2), 65);
      expect(profile()).toMatchObject({ ...lossBack, ...learned(1450, since) });
    });

    it.each([
      ["a few kilos put back on", 2, 49.5, {}],
      ["the same weight weeks later", 16, 65, {}],
      ["a weight unlike the one before it", 2, 85, {}],
      ["a plan chosen since", 2, 65, { goalWeightKg: 50, weeklyRateKg: 0.25 }],
    ])("does not give it back for %s", async (_what, day, kg, chosen) => {
      seedFirestore({ "users/u1": { ...profile(), ...chosen } });
      onDay(day);
      await saveWeightEntry("u1", dayKey(day), kg);
      expect(profile()).toMatchObject({
        ...stopped,
        goalWeightKg: kg,
        ...chosen,
        weightKg: kg,
      });
    });

    it("does not give it back to someone just under 18.5 who is over it again", async () => {
      seedFirestore({ "users/u1": { ...cutter, weightKg: 54.4 } });
      await saveWeightEntry("u1", dayKey(1), 53);
      onDay(8);
      await saveWeightEntry("u1", dayKey(8), 55);
      expect(profile()).toMatchObject({ ...stopped, weightKg: 55 });
    });

    it("leaves the profile's weight alone for a day before the last one", async () => {
      onDay(3);
      await saveWeightEntry("u1", dayKey(0), 66);
      expect(profile()).toMatchObject({ ...stopped, weightKg: 45 });
    });
  });
});
describe("repeat meal correction", () => {
  it("scales every item without modifying the saved favourite", () => {
    const scaled = scaleQuickMeal(meal, 0.5);
    expect(scaled.cal).toBe(150);
    expect(scaled.bundle?.items[0].protein).toBe(7);
    expect(scaled.bundle?.items[1].carbs).toBe(15);
    expect(meal.cal).toBe(300);
    expect(meal.bundle?.items[0].protein).toBe(14);
  });
  it("reuses a retained retry identity and soft-deletes only its occurrence", async () => {
    const remove = vi
      .spyOn(Storage.prototype, "removeItem")
      .mockImplementation(() => {
        throw new Error("storage");
      });
    await saveQuickMeal("u1", meal, today);
    remove.mockRestore();
    const undo = await saveQuickMeal("u1", meal, today);
    await flushQueue(db, "u1");
    expect(allPaths().filter((p) => p.includes("/meals/"))).toHaveLength(1);
    await saveQuickMeal("u1", meal, today);
    await undo();
    await flushQueue(db, "u1");
    const entries = allPaths()
      .filter((p) => p.includes("/meals/"))
      .map((path) => readDoc(path)!);
    expect(entries).toHaveLength(2);
    expect(entries.filter((entry) => !entry.deletedAt)).toHaveLength(1);
  });
  it("undo preserves an edited meal in Recently Deleted", async () => {
    const undo = await saveQuickMeal("u1", meal, today);
    await flushQueue(db, "u1");
    const path = allPaths().find((p) => p.includes("/meals/"))!;
    seedFirestore({ [path]: { ...readDoc(path), totalCalories: 500 } });
    await undo();
    await flushQueue(db, "u1");
    expect(readDoc(path)?.totalCalories).toBe(500);
    expect(readDoc(path)?.deletedAt).toBeTruthy();
  });
});
