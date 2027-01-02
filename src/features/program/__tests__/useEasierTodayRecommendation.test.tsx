// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp, deleteDoc, doc, updateDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  flushSnapshots,
  resetFirestore,
  seedFirestore,
} from "@/test/firestoreHarness";
import { queueDurableWrite, flushQueue } from "@/lib/offlineQueue";
import { writeFeel } from "@/lib/readinessFeel";
import { useEasierTodayRecommendation } from "../useEasierTodayRecommendation";
import type { ScheduledRunDay, WorkoutDay } from "../programTypes";

vi.mock("firebase/firestore");
const owner = vi.hoisted(() => ({ currentUser: { uid: "runner" } }));
vi.mock("@/lib/firebase", () => ({ db: {}, auth: owner }));
vi.mock("@/lib/auth", () => ({ useUid: () => owner.currentUser.uid }));

const lower = {
  dayName: "Lower",
  dayType: "lower",
  completed: false,
  exercises: [{ exerciseId: "squat", movementCategory: "knee_dominant" }],
} as WorkoutDay;
const upper = {
  ...lower,
  dayName: "Upper",
  exercises: [
    { exerciseId: "bench-press", movementCategory: "horizontal_push" },
  ],
} as WorkoutDay;
const path = "users/runner/runs/a";
function run(overrides: Record<string, unknown> = {}) {
  return {
    date: "2026-09-12",
    completedAt: Timestamp.fromDate(new Date(2026, 8, 12, 12)),
    distance: 5000,
    duration: 1800,
    activityType: "tempo",
    ...overrides,
  };
}
beforeEach(() => {
  localStorage.clear();
  resetFirestore();
  owner.currentUser = { uid: "runner" };
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 8, 13, 12));
});
afterEach(() => vi.useRealTimers());

