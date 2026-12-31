/**
 * useWeekPulse — the mid-week counterpart of the weekly review, shown on
 * the two completion screens.
 *
 * Its contract is unusually specific about what it must NOT say:
 *
 *   - Returning `null` means "the card doesn't render". That is the failure
 *     mode too — a completion screen must never jank, so a read error leaves
 *     the pulse null rather than surfacing anything.
 *   - Planned comparisons appear ONLY when a plan exists. Run9a locked
 *     freeform running to done-only framing, so a freeform user must see
 *     "3 runs", never "3 of 5" against a target they never set.
 *
 * "Shows nothing" and "shows the wrong thing" are both invisible in a stub
 * that hands back a fixed array; both are observable against a seeded store.
 *
 * The clock is fixed because week bounds drive every query.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

let mockProfile: Record<string, unknown> | null = {};
let mockUser: { uid: string } | null = { uid: "u1" };
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: mockUser, profile: mockProfile }),
  useUid: () => ({ user: mockUser, profile: mockProfile }).user?.uid ?? null,
}));

let mockStreak = 0;
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({ currentStreak: mockStreak }),
}));

import { useWeekPulse } from "../useWeekPulse";
import {
  seedFirestore,
  resetFirestore,
  failNextFirestore,
} from "@/test/firestoreHarness";
import { savedRunDoc } from "@/test/sessionFixtures";

/** Wed 15 Jul 2026 → current week is Mon 13th … Sun 19th. */
const NOW = new Date(2026, 6, 15, 9, 0, 0);
const IN_WEEK = "2026-07-14";
const LAST_WEEK = "2026-07-08";

const LIFT_SCHEDULE = [
  { type: "lift" },
  { type: "run" },
  { type: "lift" },
  { type: "rest" },
  { type: "lift" },
  { type: "run" },
  { type: "rest" },
];

beforeEach(() => {
  resetFirestore();
  vi.clearAllMocks();
  // Date only — faking setTimeout would freeze the clock waitFor polls on.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mockUser = { uid: "u1" };
  mockProfile = { weekSchedule: LIFT_SCHEDULE };
  mockStreak = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useWeekPulse", () => {
  it("counts THIS week's sessions and ignores last week's", async () => {
    seedFirestore({
      "users/u1/workouts/in": { date: IN_WEEK, exercises: [] },
      "users/u1/workouts/old": { date: LAST_WEEK, exercises: [] },
      "users/u1/runs/in": savedRunDoc(IN_WEEK, {
        distance: 5000,
        duration: 1500,
      }),
      "users/u1/runs/old": savedRunDoc(LAST_WEEK, {
        distance: 9000,
        duration: 2700,
      }),
    });
    const { result } = renderHook(() => useWeekPulse());
    await waitFor(() => expect(result.current).not.toBeNull());

    expect(result.current?.lifts).toMatchObject({ done: 1, planned: 3 });
    expect(result.current?.runs).toMatchObject({ count: 1, km: 5 });
  });

  it("excludes ineligible runs from the distance", async () => {
    seedFirestore({
      "users/u1/runs/good": savedRunDoc(IN_WEEK, {
        distance: 5000,
        duration: 1500,
      }),
      "users/u1/runs/bogus": savedRunDoc(IN_WEEK, {
        distance: 40000,
        duration: 8,
        isInvalid: true,
      }),
    });
    const { result } = renderHook(() => useWeekPulse());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.runs?.km).toBe(5);
  });

  it("shows NO planned-run target for a freeform runner (Run9a)", async () => {
    // Done-only framing. "3 of 5" against a target the user never set is
    // the thing the lock forbids.
    seedFirestore({
      "users/u1/runs/r1": savedRunDoc(IN_WEEK, {
        distance: 5000,
        duration: 1500,
      }),
    });
    const { result } = renderHook(() => useWeekPulse());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.runs?.planned).toBeNull();
  });

  it("shows a planned-run target once a race plan exists", async () => {
    mockProfile = {
      weekSchedule: LIFT_SCHEDULE,
      runMode: "race_prep",
      raceGoal: { distance: "10k", targetDate: "2026-09-05" },
    };
    seedFirestore({
      "users/u1/runs/r1": savedRunDoc(IN_WEEK, {
        distance: 5000,
        duration: 1500,
      }),
      // The plan's dated run days live at the top of the programme
      // document, where the scheduler writes them.
      "users/u1/programState/current": {
        runPlan: {
          raceGoal: { distance: "10k", targetDate: "2026-09-05" },
        },
        runDays: [
          { id: "a", date: "2026-07-13", templateId: "easy_30" },
          { id: "b", date: "2026-07-15", templateId: "easy_30" },
          { id: "c", date: IN_WEEK, templateId: "easy_30" },
          // outside the week — must not count
          { id: "d", date: LAST_WEEK, templateId: "easy_30" },
        ],
      },
    });
    const { result } = renderHook(() => useWeekPulse());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.runs?.planned).toBe(3);
  });

  it("carries the streak through", async () => {
    mockStreak = 12;
    seedFirestore({
      "users/u1/workouts/w1": { date: IN_WEEK, exercises: [] },
    });
    const { result } = renderHook(() => useWeekPulse());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.streak).toBe(12);
  });

  it("stays NULL when the read fails — the card just doesn't render", async () => {
    // A completion screen must never jank. Failure is silence, not an
    // error state.
    seedFirestore({
      "users/u1/workouts/w1": { date: IN_WEEK, exercises: [] },
    });
    failNextFirestore("getDocs", { path: "users/u1/workouts" });

    const { result } = renderHook(() => useWeekPulse());
    // Give the effect a chance to resolve before asserting absence.
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toBeNull();
  });

  it("stays null when signed out", async () => {
    mockUser = null;
    const { result } = renderHook(() => useWeekPulse());
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toBeNull();
  });
});

