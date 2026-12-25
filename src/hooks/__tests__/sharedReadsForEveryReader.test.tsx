/**
 * One listener answers several screens, and some of its readers (the launch's
 * warm reads, the daily snapshot) stay on it all session. Two things must
 * hold for the rest: a refresh one reader asks for takes nothing from the
 * others, and a read that failed is asked again when a screen joins or comes
 * back, whoever has been on it since.
 */
import { createElement, type ReactNode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  delayListeners,
  failNextFirestore,
  flushSnapshots,
  resetFirestore,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { savedRunDoc, savedWorkoutDoc } from "@/test/sessionFixtures";
import { localDateString } from "@/lib/dateHelpers";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
const user = { uid: "u1" };
vi.mock("@/lib/auth", () => ({
  useUid: () => "u1",
  useAuth: () => ({ user, profile: null }),
}));
vi.mock("@/hooks/useNutritionBadgeData", () => ({
  useNutritionBadgeData: () => ({
    macroTargetsByDay: new Map(),
    waterByDay: new Map(),
    loaded: true,
  }),
}));

import { StreaksProvider, useStreaks } from "@/features/streaks/useStreaks";
import { recentMealsWindow } from "@/lib/recentMealsWindow";
import { RECENT_WORKOUTS, SAVED_WORKOUTS } from "@/lib/savedWorkouts";
import { warmHomeData } from "@/lib/warmHomeData";
import { useAdaptiveEvidence } from "../useAdaptiveEvidence";
import { useMeals } from "../useMeals";
import { useMealsInRange } from "../useMealsInRange";
import { useSavedSessions } from "../useSavedSessions";
import { useTrainingFuelData } from "../useTrainingFuelData";
import { useWaterLog } from "../useWaterLog";

const TODAY = localDateString();
const WORKOUTS = "users/u1/workouts";
const lift = (id: string) =>
  seedFirestore({ [`${WORKOUTS}/${id}`]: savedWorkoutDoc(TODAY) });
const useNewest = () => useSavedSessions(SAVED_WORKOUTS, "u1", RECENT_WORKOUTS);

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a refresh", () => {
  it("keeps the streak on screen while Home reads the workouts again", async () => {
    lift("a");
    const seen: { streak: number; loading: boolean }[] = [];
    const { result } = renderHook(
      () => {
        const home = useNewest();
        const { currentStreak, loading } = useStreaks();
        seen.push({ streak: currentStreak, loading });
        return { home, currentStreak, loading };
      },
      {
        wrapper: ({ children }: { children: ReactNode }) =>
          createElement(StreaksProvider, null, children),
      }
    );
    await waitFor(() => expect(result.current.currentStreak).toBe(1));
    seen.length = 0;
    delayListeners();
    act(() => result.current.home.refresh());
    expect(result.current.home.answered).toBe(false);
    expect(result.current.home.items).toHaveLength(1);
    await waitFor(() => expect(result.current.home.answered).toBe(true));
    expect(seen.length).toBeGreaterThan(0);
    for (const drawn of seen)
      expect(drawn).toEqual({ streak: 1, loading: false });
  });

  it("of the meals is loading for the screen that asked, and no other", async () => {
    seedFirestore({ "users/u1/meals/a": { date: TODAY, totalCalories: 500 } });
    const window = recentMealsWindow(TODAY);
    const food = renderHook(() => useMeals(window));
    await waitFor(() => expect(food.result.current.loading).toBe(false));
    // Inside Food's days, so it is on Food's listener.
    const home = renderHook(() => useMeals({ from: TODAY, to: TODAY }));
    delayListeners();
    let done: Promise<void> | undefined;
    act(() => {
      done = food.result.current.refresh();
    });
    expect(food.result.current.loading).toBe(true);
    expect(home.result.current.loading).toBe(false);
    expect(home.result.current.meals).toHaveLength(1);
    await act(() => done!);
    expect(food.result.current.loading).toBe(false);
  });

  it("that fails leaves the others with what they had", async () => {
    lift("a");
    const { result } = renderHook(() => ({
      newest: useNewest(),
      month: useSavedSessions(SAVED_WORKOUTS, "u1", { since: TODAY, cap: 60 }),
    }));
    await waitFor(() => expect(result.current.month.answered).toBe(true));
    failNextFirestore("onSnapshot", { path: WORKOUTS });
    act(() => result.current.newest.refresh());
    expect(unfiredFailures()).toEqual([]);
    expect(result.current.newest.readFailed).toBe(true);
    expect(result.current.month.answered).toBe(true);
    expect(result.current.month.readFailed).toBe(false);
    expect(result.current.month.items).toHaveLength(1);
  });
});

