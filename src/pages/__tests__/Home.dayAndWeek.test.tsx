/**
 * Home's own derivations of the day: the date in its header, the week's
 * counts under "This week", and the session the rest-day card names for
 * tomorrow.
 *
 * These live in Home.tsx itself, so the page is rendered for real with its
 * data hooks replaced. The components that only display a hook's figures
 * (water, weight, the food card, the performance row, the sheets) are
 * stubbed; the week strip, the session cards and the week summary are
 * real, because they are what the assertions read.
 *
 * The clock is pinned (Date only; no timers move) and every date literal
 * below is derived from the pinned day, so none of them can drift out of
 * a window as the calendar moves.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  streak: 0,
  pickUp: null as { was: number; will: number } | null,
  isPro: true,
  profile: null as any,
  programState: null as any,
  workouts: [] as Array<{ id: string; date: string; exercises: unknown[] }>,
  meals: [] as Array<{ id: string; date: string; calories?: number }>,
  mealsLoading: false,
  mealsError: null as string | null,
  programLoading: false,
  dayMap: new Map<
    string,
    { workouts: number; meals: number; caloriesHit: boolean }
  >(),
  claimMap: new Map(),
  unclaimedByDate: new Map(),
  /* Every saved run, as the claim hook reads them. */
  runs: [] as Array<Record<string, unknown>>,
  /* Sunday's long run, as the claim hook offers it (D4). */
  longRunOffer: null as unknown,
  carryRunToMonday: vi.fn(async () => undefined),
  undoCarriedRun: vi.fn(async () => undefined),
  refreshProfile: vi.fn(async () => undefined),
  refreshWorkouts: vi.fn(),
  refreshMeals: vi.fn(),
  retryWater: vi.fn(),
  refreshClaimMap: vi.fn(),
  refreshHomeData: vi.fn(),
  refreshSteps: vi.fn(async () => undefined),
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));
vi.mock("framer-motion", async () => {
  const { useState } = await vi.importActual<typeof import("react")>("react");
  const makeMotionValue = (initial: any) => {
    let current = initial;
    return {
      get: () => current,
      set: (next: any) => {
        current = next;
      },
    };
  };
  const strip = (props: any) => {
    const {
      initial: _i,
      animate: _a,
      exit: _e,
      transition: _t,
      variants: _v,
      whileTap: _w,
      whileHover: _wh,
      layout: _l,
      custom: _c,
      style,
      ...rest
    } = props;
    if (!style) return rest;
    const cleanStyle = Object.fromEntries(
      Object.entries(style).flatMap(([k, v]) => {
        if (k === "x" || k === "y" || k === "rotate") return [];
        const val =
          v && typeof v === "object" && "get" in (v as any)
            ? (v as any).get()
            : v;
        return [[k, val]];
      })
    );
    return { ...rest, style: cleanStyle };
  };
  const tags = new Map<string, (props: any) => any>();
  const motionProxy = new Proxy(
    {},
    {
      get: (_t: any, tag: string) => {
        if (!tags.has(tag)) {
          const Tag = tag as any;
          tags.set(tag, (props: any) => <Tag {...strip(props)} />);
        }
        return tags.get(tag);
      },
    }
  );
  return {
    m: motionProxy,
    motion: motionProxy,
    LazyMotion: ({ children }: any) => children,
    domAnimation: {},
    domMax: {},
    AnimatePresence: ({ children }: any) => children,
    usePresence: () => [true, null],
    useReducedMotion: () => true,
    // One value for the life of the component, as the library keeps it.
    useMotionValue: (v: any) => useState(() => makeMotionValue(v))[0],
    useTransform: (mv: any, fn: (v: any) => any) =>
      makeMotionValue(fn(typeof mv?.get === "function" ? mv.get() : mv)),
    animate: (mv: any, to: any) => {
      mv?.set?.(to);
      return { stop: () => {} };
    },
  };
});

vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1", displayName: "Test" },
    profile: h.profile,
    updateProfile: vi.fn(),
    refreshProfile: h.refreshProfile,
  }),
  useUid: () => "u1",
  useUidForStorageKey: () => "u1",
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({
    isPro: h.isPro,
    isInTrial: false,
    trialDaysLeft: 0,
  }),
  isCheckoutTrialEligible: () => false,
}));
vi.mock("@/hooks/useWorkouts", () => ({
  useWorkouts: () => ({
    workouts: h.workouts,
    getWorkoutsForDate: (date: string) =>
      h.workouts.filter((w) => w.date === date),
    refresh: h.refreshWorkouts,
  }),
}));
vi.mock("@/hooks/useMeals", () => {
  /* One function, as useMeals' own is between changes to the meals (a
     useCallback): a memo keyed on it must not be refreshed by a new
     function on every render, or a missing day key goes unnoticed. */
  const getDailyTotals = (date: string) => ({
    calories: h.meals
      .filter((m) => m.date === date)
      .reduce((total, m) => total + (m.calories ?? 0), 0),
    protein: 0,
    carbs: 0,
    fat: 0,
    mealCount: h.meals.filter((m) => m.date === date).length,
  });
  /* The hook's own contract: `meals` are the ACTIVE meals (a soft-deleted
     meal is not among them), and a day's totals count them. */
  return {
    useMeals: () => ({
      meals: h.meals,
      loading: h.mealsLoading,
      error: h.mealsError,
      refresh: h.refreshMeals,
      getDailyTotals,
    }),
  };
});
vi.mock("@/hooks/useFirestore", () => ({
  useWeeklyDayMap: () => h.dayMap,
}));
vi.mock("@/hooks/useHomeData", () => ({
  useHomeData: () => ({
    lastWeightInfo: null,
    weightTrend: null,
    weightSyncStatus: "idle",
    weightAnnouncement: "",
    postWorkoutNudge: null,
    loading: false,
    refresh: h.refreshHomeData,
  }),
}));
vi.mock("@/hooks/useLifetimeRunStats", () => ({
  useLifetimeRunStats: () => ({
    runCount: 0,
    loading: false,
    refresh: vi.fn(),
  }),
}));
vi.mock("@/features/program/useHomeProgram", () => ({
  useHomeProgram: () => ({
    programState: h.programState,
    loading: h.programLoading,
    recentLayoff: "none",
    controller: null,
    overrideRunDay: vi.fn(),
    markManualComplete: vi.fn(),
    skipRunDay: vi.fn(),
    skipWorkoutDay: vi.fn(),
    restoreRunDay: vi.fn(),
    restoreWorkoutDay: vi.fn(),
    moveRunDay: vi.fn(),
    carryRunToMonday: h.carryRunToMonday,
    undoCarriedRun: h.undoCarriedRun,
    dismissFellBehindPrompt: vi.fn(),
    realignRacePlan: vi.fn(),
  }),
}));
vi.mock("@/hooks/useClaimMapForProgram", () => ({
  useClaimMapForProgram: () => ({
    claimMap: h.claimMap,
    longRunOffer: h.longRunOffer,
    unclaimedByDate: h.unclaimedByDate,
    runs: h.runs,
    today: "",
    loading: false,
    refresh: h.refreshClaimMap,
  }),
}));
vi.mock("@/features/streaks/useStreaks", () => ({
  STREAK_WINDOW_DAYS: 90,
  useStreaks: () => ({
    currentStreak: h.streak,
    pickUp: h.pickUp,
    activeDates: new Set<string>(),
    bridgedDates: [],
    restDates: [],
    heldDates: [],
    coversRestDays: false,
    newBadge: null,
    dismissNewBadge: vi.fn(),
  }),
}));
vi.mock("@/hooks/useWaterLog", () => ({
  useWaterLog: () => ({
    ml: 0,
    target: 2000,
    logWater: vi.fn(),
    drinks: [],
    removeDrink: vi.fn(),
    servingMl: 250,
    syncStatus: "idle",
    retry: h.retryWater,
  }),
}));
vi.mock("@/hooks/useEffectiveTargets", () => ({
  useEffectiveTargets: () => ({
    finalTarget: 2200,
    protein: 150,
    carbs: 250,
    fat: 70,
  }),
}));
vi.mock("@/hooks/useDismissOnce", () => ({
  useDismissOnce: () => ({ dismissed: true, dismiss: vi.fn() }),
}));
vi.mock("@/hooks/useSnoozeDismiss", () => ({
  useSnoozeDismiss: () => ({ snoozed: true, snooze: vi.fn() }),
}));
vi.mock("@/hooks/useCountUp", () => ({ useCountUp: (v: number) => v }));
vi.mock("@/hooks/useSteps", () => ({
  useSteps: () => ({
    status: "unavailable",
    steps: null,
    connect: vi.fn(),
    refresh: h.refreshSteps,
    primingShown: true,
    dismissPriming: vi.fn(),
  }),
}));
vi.mock("@/hooks/usePerformance", () => ({
  usePerformanceWeeks: () => ({
    weeks: [],
    currentWeek: null,
    previousWeek: null,
    docsAvailable: 0,
    loading: false,
  }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/homeAnalytics", () => ({ track: vi.fn() }));

/* Display-only surfaces, stubbed so the suite reads Home's own logic. */
vi.mock("@/components/home/WeightLogSheet", () => ({ default: () => null }));
vi.mock("@/components/home/DayPeekCard", () => ({ default: () => null }));
vi.mock("@/components/home/GoalReachedSheet", () => ({ default: () => null }));
vi.mock("@/components/program/FellBehindSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/program/LiftReturnSheet", () => ({
  default: () => null,
}));
/* The runner's return has its own suite (Home.runReturn.test.tsx). */
vi.mock("@/components/program/RunReturnSheet", () => ({
  default: () => null,
}));
vi.mock("@/features/program/useTrainingReturn", async () => {
  const { assessTrainingReturn, liftingPlan } = await vi.importActual<
    typeof import("@/features/program/trainingReturn")
  >("@/features/program/trainingReturn");
  // The lift side is the real check over the workouts Home hands in; the
  // run side's read is stubbed (useTrainingReturn.test.tsx reads it).
  return {
    useTrainingReturn: (input: {
      profile: Parameters<typeof liftingPlan>[0];
      workouts: Parameters<typeof assessTrainingReturn>[0]["workouts"];
      todayKey: string;
    }) => ({
      lift: assessTrainingReturn({
        workouts: input.workouts,
        runs: null,
        todayKey: input.todayKey,
        lifting: liftingPlan(input.profile),
        running: "none",
      }).lift,
      run: { daysAway: null, dismissKey: null, offer: null },
    }),
  };
});
vi.mock("@/components/program/DayActionSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/ProModal", () => ({ default: () => null }));
vi.mock("@/features/streaks/BadgeEarnedModal", () => ({
  BadgeEarnedModal: () => null,
}));
vi.mock("@/components/home/StepsPrimingModal", () => ({
  default: () => null,
}));
vi.mock("@/components/home/TrialEndedDialog", () => ({ default: () => null }));
vi.mock("@/components/home/WaterCard", () => ({ default: () => null }));
vi.mock("@/components/home/WeightTile", () => ({ default: () => null }));
/* The food card draws the figures it is handed; the test reads the one
   that says which day's food it is. */
vi.mock("@/components/home/TodayEnergy", () => ({
  default: ({ calories }: { calories: number }) => (
    <output data-testid="today-calories">{calories}</output>
  ),
}));
vi.mock("@/components/home/WeeklyReviewEntry", () => ({ default: () => null }));
vi.mock("@/components/home/ContextualTipBanner", () => ({
  default: () => null,
}));
vi.mock("@/components/home/TrackSectionView", () => ({
  default: ({ children }: any) => children,
}));

import Home from "../Home";
import { addLocalDays, localDateString, localWeekKey } from "@/lib/dateHelpers";
import { writeFeel } from "@/lib/readinessFeel";
import { formatShortWeekdayDayMonth } from "@/utils/formatters";

type DayType = "lift" | "run" | "both" | "rest";

/** A weekSchedule from day-of-week (0 = Sunday) to type; unnamed days rest. */
function schedule(types: Partial<Record<number, DayType>>) {
  return [0, 1, 2, 3, 4, 5, 6].map((day) => ({
    day,
    type: types[day] ?? "rest",
  }));
}

function profileWith(types: Partial<Record<number, DayType>>) {
  return {
    uid: "u1",
    displayName: "Test",
    weekSchedule: schedule(types),
    weeklyWorkoutsTarget: 3,
  };
}

function programStateWith(overrides: Record<string, unknown> = {}) {
  return {
    goal: "recomp",
    currentPhase: "base",
    weekNumber: 3,
    splitType: "ppl",
    workouts: [],
    updatedAt: 0,
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    programSchemaVersion: 2,
    runDays: [],
    ...overrides,
  };
}

function workoutDay(dayName: string) {
  return {
    dayName,
    dayType: "pull",
    exercises: [{ name: "Lat pulldown", exerciseId: "lat-pulldown", sets: 3 }],
    completed: false,
  };
}

function runDay(date: Date, overrides: Record<string, unknown> = {}) {
  const key = localDateString(date);
  return {
    id: `rd-${key}`,
    dayIndex: date.getDay(),
    date: key,
    weekKey: localWeekKey(date),
    templateId: "easy_30",
    type: "easy",
    completed: false,
    status: "planned",
    ...overrides,
  };
}

/** Pin the clock to a local date and time (Date only; timers stay real). */
function pinClock(at: Date) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(at);
}

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname + location.search}
    </output>
  );
}

