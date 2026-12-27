/**
 * When Home's week card waits for the row at its head, and when it goes on
 * without. What the row is and says are `homeMoment.test.ts`'s.
 */
import { restoreRealTimers } from "@/test/fakeTimers";
import { Activity } from "react";
import { act, render, renderHook } from "@testing-library/react";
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
import { firstWeek } from "@/lib/firstWeek";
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
const run = (day: string) => ({
  id: "r1",
  day,
  distance: 5000,
  duration: 1800,
});

type Props = Parameters<typeof useHomeMoment>[0];
function homeProps(todayKey: string, over: Partial<Props> = {}): Props {
  h.weekKey = localWeekKey(addLocalDays(parseLocalDate(todayKey), -7));
  return {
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
}

function home(todayKey: string, over: Partial<Props> = {}) {
  const props = homeProps(todayKey, over);
  const view = renderHook((p: Props) => useHomeMoment(p), {
    initialProps: props,
  });
  return {
    now: () => view.result.current,
    set: (next: Partial<Props>) => view.rerender({ ...props, ...next }),
    again: () => view.rerender({ ...props }),
  };
}

function WeekRow(props: Props) {
  return useHomeMoment(props).moment?.kind ?? "plain";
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
  it.each([
    ["a lift", [lift("2026-12-28")], [], 1, 0],
    ["a run", [], [run("2026-12-29")], 0, 1],
    ["both", [lift("2026-12-28")], [run("2026-12-29")], 1, 1],
  ] as const)(
    "shows the first review from %s while the separate eligibility probe is still reading meals",
    (_, workouts, savedRuns, lifts, runs) => {
      h.eligibility = "unknown";
      h.runs = [...savedRuns];
      const view = home("2027-01-04", {
        profile: joined("2026-12-28"),
        workouts,
      });
      expect(view.now()).toMatchObject({
        waiting: false,
        moment: { kind: "review", week: { title: "Week one" }, lifts, runs },
      });
      act(() => vi.advanceTimersByTime(1500));
      h.eligibility = "eligible";
      view.again();
      expect(view.now().moment?.kind).toBe("review");
    }
  );

  it("never treats the probe shortcut as a substitute for either list", () => {
    h.eligibility = "unknown";
    h.answered = false;
    expect(home(MONDAY).now()).toEqual({ moment: null, waiting: true });
    h.answered = true;
    h.runs = [run(day(MONDAY, -1))];
    expect(home(MONDAY, { workoutsLoading: true }).now()).toEqual({
      moment: null,
      waiting: true,
    });
    expect(home(MONDAY, { workoutsFailed: true }).now().moment).toBeNull();
  });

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
      runs: [run(MONDAY)],
    });
    expect(view.now().moment?.kind).toBe("reward");
  });

  it("allows a late row when Home's kept tab opens again", () => {
    h.answered = false;
    const props = homeProps(MONDAY);
    const tab = (mode: "visible" | "hidden") => (
      <Activity mode={mode}>
        <WeekRow {...props} />
      </Activity>
    );
    const view = render(tab("visible"));
    act(() => vi.advanceTimersByTime(1500));
    h.answered = true;
    view.rerender(tab("visible"));
    expect(view.container).toHaveTextContent("plain");
    view.rerender(tab("hidden"));
    view.rerender(tab("visible"));
    expect(view.container).toHaveTextContent("review");
  });

  it("rechecks on returning from the background, never focus alone", () => {
    const state = vi.spyOn(document, "visibilityState", "get");
    const show = (value: DocumentVisibilityState) => {
      state.mockReturnValue(value);
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
    };
    try {
      state.mockReturnValue("visible");
      h.answered = false;
      const view = home(MONDAY);
      act(() => vi.advanceTimersByTime(1500));
      h.answered = true;
      view.again();
      act(() => {
        window.dispatchEvent(new Event("focus"));
      });
      show("visible");
      expect(view.now().moment).toBeNull();
      show("hidden");
      expect(view.now().moment).toBeNull();
      show("visible");
      expect(view.now().moment?.kind).toBe("review");
    } finally {
      state.mockRestore();
    }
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
    view.set({ runs: [run(tuesday)] });
    expect(view.now().moment).toBeNull();
  });

  it("checks yesterday's run before showing a stale streak rescue", () => {
    h.pickUp = { was: 1, will: 3 };
    keepReward("u1", "r1", {
      sport: "run",
      day: MONDAY,
      first: true,
      best: null,
    });
    const view = home(day(MONDAY, 1), { runsLoading: true });
    expect(view.now()).toEqual({ moment: null, waiting: true });
    view.set({ runs: [run(MONDAY)], runsLoading: false });
    expect(view.now().moment?.kind).toBe("reward");
  });

  it("never calls yesterday a miss after a lift, even without a reward", () => {
    h.pickUp = { was: 1, will: 3 };
    expect(home(day(MONDAY, 1), { workouts: [lift(MONDAY)] }).now()).toEqual({
      moment: null,
      waiting: false,
    });
  });

  it("keeps the recovery offer when today's run was saved anyway", () => {
    const today = day(MONDAY, 4);
    h.pickUp = { was: 3, will: 5 };
    const view = home(today, { runs: [{ ...run(today), savedAnyway: true }] });
    expect(view.now().moment?.kind).toBe("streak");
    view.set({ runs: [run(today)] });
    expect(view.now().moment).toBeNull();
  });

  it.each([
    ["cropped", { distance: 4000, duration: 1440 }],
    ["re-timed", { duration: 1750 }],
    ["moved", { day: day(MONDAY, -1) }],
    ["excluded", { isInvalid: true }],
  ])("drops yesterday's saved figures when the run is %s", (_, correction) => {
    keepReward("u1", "r1", {
      sport: "run",
      day: MONDAY,
      first: true,
      best: null,
      meters: 5000,
      seconds: 1800,
    });
    const view = home(day(MONDAY, 1), { runs: [run(MONDAY)] });
    expect(view.now().moment?.kind).toBe("reward");
    view.set({ runs: [{ ...run(MONDAY), ...correction }] });
    expect(view.now().moment).toBeNull();
  });
});

