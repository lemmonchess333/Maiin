/**
 * A chosen period fetches the meals that period needs.
 *
 * Analytics sliced `useMeals`, which subscribes to the newest 400 meal docs
 * by `createdAt`. For anyone logging four to six meals a day that is two to
 * three months, so 3M / 6M / 1Y were averaged over whatever part of the
 * period happened to fit — and an average over 70 days of a 365-day period
 * looks exactly like an average over 365, which is why it went unnoticed.
 *
 * The window here is the WHOLE span the caller needs, comparison period
 * included: Analytics passes `rangeDays * 2`.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
import { useMealsInRange } from "../useMealsInRange";
import {
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
} from "@/test/firestoreHarness";
import { CACHED_ANSWER_WAIT_MS } from "@/lib/sharedStreamRegistry";
import { restoreRealTimers } from "@/test/fakeTimers";
import { localDateString } from "@/lib/dateHelpers";

const DAY = 24 * 60 * 60 * 1000;
/** Local date key N days back — the same form meal docs store. */
const dayKey = (back: number) =>
  localDateString(new Date(Date.now() - back * DAY));

function meal(dateKey: string, over: Record<string, unknown> = {}) {
  return {
    date: dateKey,
    foodName: `Meal ${dateKey}`,
    items: [],
    totalCalories: 500,
    totalProtein: 30,
    totalCarbs: 50,
    totalFat: 20,
    ...over,
  };
}

beforeEach(() => resetFirestore());
afterEach(() => vi.clearAllMocks());

describe("useMealsInRange", () => {
  it("reaches back further than the newest-400 window ever could", async () => {
    /* 500 meals inside the span, so a hook still capped at 400 would come
       back short. The count is the assertion — this is the truncation the
       old path could not avoid. */
    const seed: Record<string, Record<string, unknown>> = {};
    for (let i = 0; i < 500; i += 1) {
      seed[`users/u1/meals/m${i}`] = meal(dayKey(i % 300));
    }
    seedFirestore(seed);
    const { result } = renderHook(() => useMealsInRange("u1", 730));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.meals).toHaveLength(500);
  });

  it("includes a meal from the far end of a 1Y comparison span", async () => {
    // 1Y compares against the preceding year, so the fetch spans 730 days.
    seedFirestore({
      "users/u1/meals/ancient": meal(dayKey(700), {
        foodName: "Two winters ago",
      }),
      "users/u1/meals/recent": meal(dayKey(2), { foodName: "This week" }),
    });
    const { result } = renderHook(() => useMealsInRange("u1", 730));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.meals.map((m) => m.foodName).sort()).toEqual([
      "This week",
      "Two winters ago",
    ]);
  });

  it("excludes meals older than the requested span — the counterweight", async () => {
    // Without this, the tests above are satisfied by a hook that fetches
    // the entire collection regardless of what was asked for.
    seedFirestore({
      "users/u1/meals/inside": meal(dayKey(10), { foodName: "Inside" }),
      "users/u1/meals/outside": meal(dayKey(90), { foodName: "Outside" }),
    });
    const { result } = renderHook(() => useMealsInRange("u1", 60));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.meals.map((m) => m.foodName)).toEqual(["Inside"]);
  });

  it("excludes soft-deleted meals — they are not what you ate", async () => {
    seedFirestore({
      "users/u1/meals/kept": meal(dayKey(3), { foodName: "Eaten" }),
      "users/u1/meals/binned": meal(dayKey(3), {
        foodName: "Mis-scanned",
        deletedAt: { toDate: () => new Date() },
      }),
    });
    const { result } = renderHook(() => useMealsInRange("u1", 60));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.meals.map((m) => m.foodName)).toEqual(["Eaten"]);
  });

  /* NOT TESTED HERE, deliberately: that a range switch reports `loading`
     until the NEW range's data lands, rather than answering with the old
     window's meals. The hook keys its result to the boundary it was
     fetched for, so in production — where a new `onSnapshot` query costs a
     round trip — the stale frame cannot be drawn. The fake resolves a new
     subscription synchronously inside `rerender`, so the window does not
     exist there, and `deferReads()` cannot hold it: the gate covers
     `getDoc`/`getDocs` via `maybeDefer`, not `onSnapshot`.

     A test written against the fake anyway would pass without the guard
     and read as though it had proved something. Teaching the fake to defer
     a listener's first emission would close this, and is a change to
     shared test infrastructure rather than part of this one. */

  it("is empty and settled with no signed-in user", async () => {
    const { result } = renderHook(() => useMealsInRange(null, 60));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.meals).toEqual([]);
    expect(result.current.failed).toBe(false);
  });

  it("reports failed on subscription error and recovers via retry()", async () => {
    const { failNextFirestore } = await import("@/test/firestoreHarness");
    seedFirestore({
      "users/u1/meals/m1": meal(dayKey(1), { foodName: "Porridge" }),
    });
    failNextFirestore("onSnapshot", { code: "unavailable" });
    const { result } = renderHook(() => useMealsInRange("u1", 30));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.failed).toBe(true);
    expect(result.current.meals).toEqual([]);

    const { act } = await import("@testing-library/react");
    act(() => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.failed).toBe(false));
    expect(result.current.meals.map((m) => m.foodName)).toEqual(["Porridge"]);
  });
});