function renderHome() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Home />
      <LocationProbe />
    </MemoryRouter>
  );
}

/** The week's count ("1 of 2 sessions"): beside the card's heading, which
 *  the page says once. A week with one discipline says its lifts or runs here
 *  and nowhere else (Trim1 call 1). */
function weekCount(): string {
  const [line, ...others] = document.querySelectorAll("[data-week-count]");
  expect(others).toHaveLength(0);
  return (line.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** A part of the line under the segments, as read ("Food logged on 1
 *  day"); null when the week does not list it. */
function weekPart(key: "lifts" | "runs" | "food"): string | null {
  const part = document.querySelector(`[data-week-part="${key}"]`);
  return part ? (part.textContent ?? "").replace(/\s+/g, " ").trim() : null;
}

/** The next session a rest day names, as read. Tomorrow's is on the hero
 *  ("Pull A" over "Tomorrow"); one further off is the week card's ("Easy
 *  30 on Friday"), and the hero gives the day its suggestion instead. */
function restCardNext(): string | null {
  const hero = document.querySelector<HTMLElement>("[data-hero]")!;
  const tomorrow = within(hero).queryByText("Tomorrow");
  if (tomorrow)
    return `${tomorrow.previousElementSibling?.textContent} tomorrow`;
  expect(within(hero).getByText("A walk or some mobility helps.")).toBeTruthy();
  return (
    screen.queryByText(/ on (Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day$/)
      ?.textContent ?? null
  );
}

/* 2026 dates, chosen for their weekday: 27 September is a Sunday and
   30 September a Wednesday. Every other date is derived from these. */
const SUNDAY = new Date(2026, 8, 27, 12, 0, 0);
const WEDNESDAY = new Date(2026, 8, 30, 12, 0, 0);

beforeEach(() => {
  h.streak = 0;
  h.pickUp = null;
  h.isPro = true;
  h.profile = profileWith({});
  h.programState = programStateWith();
  h.workouts = [];
  h.meals = [];
  h.mealsLoading = false;
  h.mealsError = null;
  h.programLoading = false;
  h.dayMap = new Map();
  h.claimMap = new Map();
  h.unclaimedByDate = new Map();
  h.runs = [];
  h.longRunOffer = null;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Home — tells the launch animation when its content is in", () => {
  const training = () => document.querySelector('[data-launch-home="ready"]');
  const ready = () => document.querySelector("[data-page-ready]");

  it("once the meals and the programme have loaded", () => {
    renderHome();
    expect(ready()).not.toBeNull();
  });

  it("not while the meals are loading", () => {
    h.mealsLoading = true;
    renderHome();
    expect(ready()).toBeNull();
    expect(training()?.querySelector("[data-brand-mark]")).toBeTruthy();
  });

  it("not while the programme is loading", () => {
    h.programLoading = true;
    renderHome();
    expect(ready()).toBeNull();
    expect(training()).toBeNull();
  });
});

describe("Home — a free run already run today", () => {
  it("is the day's card, done, and opens on a tap with another still to start", () => {
    pinClock(WEDNESDAY);
    h.profile = {
      ...profileWith({}),
      runMode: "freeform",
      weeklyWorkoutsTarget: 0,
    };
    renderHome();
    expect(screen.getByRole("button", { name: "Start run" })).toBeVisible();

    cleanup();
    const today = localDateString(WEDNESDAY);
    h.runs = [
      { id: "r1", day: today, date: today, distance: 7900, duration: 2760 },
    ];
    renderHome();
    expect(screen.queryByRole("button", { name: "Start run" })).toBeNull();
    expect(
      screen.getByRole("button", { name: "Start another run" })
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "View your 7.9 km run" })
    );
    expect(screen.getByTestId("location")).toHaveTextContent("/run/r1");
  });

  it("on a treadmill with no distance typed in, is done and asks for no other", () => {
    pinClock(WEDNESDAY);
    h.profile = {
      ...profileWith({}),
      runMode: "freeform",
      weeklyWorkoutsTarget: 0,
    };
    const today = localDateString(WEDNESDAY);
    h.runs = [
      {
        id: "r1",
        day: today,
        date: today,
        distance: 0,
        duration: 1800,
        place: "treadmill",
        isInvalid: true,
        savedAnyway: true,
      },
    ];
    renderHome();
    expect(
      screen.getByRole("button", { name: "Start another run" })
    ).toBeVisible();
    expect(screen.queryByText(/run and it counts here/)).toBeNull();
  });
});

describe("Home — Sunday's long run (D4)", () => {
  const long = runDay(SUNDAY, {
    id: "long",
    templateId: "long_12k",
    type: "long",
  });
  const MONDAY = addLocalDays(SUNDAY, 1);
  const press = (name: string) =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name }));
    });

  it("offers it on Monday, and not on a plan that waits on Pro", async () => {
    pinClock(MONDAY);
    h.longRunOffer = {
      run: long,
      when: "today",
      comesOut: runDay(MONDAY),
      lighter: [],
      alreadyRun: false,
    };
    const plan = (distance: string) =>
      programStateWith({
        runDays: [runDay(MONDAY)],
        runPlan: {
          mode: "race_prep",
          raceGoal: { distance, targetDate: "2026-12-06" },
          totalWeeks: 14,
          currentWeek: 3,
        },
      });
    h.programState = plan("10k");
    const open = renderHome();
    await press("Do Sunday’s long run today");
    expect(h.carryRunToMonday).toHaveBeenCalledWith("long");
    open.unmount();
    h.isPro = false;
    h.profile = {
      ...profileWith({}),
      raceGoal: { distance: "marathon", targetDate: "2026-12-06" },
    };
    h.programState = plan("marathon");
    renderHome();
    expect(screen.queryByText("Sunday’s long run")).toBeNull();
  });

  it("says on Sunday that it is tomorrow, with the way back", async () => {
    pinClock(SUNDAY);
    h.profile = profileWith({ 1: "lift", 4: "lift" });
    const legs = (dayName: string) => ({
      ...workoutDay(dayName),
      exercises: [{ exerciseId: "squat", movementCategory: "knee_dominant" }],
    });
    h.programState = programStateWith({
      workouts: [
        legs("Full Body — Squat Focus"),
        legs("Full Body — Deadlift Focus"),
      ],
      runDays: [
        {
          ...long,
          date: localDateString(MONDAY),
          dayIndex: 1,
          carried: { from: localDateString(SUNDAY) },
        },
      ],
    });
    renderHome();
    expect(screen.getByText("Your long run is tomorrow")).toBeInTheDocument();
    expect(
      screen.getByText(
        /Monday’s lift stays: Full Body A, which works your legs\.$/
      )
    ).toBeInTheDocument();
    await press("Move it back to today");
    expect(h.undoCarriedRun).toHaveBeenCalledWith("long");
  });
});

