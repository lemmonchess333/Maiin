/**
 * useShoes — third exemplar of the ADR-0009 Firestore seam, picked for the
 * shape the other two don't cover: a mutation-heavy hook whose writes go
 * through the guarded wrappers (`addDocGuarded` / `updateDocGuarded`) and a
 * reconciler that reads a whole collection and commits an atomic batch.
 *
 * The reconciler is the reason it's worth testing: it exists because shoe
 * mileage silently stayed at zero for every run started from the default
 * shoe, and it applies the same run-eligibility gate the rest of the app
 * uses. Both of those are rules about DATA, so a stub that returns a fixed
 * array cannot check them — you need a store you can seed and then read
 * back.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

// Mutable auth seam lets account changes occur while the hook stays mounted.
let mockUid: string | null = "u1";
vi.mock("@/lib/auth", () => ({
  useUid: () => mockUid,
}));

import { useShoes, type MileageRecount } from "../useShoes";
import {
  seedFirestore,
  resetFirestore,
  readDoc,
  flushSnapshots,
  failNextFirestore,
  unfiredFailures,
  batchLog,
  writeLog,
  deferReads,
  pendingReads,
  releaseRead,
} from "@/test/firestoreHarness";
import { savedRunDoc } from "@/test/sessionFixtures";
import { Timestamp } from "firebase/firestore";
import { parseLocalDate } from "@/lib/dateHelpers";

const DAY = "2026-06-01";
const addedOn = (day: string) => Timestamp.fromDate(parseLocalDate(day));

function shoe(name: string, over: Record<string, unknown> = {}) {
  return {
    name,
    brand: "Brand",
    totalKm: 0,
    maxKm: 600,
    isDefault: false,
    retired: false,
    addedAt: addedOn("2026-01-10"),
    alert85Shown: false,
    alert100Shown: false,
    ...over,
  };
}

async function mounted() {
  const { result } = renderHook(() => useShoes());
  await waitFor(() => expect(result.current.loading).toBe(false));
  return result;
}

beforeEach(() => {
  mockUid = "u1";
  resetFirestore();
  vi.clearAllMocks();
});

describe("loading", () => {
  it("sorts retired shoes to the bottom and defaults missing fields", async () => {
    seedFirestore({
      "users/u1/shoes/old": shoe("Old", { retired: true }),
      "users/u1/shoes/new": { name: "New" },
    });
    const result = await mounted();

    expect(result.current.shoes.map((s) => s.id)).toEqual(["new", "old"]);
    expect(result.current.shoes[0]).toMatchObject({ maxKm: 600, totalKm: 0 });
    expect(result.current.activeShoes.map((s) => s.id)).toEqual(["new"]);
  });

  it("prefers the flagged default", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("A"),
      "users/u1/shoes/b": shoe("B", { isDefault: true }),
    });
    const result = await mounted();
    expect(result.current.defaultShoe?.id).toBe("b");
  });

  it("falls back to the first ACTIVE shoe when none is flagged", async () => {
    // Racks reach this state by retiring the shoe that held the flag.
    seedFirestore({
      "users/u1/shoes/retired": shoe("Retired", { retired: true }),
      "users/u1/shoes/a": shoe("A"),
    });
    const result = await mounted();
    expect(result.current.defaultShoe?.id).toBe("a");
  });

  it("surfaces a subscription error instead of an empty rack", async () => {
    failNextFirestore("onSnapshot", { times: 10 });
    const result = await mounted();
    expect(result.current.error).not.toBeNull();
    expect(result.current.shoes).toEqual([]);
  });
});

describe("what a pair is for", () => {
  const ROLES_KEY = "u1:tropos.running.shoeRoles";
  const roles = (result: Awaited<ReturnType<typeof mounted>>) =>
    result.current.shoes.map((s) => [s.id, s.role]);

  beforeEach(() => localStorage.clear());

  it("is read from the pair, so every phone has it", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("A", { role: "race" }),
      "users/u1/shoes/b": shoe("B"),
      "users/u1/shoes/c": shoe("C", { role: "slippers" }),
    });
    expect(roles(await mounted())).toEqual([
      ["a", "race"],
      ["b", null],
      ["c", null],
    ]);
  });

  it("is saved on the pair, and changed and taken off there", async () => {
    seedFirestore({ "users/u1/shoes/a": shoe("A") });
    const result = await mounted();
    await act(() => result.current.setRole("a", "tempo"));
    expect(readDoc("users/u1/shoes/a")?.role).toBe("tempo");
    expect(roles(result)).toEqual([["a", "tempo"]]);

    await act(() => result.current.setRole("a", null));
    // Kept as null: with no field, another phone's old role would go up.
    expect(readDoc("users/u1/shoes/a")).toHaveProperty("role", null);
    expect(roles(result)).toEqual([["a", null]]);
  });

  it("shows the one this phone still holds, until the pair has its own", async () => {
    localStorage.setItem(ROLES_KEY, JSON.stringify({ a: "daily", b: "race" }));
    seedFirestore({
      "users/u1/shoes/a": shoe("A"),
      "users/u1/shoes/b": shoe("B", { role: null }),
    });
    const result = await mounted();
    expect(roles(result)).toEqual([
      ["a", "daily"],
      ["b", null],
    ]);

    await act(() => result.current.setRole("a", null));
    expect(roles(result)[0]).toEqual(["a", null]);
    expect(JSON.parse(localStorage.getItem(ROLES_KEY)!)).toEqual({ b: "race" });
  });

  it("asks nothing and makes no pair when the pair has gone", async () => {
    const result = await mounted();
    await act(() => result.current.setRole("gone", "race"));
    expect(readDoc("users/u1/shoes/gone")).toBeUndefined();
  });
});

describe("addShoe", () => {
  it("makes the FIRST active shoe the default, and later ones not", async () => {
    const result = await mounted();

    await act(async () => {
      await result.current.addShoe("First", "Nike", 800);
    });
    await flushSnapshots();
    expect(result.current.shoes).toHaveLength(1);
    expect(result.current.shoes[0]).toMatchObject({
      name: "First",
      maxKm: 800,
      isDefault: true,
    });

    await act(async () => {
      await result.current.addShoe("Second", "Asics");
    });
    await flushSnapshots();
    expect(
      result.current.shoes.find((s) => s.name === "Second")?.isDefault
    ).toBe(false);
  });

  it("treats a rack of only retired shoes as empty for the default rule", async () => {
    seedFirestore({ "users/u1/shoes/old": shoe("Old", { retired: true }) });
    const result = await mounted();

    await act(async () => {
      await result.current.addShoe("Fresh", "Nike");
    });
    await flushSnapshots();

    expect(
      result.current.shoes.find((s) => s.name === "Fresh")?.isDefault
    ).toBe(true);
  });
});

describe("setDefault / retireShoe", () => {
  it("moves the flag, leaving exactly one default", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("A", { isDefault: true }),
      "users/u1/shoes/b": shoe("B"),
    });
    const result = await mounted();

    await act(async () => {
      await result.current.setDefault("b");
    });
    await flushSnapshots();

    expect(
      result.current.shoes.filter((s) => s.isDefault).map((s) => s.id)
    ).toEqual(["b"]);
    expect(batchLog()).toHaveLength(1);
    expect(
      batchLog()[0]
        .map((write) => write.path)
        .sort()
    ).toEqual(["users/u1/shoes/a", "users/u1/shoes/b"]);
  });

  it("keeps the previous default when the atomic change fails, and can retry", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("A", { isDefault: true }),
      "users/u1/shoes/b": shoe("B"),
    });
    const result = await mounted();
    failNextFirestore("commit", { code: "unavailable" });

    await act(async () => {
      await expect(result.current.setDefault("b")).rejects.toMatchObject({
        code: "unavailable",
      });
    });
    expect(unfiredFailures()).toEqual([]);
    expect(readDoc("users/u1/shoes/a")).toMatchObject({ isDefault: true });
    expect(readDoc("users/u1/shoes/b")).toMatchObject({ isDefault: false });
    expect(batchLog()).toHaveLength(0);
    expect(result.current.defaultShoe?.id).toBe("a");

    await act(async () => {
      await result.current.setDefault("b");
    });
    await flushSnapshots();
    expect(result.current.defaultShoe?.id).toBe("b");
    expect(readDoc("users/u1/shoes/a")).toMatchObject({ isDefault: false });
    expect(readDoc("users/u1/shoes/b")).toMatchObject({ isDefault: true });
  });

  it("clears the default flag when retiring, so it can't linger", async () => {
    seedFirestore({ "users/u1/shoes/a": shoe("A", { isDefault: true }) });
    const result = await mounted();

    await act(async () => {
      await result.current.retireShoe("a");
    });

    expect(readDoc("users/u1/shoes/a")).toMatchObject({
      retired: true,
      isDefault: false,
    });
  });
});

describe("unretireShoe", () => {
  it("puts a retired pair back into use with its mileage, beside the default", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("A", { isDefault: true }),
      "users/u1/shoes/old": shoe("Old", { retired: true, totalKm: 742.5 }),
    });
    const result = await mounted();
    await act(async () => {
      await result.current.unretireShoe("old");
    });
    await flushSnapshots();
    expect(result.current.activeShoes.map((s) => s.id)).toContain("old");
    expect(readDoc("users/u1/shoes/old")).toMatchObject({
      retired: false,
      isDefault: false,
      totalKm: 742.5,
    });
    expect(result.current.defaultShoe?.id).toBe("a");
  });

  it("makes it the default when no other pair is in use", async () => {
    seedFirestore({ "users/u1/shoes/old": shoe("Old", { retired: true }) });
    const result = await mounted();
    await act(async () => {
      await result.current.unretireShoe("old");
    });
    expect(readDoc("users/u1/shoes/old")).toMatchObject({
      retired: false,
      isDefault: true,
    });
  });
});

describe("updateMileage", () => {
  it("accrues to one decimal and fires each threshold once", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("A", { totalKm: 480, maxKm: 600 }),
    });
    const result = await mounted();

    let alert: string | null | undefined;
    await act(async () => {
      alert = await result.current.updateMileage("a", 10.25); // 490.25 → 81.7%
    });
    expect(alert).toBeNull();
    expect(readDoc("users/u1/shoes/a")).toMatchObject({ totalKm: 490.3 });

    await flushSnapshots();
    await act(async () => {
      alert = await result.current.updateMileage("a", 30); // 520.3 → 86.7%
    });
    expect(alert).toBe("warning");

    // Crossing 85% again must NOT re-alert — the flag is now set.
    await flushSnapshots();
    await act(async () => {
      alert = await result.current.updateMileage("a", 10);
    });
    expect(alert).toBeNull();

    await flushSnapshots();
    await act(async () => {
      alert = await result.current.updateMileage("a", 100); // past maxKm
    });
    expect(alert).toBe("replace");
  });
});

describe("reconcileMileageFromRuns", () => {
  it("rebuilds totals from run history, a run with no shoe saved counting for the default pair", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("A", { isDefault: true, totalKm: 999 }),
      "users/u1/shoes/b": shoe("B", { totalKm: 999 }),
      // Explicit top-level shoeId
      "users/u1/runs/r1": savedRunDoc(DAY, {
        distance: 5000,
        duration: 1500,
        shoeId: "b",
      }),
      // Legacy nested config
      "users/u1/runs/r2": savedRunDoc(DAY, {
        distance: 10000,
        duration: 3000,
        runConfig: { shoeId: "b" },
      }),
      // No shoe recorded at all — falls back to the CURRENT default.
      "users/u1/runs/r3": savedRunDoc(DAY, { distance: 3000, duration: 900 }),
    });
    const result = await mounted();

    let summary: MileageRecount | undefined;
    await act(async () => {
      summary = await result.current.reconcileMileageFromRuns();
    });

    expect(summary).toEqual({ totalRuns: 3, counted: 3, olderWithoutShoe: 0 });
    expect(readDoc("users/u1/shoes/b")).toMatchObject({ totalKm: 15 });
    expect(readDoc("users/u1/shoes/a")).toMatchObject({ totalKm: 3 });
  });

  it("gives a new first pair no run from before the day it was added", async () => {
    // Two years of runs, then the first pair: a recalculation put all of
    // them on it, and the pair was due for replacement that evening.
    seedFirestore({
      "users/u1/shoes/a": shoe("A", {
        isDefault: true,
        addedAt: addedOn("2026-06-10"),
      }),
      "users/u1/runs/before1": savedRunDoc("2024-05-01", {
        distance: 900_000,
        duration: 300_000,
      }),
      "users/u1/runs/before2": savedRunDoc("2026-06-09", {
        distance: 12_000,
        duration: 3600,
      }),
      "users/u1/runs/thatDay": savedRunDoc("2026-06-10", {
        distance: 5000,
        duration: 1500,
      }),
      "users/u1/runs/after": savedRunDoc("2026-06-12", {
        distance: 4000,
        duration: 1200,
      }),
      // Chosen for the run by hand, so its own date does not matter.
      "users/u1/runs/chosen": savedRunDoc("2026-06-01", {
        distance: 1000,
        duration: 300,
        shoeId: "a",
      }),
    });
    const result = await mounted();
    let summary: MileageRecount | undefined;
    await act(async () => {
      summary = await result.current.reconcileMileageFromRuns();
    });
    expect(readDoc("users/u1/shoes/a")).toMatchObject({
      totalKm: 10,
      alert85Shown: false,
    });
    expect(summary).toEqual({ totalRuns: 5, counted: 3, olderWithoutShoe: 2 });
  });

  it("excludes invalid and saved-anyway runs from the rebuild", async () => {
    // The bug this gate exists for: a fat-fingered 20km/0:08 save inflating
    // a shoe past its replacement threshold.
    seedFirestore({
      "users/u1/shoes/a": shoe("A", { isDefault: true }),
      "users/u1/runs/good": savedRunDoc(DAY, {
        distance: 5000,
        duration: 1500,
        shoeId: "a",
      }),
      "users/u1/runs/bogus": savedRunDoc(DAY, {
        distance: 20000,
        duration: 8,
        shoeId: "a",
        isInvalid: true,
        savedAnyway: true,
      }),
    });
    const result = await mounted();

    await act(async () => {
      await result.current.reconcileMileageFromRuns();
    });

    expect(readDoc("users/u1/shoes/a")).toMatchObject({
      totalKm: 5,
      alert85Shown: false,
      alert100Shown: false,
    });
  });

  it("resets alert flags to match the rebuilt total", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("A", {
        isDefault: true,
        maxKm: 100,
        alert85Shown: true,
        alert100Shown: true,
      }),
      "users/u1/runs/r1": savedRunDoc(DAY, {
        distance: 20000,
        duration: 6000,
        shoeId: "a",
      }),
    });
    const result = await mounted();

    await act(async () => {
      await result.current.reconcileMileageFromRuns();
    });

    // 20km of a 100km shoe — both alerts must clear, or the replacement
    // toast can never fire again after a correction.
    expect(readDoc("users/u1/shoes/a")).toMatchObject({
      totalKm: 20,
      alert85Shown: false,
      alert100Shown: false,
    });
  });

  it("leaves retired shoes untouched — history is preserved", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("A", { isDefault: true }),
      "users/u1/shoes/old": shoe("Old", { retired: true, totalKm: 742.5 }),
      "users/u1/runs/r1": savedRunDoc(DAY, {
        distance: 5000,
        duration: 1500,
        shoeId: "old",
      }),
    });
    const result = await mounted();

    await act(async () => {
      await result.current.reconcileMileageFromRuns();
    });

    expect(readDoc("users/u1/shoes/old")).toMatchObject({ totalKm: 742.5 });
  });
});

describe("account ownership", () => {
  it("never exposes the previous rack while the next account loads or fails", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("Private shoe", { isDefault: true }),
    });
    const observations: { ids: string[]; loading: boolean }[] = [];
    const { result, rerender } = renderHook(() => {
      const value = useShoes();
      observations.push({
        ids: value.shoes.map((s) => s.id),
        loading: value.loading,
      });
      return value;
    });
    await waitFor(() => expect(result.current.defaultShoe?.id).toBe("a"));
    observations.length = 0;
    failNextFirestore("onSnapshot", { code: "unavailable" });
    mockUid = "u2";
    rerender();
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(observations.every((value) => value.ids.length === 0)).toBe(true);
    expect(observations[0].loading).toBe(true);
    expect(result.current.defaultShoe).toBeNull();
    expect(result.current.activeShoes).toEqual([]);
  });

  it("clears the old account's error immediately on sign-out", async () => {
    failNextFirestore("onSnapshot", { code: "unavailable" });
    const { result, rerender } = renderHook(() => useShoes());
    await waitFor(() => expect(result.current.error).not.toBeNull());
    mockUid = null;
    rerender();
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("does not write a mileage rebuild when its history read outlives the account", async () => {
    seedFirestore({
      "users/u1/shoes/a": shoe("A", { isDefault: true, totalKm: 123 }),
      "users/u1/runs/r1": savedRunDoc(DAY, {
        distance: 5000,
        duration: 1500,
        shoeId: "a",
      }),
    });
    const { result, rerender } = renderHook(() => useShoes());
    await waitFor(() => expect(result.current.defaultShoe?.id).toBe("a"));
    deferReads();
    const rebuilding = result.current.reconcileMileageFromRuns();
    await waitFor(() => expect(pendingReads()).toHaveLength(1));
    mockUid = "u2";
    rerender();
    await act(async () => {
      expect(releaseRead()).toBe(true);
      await rebuilding;
    });
    expect(batchLog()).toEqual([]);
    expect(writeLog()).toEqual([]);
    expect(readDoc("users/u1/shoes/a")).toMatchObject({ totalKm: 123 });
  });

  it("ignores mutation callbacks retained from a previous account", async () => {
    seedFirestore({ "users/u1/shoes/a": shoe("A", { isDefault: true }) });
    const { result, rerender } = renderHook(() => useShoes());
    await waitFor(() => expect(result.current.defaultShoe?.id).toBe("a"));
    const previous = result.current;
    mockUid = "u2";
    rerender();
    await act(async () => {
      await previous.addShoe("Stale addition", "Brand");
      await previous.retireShoe("a");
      await previous.setDefault("a");
      await previous.updateMileage("a", 10);
      await previous.reconcileMileageFromRuns();
    });
    expect(readDoc("users/u1/shoes/a")).toMatchObject({
      retired: false,
      totalKm: 0,
    });
    expect(batchLog()).toEqual([]);
    expect(writeLog()).toEqual([]);
  });
});
