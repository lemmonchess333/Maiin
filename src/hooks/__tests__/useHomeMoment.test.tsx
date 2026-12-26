/**
 * When Home's week card waits for the row at its head, and when it goes on
 * without. What the row is and says are `homeMoment.test.ts`'s.
 */
import { restoreRealTimers } from "@/test/fakeTimers";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserProfile } from "@/lib/auth";
import type { Workout } from "@/lib/savedWorkouts";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { keepReward } from "@/lib/lastReward";
import { rememberRecapSeen } from "@/lib/recapSeen";

/* A Monday in the middle of a month, when no recap is offered, and the
   first Monday of the next. */
const MONDAY = "2027-01-18";
const FIRST_MONDAY = "2027-02-01";
const day = (key: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(key), days));

const h = vi.hoisted(() => ({
  pickUp: null as { was: number; will: number } | null,
  streakLoading: false,
  eligibility: "eligible",
  weekKey: "",
  viewed: false,
  runs: [] as unknown[],
  answered: true,
  failed: false,
}));
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({
    pickUp: h.pickUp,
    loading: h.streakLoading,
    loadFailed: false,
  }),
}));
vi.mock("@/hooks/useWeeklyReview", () => ({
  reviewViewedKey: (week: string) => `viewed.${week}`,
  useReviewEligibility: () => ({
    eligibility: h.eligibility,
    weekKey: h.weekKey,
  }),
}));
vi.mock("@/hooks/useDismissOnce", () => ({
  useDismissOnce: () => ({ dismissed: h.viewed }),
}));
vi.mock("@/hooks/useSavedRuns", () => ({
  useSavedRuns: () => ({
    runs: h.runs,
    answered: h.answered,
    failed: h.failed,
  }),
}));

import { useHomeMoment } from "../useHomeMoment";
import { keepStreakNote } from "@/features/streaks/streakNote";

const joined = (key: string) =>
  ({
    uid: "u1",
    createdAt: { toMillis: () => parseLocalDate(key).getTime() + 43_200_000 },
  }) as unknown as UserProfile;
const lift = (date: string) =>
  ({
    id: `w-${date}`,
    date,
    notes: "",
    exercises: [
      {
        exerciseId: "squat",
        exerciseName: "Barbell Squat",
        sets: [{ reps: 10, weightKg: 60 }],
      },
    ],
  }) as unknown as Workout;

type Props = Parameters<typeof useHomeMoment>[0];
function home(todayKey: string, over: Partial<Props> = {}) {
  h.weekKey = localWeekKey(addLocalDays(parseLocalDate(todayKey), -7));
  const props: Props = {
    ready: true,
    todayKey,
    uid: "u1",
    profile: joined(day(todayKey, -90)),
    programState: null,
    workouts: [lift(day(todayKey, -5))],
    workoutsLoading: false,
    workoutsFailed: false,
    runs: [],
    runsLoading: false,
    ...over,
  };
  const view = renderHook((p: Props) => useHomeMoment(p), {
    initialProps: props,
  });
  return {
    now: () => view.result.current,
    set: (next: Partial<Props>) => view.rerender({ ...props, ...next }),
    again: () => view.rerender({ ...props }),
  };
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  h.pickUp = null;
  h.streakLoading = false;
  h.eligibility = "eligible";
  h.viewed = false;
  h.runs = [];
  h.answered = true;
  h.failed = false;
});
afterEach(() => restoreRealTimers());