describe("useMealsInRange account ownership", () => {
  it.each([false, true])(
    "hides prior meals on account switch (signed out first: %s)",
    async (signedOutFirst) => {
      seedFirestore({
        "users/u1/meals/private": meal(dayKey(1), { foodName: "Private meal" }),
        "users/u2/meals/own": meal(dayKey(1), { foodName: "Own meal" }),
      });
      const renders: { ids: string[]; loading: boolean }[] = [];
      const { result, rerender } = renderHook(
        ({ uid }: { uid: string | null }) => {
          const value = useMealsInRange(uid, 60);
          renders.push({
            ids: value.meals.map((item) => item.id),
            loading: value.loading,
          });
          return value;
        },
        { initialProps: { uid: "u1" as string | null } }
      );
      await waitFor(() =>
        expect(result.current.meals.map((item) => item.id)).toEqual(["private"])
      );
      if (signedOutFirst) {
        rerender({ uid: null });
        expect(result.current.meals).toEqual([]);
        expect(result.current.loading).toBe(false);
      }
      renders.length = 0;
      rerender({ uid: "u2" });
      await waitFor(() =>
        expect(result.current.meals.map((item) => item.id)).toEqual(["own"])
      );
      expect(renders[0]).toEqual({ ids: [], loading: true });
      expect(renders.every((value) => !value.ids.includes("private"))).toBe(
        true
      );
    }
  );
});

/* A phone new to the account has some of its meals cached, and the first
   answer is the cache's: Food said "19 of 30 days logged", then 20, then 26. */
describe("useMealsInRange, with only part of the meals on this phone", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    seedFirestore({ "users/u1/meals/a": meal(dayKey(1)) });
    setSnapshotMetadata("users/u1/meals", { fromCache: true });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await restoreRealTimers();
  });

  it("waits for the server's answer, and draws that", async () => {
    const { result } = renderHook(() => useMealsInRange("u1", 30));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(result.current.loading).toBe(true);

    seedFirestore({
      "users/u1/meals/a": meal(dayKey(1)),
      "users/u1/meals/b": meal(dayKey(2)),
    });
    setSnapshotMetadata("users/u1/meals", { fromCache: false });
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(result.current.loading).toBe(false);
    expect(result.current.meals).toHaveLength(2);
  });

  it("draws the phone's own after four seconds with no server", async () => {
    const { result } = renderHook(() => useMealsInRange("u1", 30));
    await act(() => vi.advanceTimersByTimeAsync(CACHED_ANSWER_WAIT_MS - 100));
    expect(result.current.loading).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(result.current.loading).toBe(false);
    expect(result.current.meals).toHaveLength(1);
  });

  it("draws it at once offline, where no other answer is coming", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    const { result } = renderHook(() => useMealsInRange("u1", 30));
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(result.current.loading).toBe(false);
    expect(result.current.meals).toHaveLength(1);
  });
});