describe("a new account through the first Monday review", () => {
  it.each([
    ["hybrid", ["lift", "run", "lift"], 2, 1],
    ["running", ["run", "run", "run"], 0, 3],
    ["lifting", ["lift", "lift", "lift"], 3, 0],
  ] as const)(
    "follows the actual streak and saved sessions for %s",
    async (_, sports, lifts, runs) => {
      const { computeStreakState, streakAcross, streakPickUp } =
        await vi.importActual<typeof import("@/features/streaks/useStreaks")>(
          "@/features/streaks/useStreaks"
        );
      const active = new Set<string>();
      const savedLifts: Workout[] = [];
      const savedRuns: ReturnType<typeof run>[] = [];
      const profile = joined(MONDAY);
      const morning = (offset: number) => {
        const todayKey = day(MONDAY, offset);
        const now = parseLocalDate(todayKey);
        vi.setSystemTime(now);
        h.pickUp = streakPickUp(
          computeStreakState(active, null, now).live.streak,
          streakAcross(active, null, todayKey, now)
        );
        h.runs = savedRuns;
        return home(todayKey, {
          profile,
          workouts: savedLifts,
          runs: savedRuns,
        }).now();
      };

      expect(morning(0).moment).toBeNull();
      for (const [i, sport] of sports.entries()) {
        const date = day(MONDAY, i);
        const id = sport === "lift" ? lift(date).id : `r${i}`;
        const first = !(sport === "lift" ? savedLifts : savedRuns).length;
        if (sport === "lift") savedLifts.push(lift(date));
        else savedRuns.push({ ...run(date), id });
        active.add(date);
        keepReward(
          "u1",
          id,
          first ? { sport, day: date, first, best: null } : null
        );
        const next = morning(i + 1);
        if (first)
          expect(next.moment).toMatchObject({
            kind: "reward",
            reward: { id, sport, first },
          });
        else expect(next.moment).toBeNull();
        const tasks = firstWeek({
          startKey: MONDAY,
          todayKey: day(MONDAY, i + 1),
          lifts: !!lifts,
          runs: !!runs,
          workoutCount: savedLifts.length,
          runCount: savedRuns.length,
          dismissed: false,
        });
        if (lifts && runs && i === 0) expect(tasks?.items[0].key).toBe("run");
        else expect(tasks).toBeNull();
      }
      expect(morning(4).moment).toEqual({ kind: "streak", was: 3, will: 5 });
      expect(morning(5).moment).toBeNull();
      expect(morning(6).moment).toBeNull();
      expect(morning(7).moment).toMatchObject({
        kind: "review",
        week: { title: "Week one" },
        lifts,
        runs,
        tonnageKg: 600 * lifts,
        meters: 5000 * runs,
      });
      h.viewed = true;
      expect(morning(7).moment).toBeNull();
    }
  );
});