describe("Home — the date follows the clock", () => {
  it("names the new day once the app comes back after midnight", () => {
    const lateSunday = new Date(2026, 8, 27, 23, 59, 30);
    pinClock(lateSunday);
    renderHome();
    expect(
      screen.getByText(formatShortWeekdayDayMonth(lateSunday))
    ).toBeTruthy();

    const earlyMonday = new Date(2026, 8, 28, 0, 0, 30);
    act(() => {
      vi.setSystemTime(earlyMonday);
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(
      screen.getByText(formatShortWeekdayDayMonth(earlyMonday))
    ).toBeTruthy();
    expect(
      screen.queryByText(formatShortWeekdayDayMonth(lateSunday))
    ).toBeNull();
  });

  /* At large text on a narrow phone a two-figure streak left the mark on a
     line of its own above the date. */
  it("keeps the mark and the date on one line", () => {
    const { container } = renderHome();
    const mark = container.querySelector("[data-brand-mark]")!;
    expect(mark).toHaveClass("h-[22px]", "text-foreground");
    const together = mark.parentElement!;
    expect(together.className.split(" ")).toContain("whitespace-nowrap");
    expect(together.className).not.toContain("flex-wrap");
    expect(together.textContent).toContain(
      formatShortWeekdayDayMonth(new Date())
    );
  });

  it("shows the new day's food once the app comes back after midnight", () => {
    /* The food card read today's meals once, when Home mounted, so after
       midnight it went on showing yesterday's. It now reads the diary Home
       holds, for Home's day. */
    const lateSunday = new Date(2026, 8, 27, 23, 59, 30);
    pinClock(lateSunday);
    h.meals = [{ id: "m1", date: localDateString(lateSunday), calories: 500 }];
    renderHome();
    expect(screen.getByTestId("today-calories").textContent).toBe("500");

    act(() => {
      vi.setSystemTime(new Date(2026, 8, 28, 0, 0, 30));
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(screen.getByTestId("today-calories").textContent).toBe("0");
  });

  it("starts the week's counts again when the week turns over", () => {
    // A lift day every Monday and Thursday, and a session logged on this
    // week's Monday.
    h.profile = profileWith({ 1: "lift", 4: "lift" });
    h.programState = programStateWith({
      workouts: [
        workoutDay("Push — Chest Focus"),
        workoutDay("Pull — Lat Focus"),
      ],
    });
    const lateSunday = new Date(2026, 8, 27, 23, 59, 30);
    const thisMonday = addLocalDays(lateSunday, -6);
    h.workouts = [
      { id: "w1", date: localDateString(thisMonday), exercises: [] },
    ];
    pinClock(lateSunday);
    renderHome();
    expect(weekCount()).toBe("1 of 2 sessions");

    act(() => {
      vi.setSystemTime(new Date(2026, 8, 28, 0, 0, 30));
      document.dispatchEvent(new Event("visibilitychange"));
    });

    // The new week has no session in it yet.
    expect(weekCount()).toBe("0 of 2 sessions");
  });
});

describe("Home — the week's runs, as every screen counts them", () => {
  beforeEach(() => {
    pinClock(WEDNESDAY);
  });

  const monday = () => localDateString(addLocalDays(WEDNESDAY, -2));
  const tuesday = () => localDateString(addLocalDays(WEDNESDAY, -1));

  it("counts the runs that count against the plan's run days", () => {
    // A race plan runs on Tuesday and Thursday. Tuesday's run counts; the
    // run saved anyway on Monday counts nowhere.
    h.profile = profileWith({ 2: "run", 4: "run" });
    h.programState = programStateWith({
      runDays: [
        runDay(addLocalDays(WEDNESDAY, -1)),
        runDay(addLocalDays(WEDNESDAY, 1)),
      ],
    });
    h.runs = [
      { id: "r1", day: tuesday(), distance: 5000, duration: 1800 },
      {
        id: "r2",
        day: monday(),
        distance: 9000,
        duration: 600,
        savedAnyway: true,
      },
    ];
    renderHome();
    expect(weekCount()).toBe("1 of 2 sessions");
  });

  it("shows a free runner's runs with no target to count against", () => {
    // The schedule names two run days, but a free runner's plan has no
    // runs in it: their week is done-only (Run9a, Rev1).
    h.profile = profileWith({ 2: "run", 4: "run" });
    h.runs = [{ id: "r1", day: tuesday(), distance: 5000, duration: 1800 }];
    renderHome();
    expect(weekCount()).toBe("1 session");
  });
});

describe("Home — the week counts every day with food logged", () => {
  beforeEach(() => {
    pinClock(WEDNESDAY);
  });

  const monday = () => localDateString(addLocalDays(WEDNESDAY, -2));
  const tuesday = () => localDateString(addLocalDays(WEDNESDAY, -1));
  const wednesday = () => localDateString(WEDNESDAY);

  it("does not count a day whose meals were all deleted", () => {
    /* Food writes the day's log only while the day has a meal, so the log
       still says 3 after the last of them is deleted. The meals have
       loaded and there are none that day. */
    h.dayMap = new Map([
      [monday(), { workouts: 0, meals: 3, caloriesHit: false }],
    ]);
    h.meals = [];
    h.mealsLoading = false;
    renderHome();
    expect(weekPart("food")).toBe("No food logged yet");
  });

  it("has no food count while the meals are still loading", () => {
    /* The daily log keeps how many meals a day had, not their calories,
       so it cannot say which days were food days. */
    h.dayMap = new Map([
      [monday(), { workouts: 0, meals: 2, caloriesHit: false }],
    ]);
    h.meals = [];
    h.mealsLoading = true;
    renderHome();
    expect(weekPart("food")).toBeNull();
  });

  it("has no food count when the meals could not be read", () => {
    // An empty list after a failed read is not a week without food.
    h.dayMap = new Map([
      [monday(), { workouts: 0, meals: 2, caloriesHit: false }],
    ]);
    h.meals = [];
    h.mealsError = "Couldn’t load your food diary.";
    renderHome();
    expect(weekPart("food")).toBeNull();
  });

  /* The owner's call (29 November 2026): a day with any food logged is a
     day with food logged. The recording's week said "Food logged 0 of 7
     days" with 468 kcal logged on the Wednesday. */
  it("counts any day with food logged, today included", () => {
    h.meals = [
      { id: "m1", date: monday(), calories: 2100 },
      // A coffee and nothing else is food logged.
      { id: "m2", date: tuesday(), calories: 150 },
      { id: "m3", date: wednesday(), calories: 168 },
      { id: "m4", date: wednesday(), calories: 300 },
    ];
    renderHome();
    expect(weekPart("food")).toBe("Food logged on 3 days");
  });
});

describe("Home — the rest-day card names tomorrow", () => {
  it("names Monday's run on a Sunday, before the new week's runs are written", () => {
    /* The plan holds this week's runs only; Monday's run is written when
       the week rolls over. Tomorrow is still a run day. */
    pinClock(SUNDAY);
    h.profile = profileWith({ 1: "run" });
    const thisMonday = addLocalDays(SUNDAY, -6);
    h.programState = programStateWith({
      runDays: [runDay(thisMonday, { status: "completed_exact" })],
    });
    renderHome();

    expect(screen.getByRole("heading", { name: "Rest day" })).toBeTruthy();
    expect(restCardNext()).toBe("Run tomorrow");
    fireEvent.click(screen.getByRole("button", { name: "See tomorrow" }));
    // Runs are pinned to dates (ADR-0002), so the day opens by its date.
    expect(screen.getByTestId("location").textContent).toBe(
      `/program?tab=run&rday=${localDateString(addLocalDays(SUNDAY, 1))}`
    );
  });

  it("does not name a run for a day whose run was moved to another day", () => {
    /* Moving a run changes its date and leaves the weekly schedule alone,
       so Thursday is still a run day on the schedule after its run moves
       to Friday. The week's runs are written, and none is on Thursday. */
    pinClock(WEDNESDAY);
    h.profile = profileWith({ 4: "run" });
    const thursday = addLocalDays(WEDNESDAY, 1);
    const friday = addLocalDays(WEDNESDAY, 2);

    // Anchor: with the run still on Thursday, the card names it.
    h.programState = programStateWith({ runDays: [runDay(thursday)] });
    const kept = renderHome();
    expect(restCardNext()).toBe("Easy 30 tomorrow");
    kept.unmount();

    h.programState = programStateWith({
      runDays: [runDay(friday, { movedFromDate: localDateString(thursday) })],
    });
    renderHome();
    expect(screen.getByRole("heading", { name: "Rest day" })).toBeTruthy();
    // Not Thursday's: the next session is the run on the day it moved to.
    expect(restCardNext()).toBe("Easy 30 on Friday");
  });

  it("reads a run with no date or week as this week's, as the resolver does", () => {
    /* A run can carry only a day of the week, with no date or week key,
       and the resolver matches those inside the current week alone. A
       plan like that with no run on Thursday has no run on Thursday. */
    pinClock(WEDNESDAY);
    h.profile = profileWith({ 1: "run", 4: "run" });
    const undated = (dayIndex: number) =>
      runDay(WEDNESDAY, {
        id: `rd-undated-${dayIndex}`,
        dayIndex,
        date: undefined,
        weekKey: undefined,
      });

    // Anchor: the same plan with a Thursday run names it.
    h.programState = programStateWith({ runDays: [undated(1), undated(4)] });
    const withThursday = renderHome();
    expect(restCardNext()).toBe("Easy 30 tomorrow");
    withThursday.unmount();

    h.programState = programStateWith({ runDays: [undated(1)] });
    renderHome();
    expect(screen.getByRole("heading", { name: "Rest day" })).toBeTruthy();
    // Not Thursday's: the next is Monday's, a run day of next week whose
    // runs are not yet written.
    expect(restCardNext()).toBe("Run on Monday");
  });

  it("names a lift day as Train names it in its week", () => {
    // "Pull A": the day's type, lettered because the week holds two.
    pinClock(SUNDAY);
    h.profile = profileWith({ 1: "lift", 4: "lift" });
    h.programState = programStateWith({
      workouts: [
        workoutDay("Pull — Lat Focus"),
        workoutDay("Pull — Row Focus"),
      ],
    });
    renderHome();
    expect(restCardNext()).toBe("Pull A tomorrow");
  });
});

describe("Home — a new account's first days", () => {
  it("offers the programme's next workout, not the weekday's", () => {
    // Wednesday is the third lift day of the week, but nothing is done
    // yet: Train starts at the first workout, and so does Home.
    pinClock(WEDNESDAY);
    h.profile = profileWith({ 1: "lift", 2: "lift", 3: "lift" });
    h.programState = programStateWith({
      workouts: [
        workoutDay("Push — Chest Focus"),
        workoutDay("Pull — Lat Focus"),
        workoutDay("Legs — Quad Focus"),
      ],
    });
    renderHome();
    const card = document.querySelector('[aria-label="Today’s training"]');
    expect(card?.textContent).toMatch(/Push/);
    expect(card?.textContent).not.toMatch(/Quad/);
  });

  it("counts the week from the day the account began", () => {
    // Joined on the Wednesday: Monday and Tuesday planned nothing.
    pinClock(WEDNESDAY);
    h.profile = {
      ...profileWith({ 1: "lift", 2: "lift", 3: "lift" }),
      createdAt: { toMillis: () => WEDNESDAY.getTime() },
    };
    renderHome();
    expect(weekCount()).toBe("0 of 1 session");
    expect(weekPart("food")).toBe("No food logged yet");
  });
});

describe("Home — the easier session, as Train offers it", () => {
  afterEach(() => writeFeel("u1", localDateString(WEDNESDAY), null));

  // Train offers none in the taper, race week and the week after, which are
  // lighter already (useEasierTodayRecommendation.test.tsx).
  it.each([
    [undefined, true],
    ["build", true],
    ["back", true],
    ["taper", false],
    ["race", false],
    ["after", false],
  ] as const)(
    "to someone who feels rough, in a %s week: %s",
    (raceWeek, offered) => {
      pinClock(WEDNESDAY);
      writeFeel("u1", localDateString(WEDNESDAY), "rough");
      h.profile = profileWith({ 3: "lift" });
      h.programState = programStateWith({
        workouts: [workoutDay("Pull — Lat Focus")],
        ...(raceWeek && { raceWeek }),
      });
      renderHome();
      const hero = document.querySelector<HTMLElement>("[data-hero]")!;
      expect(within(hero).getByText("Go easy")).toBeTruthy();
      expect(!!within(hero).queryByText("Go easier today")).toBe(offered);
    }
  );
});

describe("Home — the streak flame (Mob1 call 4)", () => {
  it("opens the streak's days, with the badges a tap away", async () => {
    pinClock(WEDNESDAY);
    h.streak = 4;
    renderHome();
    fireEvent.click(
      screen.getByRole("button", { name: "4-day streak, show the days" })
    );
    const page = await screen.findByRole("dialog", { name: "Your streak" });
    expect(
      within(page).getByRole("list", { name: "September 2026" })
    ).toBeInTheDocument();
    expect(
      within(page).getByRole("link", { name: /^See your badges/ })
    ).toHaveAttribute("href", "/user/u1?badges=all");
  });
});

describe("Home — the morning after a missed day", () => {
  beforeEach(() => {
    pinClock(WEDNESDAY);
    h.pickUp = { was: 3, will: 5 };
    h.profile = profileWith({ 1: "lift", 3: "lift", 5: "run" });
    h.programState = programStateWith({
      workouts: [workoutDay("Pull — Lat Focus")],
    });
  });

  it("keeps the streak's number, and says what today makes of it", async () => {
    renderHome();
    const row = screen.getByRole("button", {
      name: /^Keep your 3-\u2060day streak/,
    });
    expect(row).toHaveTextContent(/today to reach 5\sdays\./);
    // The week is said once more, small: the row has the card's figure.
    expect(screen.getByText("This week").parentElement).toHaveTextContent(
      /^This week\s*0 of \d sessions?$/
    );
    expect(weekPart("food")).toBeNull();
    expect(
      screen.getByRole("button", {
        name: "3-day streak, log today to keep it, show the days",
      })
    ).toBeInTheDocument();
    fireEvent.click(row);
    expect(
      await screen.findByRole("dialog", { name: "Your streak" })
    ).toBeInTheDocument();
  });

  it("offers the easier session under the name, once", () => {
    renderHome();
    const hero = document.querySelector<HTMLElement>("[data-hero]")!;
    fireEvent.click(
      within(hero).getByRole("button", { name: /^Go easier today/ })
    );
    expect(screen.getByTestId("location")).toHaveTextContent("easier");
  });

  it("is an ordinary day again once today has a session", () => {
    h.workouts = [
      {
        id: "w1",
        date: localDateString(WEDNESDAY),
        exercises: [],
      },
    ];
    renderHome();
    expect(document.querySelector("[data-home-moment]")).toBeNull();
    expect(weekPart("food")).toBe("No food logged yet");
  });
});

describe("Home — pull to refresh", () => {
  it("pulls down to refresh workouts, meals, water, claim map, home data, profile, and steps", () => {
    pinClock(WEDNESDAY);
    h.refreshProfile.mockClear();
    h.refreshWorkouts.mockClear();
    h.refreshMeals.mockClear();
    h.retryWater.mockClear();
    h.refreshClaimMap.mockClear();
    h.refreshHomeData.mockClear();
    h.refreshSteps.mockClear();
    Object.defineProperty(window, "scrollY", {
      value: 0,
      writable: true,
      configurable: true,
    });

    const { container } = renderHome();
    const indicator = container.querySelector("[data-pull-indicator]");
    expect(indicator).not.toBeNull();
    const shell = indicator!.parentElement!;

    fireEvent.touchStart(shell, { touches: [{ clientX: 180, clientY: 100 }] });
    fireEvent.touchMove(shell, { touches: [{ clientX: 180, clientY: 280 }] });
    fireEvent.touchEnd(shell, {
      changedTouches: [{ clientX: 180, clientY: 280 }],
    });

    expect(h.refreshWorkouts).toHaveBeenCalledTimes(1);
    expect(h.refreshMeals).toHaveBeenCalledTimes(1);
    expect(h.retryWater).toHaveBeenCalledTimes(1);
    expect(h.refreshClaimMap).toHaveBeenCalledTimes(1);
    expect(h.refreshHomeData).toHaveBeenCalledTimes(1);
    expect(h.refreshProfile).toHaveBeenCalledTimes(1);
    expect(h.refreshSteps).toHaveBeenCalledTimes(1);
  });
});