describe("the next lifting session uses performed run evidence", () => {
  it("uses the saved start day when a demanding run finishes after midnight", async () => {
    seedFirestore({
      [path]: run({
        completedAt: Timestamp.fromDate(new Date(2026, 8, 13, 0, 10)),
      }),
    });
    const { result } = renderHook(() => useEasierTodayRecommendation(lower));
    await flushSnapshots();
    expect(result.current?.reason).toContain("hard run yesterday");
  });
  it.each([
    ["taper", false],
    ["race", false],
    ["after", false],
    ["build", true],
    ["back", true],
    [undefined, true],
  ] as const)(
    "after a hard run, in a %s week, recommends an easier session: %s",
    async (raceWeek, recommended) => {
      seedFirestore({ [path]: run() });
      const { result } = renderHook(() =>
        useEasierTodayRecommendation(lower, raceWeek)
      );
      await flushSnapshots();
      expect(result.current?.recommended).toBe(recommended);
    }
  );
  it("does not relabel a two-day-old run as yesterday after a late finish", async () => {
    seedFirestore({ [path]: run({ date: "2026-09-11" }) });
    const { result } = renderHook(() => useEasierTodayRecommendation(lower));
    await flushSnapshots();
    expect(result.current?.recommended).toBe(false);
  });
  it("falls back to the completion day for legacy runs and respects the actual lift day", async () => {
    const legacy: Record<string, unknown> = run();
    delete legacy.date;
    seedFirestore({ [path]: legacy });
    const { result, rerender } = renderHook(
      ({ day }) => useEasierTodayRecommendation(day),
      { initialProps: { day: lower } }
    );
    await waitFor(() => expect(result.current?.recommended).toBe(true));
    rerender({ day: upper });
    expect(result.current?.recommended).toBe(false);
  });
  it.each([
    { distance: 0 },
    { duration: 0 },
    { isInvalid: true },
    { savedAnyway: true },
  ])(
    "does not infer a demanding run from ineligible work %j",
    async (overrides) => {
      seedFirestore({ [path]: run(overrides) });
      const { result } = renderHook(() => useEasierTodayRecommendation(lower));
      await flushSnapshots();
      expect(result.current?.recommended).toBe(false);
    }
  );
  it("withdraws advice during pending corrections and re-evaluates after sync and deletion", async () => {
    seedFirestore({ [path]: run() });
    const { result } = renderHook(() => useEasierTodayRecommendation(lower));
    await waitFor(() => expect(result.current?.recommended).toBe(true));
    act(() =>
      queueDurableWrite(
        "runner",
        "users/runner/runs",
        "a",
        { duration: 1700 },
        true
      )
    );
    const whilePending = result.current?.recommended;
    await act(async () => {
      await flushQueue(db, "runner");
    });
    expect(whilePending).toBe(false);
    await waitFor(() => expect(result.current?.recommended).toBe(true));
    await act(async () => {
      await updateDoc(doc(db, path), { activityType: "easy" });
    });
    expect(result.current?.recommended).toBe(false);
    await act(async () => {
      await updateDoc(doc(db, path), { activityType: "tempo" });
    });
    expect(result.current?.recommended).toBe(true);
    await act(async () => {
      await deleteDoc(doc(db, path));
    });
    expect(result.current?.recommended).toBe(false);
  });
  it("expires yesterday's advice on app resume and clears it on account changes", async () => {
    seedFirestore({ [path]: run() });
    const { result, rerender } = renderHook(() =>
      useEasierTodayRecommendation(lower)
    );
    await waitFor(() => expect(result.current?.recommended).toBe(true));
    act(() => {
      vi.setSystemTime(new Date(2026, 8, 14, 12));
      window.dispatchEvent(new Event("focus"));
    });
    await flushSnapshots();
    expect(result.current?.recommended).toBe(false);
    act(() => {
      vi.setSystemTime(new Date(2026, 8, 13, 12));
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(result.current?.recommended).toBe(true));
    owner.currentUser = { uid: "other" };
    rerender();
    expect(result.current?.recommended).toBe(false);
  });

  it("reflects today's tired or rough morning readiness feel on Train", async () => {
    const { result } = renderHook(() => useEasierTodayRecommendation(upper));
    await flushSnapshots();
    expect(result.current?.recommended).toBe(false);

    act(() => writeFeel("runner", "2026-09-13", "tired"));
    expect(result.current).toEqual({
      recommended: true,
      reason: "you said you’re tired today",
    });

    act(() => writeFeel("runner", "2026-09-13", "rough"));
    expect(result.current).toEqual({
      recommended: true,
      reason: "you said you feel rough today",
    });

    act(() => writeFeel("runner", "2026-09-13", "good"));
    expect(result.current?.recommended).toBe(false);
  });

  it("recommends easing a lower-body lift after a hard run completed earlier today", async () => {
    seedFirestore({
      [path]: run({
        date: "2026-09-13",
        completedAt: Timestamp.fromDate(new Date(2026, 8, 13, 7, 30)),
      }),
    });
    const { result } = renderHook(() => useEasierTodayRecommendation(lower));
    await flushSnapshots();
    expect(result.current).toEqual({
      recommended: true,
      reason: "you ran hard earlier today",
    });
  });
});

describe("optional lighter lifting around planned hard runs", () => {
  const tomorrow: ScheduledRunDay = {
    date: "2026-09-14",
    id: "hard",
    dayIndex: 1,
    status: "planned",
    type: "intervals",
    templateId: "fartlek_30",
  };
  const today: ScheduledRunDay = {
    date: "2026-09-13",
    id: "long",
    dayIndex: 0,
    status: "planned",
    type: "long",
    templateId: "long_10k",
  };

  it("suggests going lighter for legs before a fast run, prioritising today", async () => {
    const { result, rerender } = renderHook(
      ({ day, runDays }) =>
        useEasierTodayRecommendation(day, undefined, runDays, new Map()),
      { initialProps: { day: lower, runDays: [tomorrow] } }
    );
    await flushSnapshots();
    expect(result.current?.reason).toBe("you have a hard run planned tomorrow");
    rerender({ day: lower, runDays: [tomorrow, today] });
    expect(result.current?.reason).toBe("you have a long run planned today");
    rerender({ day: upper, runDays: [tomorrow, today] });
    expect(result.current?.recommended).toBe(false);
  });

  it("asks nothing for a run's sake where the leg lifts are light for one already, and still hears the person", async () => {
    seedFirestore({ [path]: run() });
    const { result } = renderHook(() =>
      useEasierTodayRecommendation(
        lower,
        undefined,
        [tomorrow, today],
        new Map(),
        true
      )
    );
    await flushSnapshots();
    expect(result.current?.recommended).toBe(false);
    act(() => writeFeel("runner", "2026-09-13", "tired"));
    expect(result.current?.reason).toBe("you said you’re tired today");
  });

  it("ignores completed, skipped, swapped, unverified or distant sessions and protects the taper", async () => {
    const ineligible: ScheduledRunDay[] = [
      { ...today, status: "skipped", skipReason: "crowded" },
      { ...today, status: "completed_exact" },
      { ...tomorrow, userOverride: "easy_30" },
      { ...tomorrow, date: "2026-09-16" },
      tomorrow,
    ];
    const claims = new Map([
      ["hard", { manualCompleted: true, legacyCompleted: false }],
    ]);
    const { result } = renderHook(() => [
      useEasierTodayRecommendation(lower, undefined, ineligible, claims),
      useEasierTodayRecommendation(lower, "taper", [today], new Map()),
      useEasierTodayRecommendation(lower, undefined, [today]),
    ]);
    await flushSnapshots();
    expect(result.current.map((r) => r?.recommended)).toEqual([
      false,
      false,
      false,
    ]);
  });
});
