/**
 * A tab coming back opens its listeners again and is told what it already
 * shows. An answer that says the same keeps the object on the screen, so
 * nothing that reads it is drawn again; one that says otherwise replaces it.
 */
import type { ReactNode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { Timestamp } from "firebase/firestore";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  flushSnapshots,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { localDateString } from "@/lib/dateHelpers";
import { DailyLogsProvider, useWeeklyDayMap } from "../DailyLogsProvider";
import { useDailyTargetsInRange } from "../useDailyTargetsInRange";
import { usePerformanceWeeks } from "../usePerformance";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1" } },
}));
vi.mock("@/lib/auth", () => ({ useUid: () => "u1" }));

const today = localDateString();

async function seed(
  what: "logs" | "dailyNutrition" | "performance",
  data: object
) {
  seedFirestore({ [`users/u1/${what}/${today}`]: { ...data } });
  await act(async () => {
    await flushSnapshots();
  });
}

beforeEach(() => resetFirestore());
afterEach(cleanup);

it("the week's day map stays through a save that changed only when it was made", async () => {
  const day = { date: today, workouts: 1, meals: 2, hasPR: false, notes: "" };
  await seed("logs", { ...day, createdAt: Timestamp.fromMillis(1) });
  const { result } = renderHook(() => useWeeklyDayMap(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <DailyLogsProvider>{children}</DailyLogsProvider>
    ),
  });
  await waitFor(() => expect(result.current.get(today)?.meals).toBe(2));
  const shown = result.current;

  await seed("logs", { ...day, createdAt: Timestamp.fromMillis(2) });
  expect(result.current).toBe(shown);
  await seed("logs", { ...day, meals: 3, createdAt: Timestamp.fromMillis(3) });
  await waitFor(() => expect(result.current.get(today)?.meals).toBe(3));
});

it("the days' targets stay until one of them changes", async () => {
  const day = { date: today, targetCalories: 2600, targetProtein: 180 };
  await seed("dailyNutrition", day);
  const { result } = renderHook(() => useDailyTargetsInRange("u1", 7));
  await waitFor(() => expect(result.current.loading).toBe(false));
  const shown = result.current.targets;

  await seed("dailyNutrition", { ...day, targetFat: 71 });
  expect(result.current.targets).toBe(shown);
  await seed("dailyNutrition", { ...day, targetProtein: 181 });
  await waitFor(() =>
    expect(result.current.targets.get(today)?.protein).toBe(181)
  );
});

it("the weekly scores stay until one of them changes", async () => {
  const week = { weekKey: today, performanceIndex: 60, liftLoadScore: 50 };
  await seed("performance", week);
  const { result } = renderHook(() => usePerformanceWeeks(3));
  await waitFor(() => expect(result.current.weeks).toHaveLength(1));
  const shown = result.current.weeks;

  await seed("performance", week);
  expect(result.current.weeks).toBe(shown);
  await seed("performance", { ...week, performanceIndex: 61 });
  await waitFor(() =>
    expect(result.current.currentWeek?.performanceIndex).toBe(61)
  );
});
