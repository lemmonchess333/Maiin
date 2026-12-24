// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  flushSnapshots,
  readLog,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { savedWorkoutDoc } from "@/test/sessionFixtures";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
let uid = "u1";
vi.mock("@/lib/auth", () => ({ useUid: () => uid, useAuth: vi.fn() }));

import { localDateString } from "../dateHelpers";
import { SAVED_WORKOUTS, RECENT_WORKOUTS } from "../savedWorkouts";
import { subscribeProgramState } from "../programStateStore";
import { recentMealsWindow } from "../recentMealsWindow";
import { dropLingeringStreams } from "../sharedStreamRegistry";
import { warmHomeData } from "../warmHomeData";
import { activeSharedMealsStreamCount, useMeals } from "@/hooks/useMeals";
import { activeSharedWaterStreamCount } from "@/hooks/useWaterLog";
import {
  activeSharedSessionStreamCount,
  useSavedSessions,
} from "@/hooks/useSavedSessions";
import { useTrainingFuelData } from "@/hooks/useTrainingFuelData";

const TODAY = localDateString();
const listens = () =>
  readLog()
    .filter((read) => read.op === "onSnapshot")
    .map((read) => read.path);

beforeEach(() => {
  resetFirestore();
  uid = "u1";
  seedFirestore({
    "users/u1/workouts/lift": savedWorkoutDoc(TODAY),
    "users/u1/meals/lunch": { date: TODAY, totalCalories: 500 },
    "users/u1/programState/current": { weekNumber: 2 },
  });
});

it("answers Home's first draw from what was read before it, once each", async () => {
  warmHomeData("u1");
  await flushSnapshots();
  const opened = listens();
  // The plan and the food first: Home shows its content on those two.
  expect(opened.slice(0, 3)).toEqual([
    "users/u1/programState/current",
    "users/u1/settings/incompleteFoodDays",
    "users/u1/meals",
  ]);

  const { result } = renderHook(() => ({
    meals: useMeals(recentMealsWindow(TODAY)),
    lifts: useSavedSessions(SAVED_WORKOUTS, "u1", RECENT_WORKOUTS),
    fuel: useTrainingFuelData("u1", TODAY),
  }));
  expect(result.current.meals.loading).toBe(false);
  expect(result.current.meals.meals.map((m) => m.id)).toEqual(["lunch"]);
  expect(result.current.lifts.items.map((w) => w.id)).toEqual(["lift"]);
  expect(result.current.fuel.program?.weekNumber).toBe(2);
  expect(listens()).toEqual(opened);
});

it("closes for another account, which sees none of it", async () => {
  warmHomeData("u1");
  await flushSnapshots();
  // The streak's half-year, borrowing the newest workouts, as a screen of
  // the account being left does.
  const streak = renderHook(() =>
    useSavedSessions(SAVED_WORKOUTS, "u1", { since: "2020-01-01", cap: 400 })
  );
  const left = listens().length;
  act(() => dropLingeringStreams("u2"));
  streak.unmount();
  // Nothing of the first account's is left open, or opened by its closing.
  expect(activeSharedSessionStreamCount()).toBe(0);
  expect(activeSharedMealsStreamCount()).toBe(0);
  expect(activeSharedWaterStreamCount()).toBe(0);
  expect(listens()).toHaveLength(left);
  const before = listens().length;
  uid = "u2";
  const seen: unknown[] = [];
  const stop = subscribeProgramState("u2", (snap) => seen.push(snap.data));
  const { result } = renderHook(() => useMeals(recentMealsWindow(TODAY)));
  expect(result.current.loading || result.current.meals.length === 0).toBe(
    true
  );
  await flushSnapshots();
  expect(result.current.meals).toEqual([]);
  expect(seen).toEqual([null]);
  expect(listens().slice(before)).toEqual([
    "users/u2/programState/current",
    "users/u2/meals",
  ]);

  // And the first account's are read afresh, not remembered.
  const again = vi.fn();
  subscribeProgramState("u1", again)();
  expect(listens().at(-1)).toBe("users/u1/programState/current");
  stop();
});