describe("last week, on a Monday", () => {
  it("is named and summed until its review has been opened", () => {
    expect(home(MONDAY).now()).toMatchObject({
      waiting: false,
      moment: { kind: "review", lifts: 1, runs: 0, tonnageKg: 600 },
    });
    h.viewed = true;
    expect(home(MONDAY).now()).toEqual({ moment: null, waiting: false });
  });

  it.each([
    ["on a Tuesday", () => home(day(MONDAY, 1))],
    ["a week with no session", () => home(MONDAY, { workouts: [] })],
    [
      "an account with no review yet",
      () => {
        h.eligibility = "none";
        return home(MONDAY);
      },
    ],
  ])("keeps to its link: %s", (_, open) => {
    expect(open().now()).toEqual({ moment: null, waiting: false });
  });

  it("keeps to its link when a list did not load: half a week is not the week", () => {
    expect(home(MONDAY, { workoutsFailed: true }).now()).toEqual({
      moment: null,
      waiting: false,
    });
    h.failed = true;
    expect(home(MONDAY).now()).toEqual({ moment: null, waiting: false });
  });

  it("stays as it was while pull to refresh asks again", () => {
    const view = home(MONDAY);
    const { moment } = view.now();
    view.set({ workoutsLoading: true });
    expect(view.now()).toEqual({ moment, waiting: false });
  });

  it("gives way to a month's recap, until that has been opened", () => {
    expect(home(FIRST_MONDAY).now().moment).toBeNull();
    rememberRecapSeen("u1", "2027-01");
    expect(home(FIRST_MONDAY).now().moment?.kind).toBe("review");
  });

  it("does not give way in someone's first week", () => {
    for (const start of [-7, -9]) {
      const view = home(FIRST_MONDAY, {
        profile: joined(day(FIRST_MONDAY, start)),
      });
      expect(view.now().moment).toMatchObject({
        kind: "review",
        week: { title: "Week one" },
      });
    }
  });
});

describe("what the week card waits for", () => {
  it("holds its place while last week's runs are read, then shows the row", () => {
    h.answered = false;
    const view = home(MONDAY);
    expect(view.now()).toEqual({ moment: null, waiting: true });
    h.answered = true;
    view.again();
    expect(view.now()).toMatchObject({
      waiting: false,
      moment: { kind: "review" },
    });
  });

  it("goes on without after a moment, and leaves a late row out", () => {
    h.answered = false;
    const view = home(MONDAY);
    act(() => vi.advanceTimersByTime(1500));
    expect(view.now()).toEqual({ moment: null, waiting: false });
    h.answered = true;
    view.again();
    // It would have pushed the week down the page under a thumb.
    expect(view.now()).toEqual({ moment: null, waiting: false });
    // Tomorrow is another day.
    keepReward("u1", "r1", {
      sport: "run",
      day: MONDAY,
      first: true,
      best: null,
    });
    view.set({
      todayKey: day(MONDAY, 1),
      runs: [{ id: "r1", day: MONDAY }],
    });
    expect(view.now().moment?.kind).toBe("reward");
  });

  it("does not wait for the streak on a day none can be missing", () => {
    h.streakLoading = true;
    const tuesday = day(MONDAY, 1);
    keepStreakNote("u1", MONDAY);
    expect(home(tuesday).now().waiting).toBe(false);
    // Yesterday held nothing: today may be the day that keeps it.
    keepStreakNote("u1", day(MONDAY, -1));
    const view = home(tuesday);
    expect(view.now().waiting).toBe(true);
    h.streakLoading = false;
    h.pickUp = { was: 3, will: 5 };
    view.again();
    expect(view.now()).toEqual({
      waiting: false,
      moment: { kind: "streak", was: 3, will: 5 },
    });
  });

  it("waits for today's sessions before it looks back at yesterday", () => {
    const tuesday = day(MONDAY, 1);
    keepReward("u1", "w1", {
      sport: "lift",
      day: MONDAY,
      first: true,
      best: null,
    });
    const view = home(tuesday, { workouts: [], workoutsLoading: true });
    expect(view.now()).toEqual({ moment: null, waiting: true });
    view.set({ workouts: [lift(tuesday)], workoutsLoading: false });
    expect(view.now()).toEqual({ moment: null, waiting: false });
  });

  it("asks nothing of a card that is not ready to be drawn", () => {
    expect(home(MONDAY, { ready: false }).now()).toEqual({
      moment: null,
      waiting: false,
    });
  });

  it("drops the row once today has a session", () => {
    h.pickUp = { was: 3, will: 5 };
    const tuesday = day(MONDAY, 1);
    const view = home(tuesday);
    expect(view.now().moment?.kind).toBe("streak");
    view.set({ runs: [{ id: "r1", day: tuesday }] });
    expect(view.now().moment).toBeNull();
  });
});