describe("useWeekPulse — the run a finish screen is showing", () => {
  it("counts the run before it is saved", async () => {
    mockProfile = { weekSchedule: LIFT_SCHEDULE };
    const run = {
      id: null,
      date: IN_WEEK,
      distance: 4000,
      duration: 1400,
      isInvalid: false,
    };
    const { result } = renderHook(() => useWeekPulse(0, run));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.runs).toMatchObject({ count: 1, km: 4 });
  });

  it("counts it once when the read already holds it", async () => {
    seedFirestore({
      "users/u1/runs/r1": savedRunDoc(IN_WEEK, {
        distance: 4000,
        duration: 1400,
      }),
    });
    const run = {
      id: "r1",
      date: IN_WEEK,
      distance: 4000,
      duration: 1400,
      isInvalid: false,
    };
    const { result } = renderHook(() => useWeekPulse(0, run));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.runs).toMatchObject({ count: 1, km: 4 });
  });
});

describe("useWeekPulse — runs as every screen counts them", () => {
  it("does not count a finished run flagged invalid", async () => {
    const run = {
      id: null,
      date: IN_WEEK,
      distance: 20000,
      duration: 480,
      isInvalid: true,
    };
    seedFirestore({
      "users/u1/runs/r1": savedRunDoc(IN_WEEK, {
        distance: 5000,
        duration: 1500,
      }),
    });
    const { result } = renderHook(() => useWeekPulse(0, run));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.runs).toMatchObject({ count: 1, km: 5 });
  });

  it("counts a planned run marked done by hand", async () => {
    seedFirestore({
      "users/u1/programState/current": {
        runDays: [
          { id: "a", date: "2026-07-13", templateId: "easy_30" },
          { id: "b", date: "2026-07-16", templateId: "easy_30" },
        ],
        manualCompletions: { a: { completedAt: 1 } },
      },
    });
    const { result } = renderHook(() => useWeekPulse());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.runs).toMatchObject({ count: 1, planned: 2 });
  });
});