/** A read that failed once, with a reader that never leaves. */
const READS: [string, string, () => void, () => unknown, unknown][] = [
  [
    "the newest workouts",
    WORKOUTS,
    () => lift("a"),
    () => useNewest().items.length,
    1,
  ],
  [
    "the month's workouts",
    WORKOUTS,
    () => lift("a"),
    () => useTrainingFuelData("u1", TODAY).workouts.length,
    1,
  ],
  [
    "the month's runs",
    "users/u1/runs",
    () =>
      seedFirestore({
        "users/u1/runs/a": savedRunDoc(TODAY, { distance: 5000 }),
      }),
    () => useTrainingFuelData("u1", TODAY).runs.length,
    1,
  ],
  [
    "the plan",
    "users/u1/programState/current",
    () => seedFirestore({ "users/u1/programState/current": { weekNumber: 2 } }),
    () => useTrainingFuelData("u1", TODAY).program?.weekNumber,
    2,
  ],
  [
    "the weigh-ins the target learns from",
    "users/u1/bodyweightLogs",
    () =>
      seedFirestore({
        "users/u1/bodyweightLogs/a": { date: TODAY, weight: 80 },
      }),
    () => {
      const { weighIns, failed } = useAdaptiveEvidence("u1", TODAY);
      return failed ? "failed" : weighIns.length;
    },
    1,
  ],
  [
    "the meals",
    "users/u1/meals",
    () =>
      seedFirestore({
        "users/u1/meals/a": { date: TODAY, totalCalories: 500 },
      }),
    () => useMeals(recentMealsWindow(TODAY)).meals.length,
    1,
  ],
  [
    "the days Progress averages",
    "users/u1/meals",
    () =>
      seedFirestore({
        "users/u1/meals/a": { date: TODAY, totalCalories: 500 },
      }),
    () => useMealsInRange("u1", 30).meals.length,
    1,
  ],
  [
    "the water",
    `users/u1/waterLog/${TODAY}`,
    () => seedFirestore({ [`users/u1/waterLog/${TODAY}`]: { glasses: 2 } }),
    () => useWaterLog().ml > 0,
    true,
  ],
];

describe("a read that failed once", () => {
  it.each(READS)(
    "asks for %s again when a screen comes back",
    async (_name, path, seed, read, expected) => {
      seed();
      failNextFirestore("onSnapshot", { path });
      // One reader that stays, as the launch's and the daily snapshot do.
      const stays = renderHook(read);
      act(() => warmHomeData("u1"));
      await act(() => flushSnapshots());
      expect(unfiredFailures()).toEqual([]);
      const screen = renderHook(read);
      await waitFor(() => expect(screen.result.current).toEqual(expected));
      await waitFor(() => expect(stays.result.current).toEqual(expected));
    }
  );

  it.each([
    [
      "Food's diary",
      "users/u1/meals",
      () => {
        const { loading, error } = useMeals(recentMealsWindow(TODAY));
        return { loading, failed: error !== null };
      },
    ],
    [
      "the newest workouts",
      WORKOUTS,
      () => {
        const { loading, readFailed } = useNewest();
        return { loading, failed: readFailed };
      },
    ],
    [
      "Progress's days",
      "users/u1/meals",
      () => {
        const { loading, failed } = useMealsInRange("u1", 30);
        return { loading, failed };
      },
    ],
    [
      "the water",
      `users/u1/waterLog/${TODAY}`,
      () => {
        const { loading, syncStatus } = useWaterLog();
        return { loading, failed: syncStatus !== "" };
      },
    ],
  ])(
    "is loading, never failed, for a screen that opens on %s",
    async (_name, path, read) => {
      failNextFirestore("onSnapshot", { path });
      const stays = renderHook(read);
      await waitFor(() => expect(stays.result.current.failed).toBe(true));
      delayListeners();
      const drawn: unknown[] = [];
      const screen = renderHook(() => {
        const now = read();
        drawn.push(now);
        return now;
      });
      expect(screen.result.current).toEqual({ loading: true, failed: false });
      await waitFor(() => expect(screen.result.current.loading).toBe(false));
      expect(drawn).not.toContainEqual(
        expect.objectContaining({ failed: true })
      );
    }
  );

  it("is loading for a screen that turns from another day to it", async () => {
    failNextFirestore("onSnapshot", { path: `users/u1/waterLog/${TODAY}` });
    const stays = renderHook(() => useWaterLog(TODAY));
    await waitFor(() => expect(stays.result.current.syncStatus).not.toBe(""));
    const drawn: string[] = [];
    const food = renderHook(
      ({ day }) => {
        const water = useWaterLog(day);
        drawn.push(water.syncStatus);
        return water;
      },
      { initialProps: { day: "2026-01-02" } }
    );
    await waitFor(() => expect(food.result.current.loading).toBe(false));
    delayListeners();
    food.rerender({ day: TODAY });
    await waitFor(() => expect(food.result.current.loading).toBe(false));
    expect(new Set(drawn)).toEqual(new Set([""]));
  });

  it("is loading for a screen that opens while another's retry is on its way", async () => {
    lift("a");
    failNextFirestore("onSnapshot", { path: WORKOUTS });
    const stays = renderHook(useNewest);
    await waitFor(() => expect(stays.result.current.readFailed).toBe(true));
    delayListeners();
    act(() => stays.result.current.refresh());
    const drawn: boolean[] = [];
    const screen = renderHook(() => {
      const read = useNewest();
      drawn.push(read.readFailed);
      return read;
    });
    expect(screen.result.current.loading).toBe(true);
    await waitFor(() => expect(screen.result.current.items).toHaveLength(1));
    expect(drawn).not.toContain(true);
  });

  it("on a refresh does not leave the old rows for good", async () => {
    lift("a");
    renderHook(() => useTrainingFuelData("u1", TODAY));
    const train = renderHook(useNewest);
    await waitFor(() => expect(train.result.current.items).toHaveLength(1));
    failNextFirestore("onSnapshot", { path: WORKOUTS });
    act(() => train.result.current.refresh());
    expect(train.result.current.readFailed).toBe(true);
    train.unmount();
    lift("b");
    await act(() => flushSnapshots());
    const back = renderHook(useNewest);
    await waitFor(() => expect(back.result.current.items).toHaveLength(2));
    expect(back.result.current.readFailed).toBe(false);
  });
});