describe("useWeekPulse — the week the account began", () => {
  it("plans only the lift days from the start day", async () => {
    // Joined Wednesday 15 July: Monday's lift is before it, Wednesday's
    // and Friday's are not.
    mockProfile = {
      weekSchedule: [
        { day: 0, type: "rest" },
        { day: 1, type: "lift" },
        { day: 2, type: "rest" },
        { day: 3, type: "lift" },
        { day: 4, type: "rest" },
        { day: 5, type: "lift" },
        { day: 6, type: "rest" },
      ],
      createdAt: { toMillis: () => NOW.getTime() },
    };
    seedFirestore({ "users/u1/workouts/in": { date: IN_WEEK, exercises: [] } });
    const { result } = renderHook(() => useWeekPulse());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.lifts).toMatchObject({ planned: 2 });
  });
});

describe("useWeekPulse — a first workout on a rest day, in the week they joined", () => {
  it("gives the total Home gives beside the week's days", async () => {
    // Joined Tuesday, a rest day, and lifted: Wednesday and Friday still
    // hold the other two, so the week is three and not the two days left.
    mockProfile = {
      weekSchedule: [
        { day: 0, type: "rest" },
        { day: 1, type: "lift" },
        { day: 2, type: "rest" },
        { day: 3, type: "lift" },
        { day: 4, type: "rest" },
        { day: 5, type: "lift" },
        { day: 6, type: "rest" },
      ],
      createdAt: { toMillis: () => NOW.getTime() - 86_400_000 },
    };
    const lift = (dayName: string, done = false) => ({
      dayName,
      dayType: "full",
      exercises: [],
      completed: done,
      ...(done && { completedWorkoutId: "in" }),
    });
    seedFirestore({
      "users/u1/workouts/in": { date: IN_WEEK, exercises: [] },
      "users/u1/programState/current": {
        liftWeekKey: "2026-07-13",
        workouts: [lift("A", true), lift("B"), lift("C")],
      },
    });
    const { result } = renderHook(() => useWeekPulse());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.lifts).toMatchObject({ done: 1, planned: 3 });
  });
});

describe("useWeekPulse — a session begun on Sunday night, reviewed after midnight", () => {
  /** Mon 20 Jul 2026, 00:30: the week of the 13th has just ended. */
  const MONDAY_NIGHT = new Date(2026, 6, 20, 0, 30, 0);
  const SUNDAY = "2026-07-19";

  it("shows the run with its own week, not the new one", async () => {
    vi.setSystemTime(MONDAY_NIGHT);
    seedFirestore({
      "users/u1/workouts/tue": { date: IN_WEEK, exercises: [] },
    });
    const run = {
      id: null,
      date: SUNDAY,
      distance: 6000,
      duration: 2100,
      isInvalid: false,
    };
    const { result } = renderHook(() => useWeekPulse(0, run));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.runs).toMatchObject({ count: 1, km: 6 });
    expect(result.current?.lifts).toMatchObject({ done: 1 });
  });

  it("shows a lift with the week of its start day", async () => {
    vi.setSystemTime(MONDAY_NIGHT);
    seedFirestore({
      "users/u1/workouts/sun": { date: SUNDAY, exercises: [] },
    });
    const { result } = renderHook(() => useWeekPulse(0, null, SUNDAY));
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.lifts).toMatchObject({ done: 1 });
  });
});

describe("useWeekPulse: a screen left open into a new week", () => {
  const SUNDAY = "2026-07-19";
  const MONDAY = "2026-07-20";
  const open = () =>
    renderHook(({ day }) => useWeekPulse(0, null, day), {
      initialProps: { day: SUNDAY },
    });

  it("reads the new week, and never shows the old one for it", async () => {
    seedFirestore({
      "users/u1/workouts/in": { date: IN_WEEK, exercises: [] },
    });
    const { result, rerender } = open();
    await waitFor(() => expect(result.current?.lifts?.done).toBe(1));

    vi.setSystemTime(new Date(2026, 6, 20, 9, 0, 0));
    rerender({ day: MONDAY });
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current?.lifts?.done).toBe(0));
  });

  it("shows nothing when the new week could not be read", async () => {
    seedFirestore({
      "users/u1/workouts/in": { date: IN_WEEK, exercises: [] },
    });
    const { result, rerender } = open();
    await waitFor(() => expect(result.current?.lifts?.done).toBe(1));

    failNextFirestore("getDocs", { path: "users/u1/workouts" });
    rerender({ day: MONDAY });
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toBeNull();
  });
});
