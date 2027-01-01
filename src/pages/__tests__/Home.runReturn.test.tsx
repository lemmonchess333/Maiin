/**
 * The runner's return on Home: which welcome the `run-return` surface shows,
 * what its actions do, and that it never shows beside another of Home's
 * blocking surfaces.
 *
 * Who is greeted is `runReturn.test.ts`'s and `useTrainingReturn.test.tsx`'s;
 * here the assessment is handed in, and Home is rendered for real inside
 * the real surface coordinator, with its data hooks replaced as in
 * Home.dayAndWeek.test.tsx. The run hero and race sheet are real; the rest of
 * Home's sheets are stubs, the lift's drawn as a marker so the suite can
 * see which surface won. Dates come from the clock.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addLocalDays, localDateString, localWeekKey } from "@/lib/dateHelpers";
import { generateSchedule } from "@/lib/scheduleUtils";
import { DEFAULT_CONFIG } from "@/components/run/runConfigDefaults";
import {
  clearStoredRun,
  readStoredRunSummary,
  RUN_RESUME_SCHEMA_VERSION,
  writeStoredRun,
} from "@/lib/runResumeStorage";

const h = vi.hoisted(() => ({
  profile: null as any,
  programState: null as any,
  workouts: [] as Array<Record<string, unknown>>,
  runPending: null as "history" | "confirmation" | null,
  runReturn: { daysAway: null, dismissKey: null, offer: null } as {
    daysAway: number | null;
    dismissKey: string | null;
    offer: "easy-run" | "rebuild" | null;
  },
  recentLayoff: "none" as "none" | "gap" | "detrained",
  /** The recent runs the program hook read, and the reach the plan's
   *  weeks give (`raceLongRunReach`, stubbed: its own suite builds them). */
  recentRuns: null as null | unknown[],
  reach: null as null | { longestKm: number; raceKm: number; fullKm: number },
  reachRuns: undefined as unknown,
  /** Dismissal keys stored this test, for the two return surfaces. */
  dismissed: new Set<string>(),
  realignRacePlan: vi.fn(),
  dismissFellBehindPrompt: vi.fn(),
  setRaceEasy: vi.fn(),
  /** The goal-reached ask, a surface below the run return's. */
  goalOffer: null as null | Record<string, unknown>,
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
  }),
  useUid: () => "u1",
  useUidForStorageKey: () => "u1",
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: true, isInTrial: false, trialDaysLeft: 0 }),
  isCheckoutTrialEligible: () => false,
}));
vi.mock("@/hooks/useWorkouts", () => ({
  useWorkouts: () => ({
    workouts: h.workouts,
    getWorkoutsForDate: (date: string) =>
      h.workouts.filter((w) => w.date === date),
  }),
}));
vi.mock("@/hooks/useMeals", () => {
  const getDailyTotals = () => ({
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    mealCount: 0,
  });
  return {
    useMeals: () => ({
      meals: [],
      loading: false,
      error: null,
      getDailyTotals,
    }),
  };
});
vi.mock("@/hooks/useFirestore", () => ({ useWeeklyDayMap: () => new Map() }));
vi.mock("@/hooks/useHomeData", () => ({
  useHomeData: () => ({
    lastWeightInfo: null,
    weightTrend: null,
    weightSyncStatus: "idle",
    weightAnnouncement: "",
    postWorkoutNudge: null,
    loading: false,
  }),
}));
vi.mock("@/hooks/useLifetimeRunStats", () => ({
  useLifetimeRunStats: () => ({ runCount: 0, loading: false }),
}));
vi.mock("@/features/program/useHomeProgram", () => ({
  useHomeProgram: () => ({
    programState: h.programState,
    loading: false,
    recentLayoff: h.recentLayoff,
    recentRuns: h.recentRuns,
    controller: null,
    overrideRunDay: vi.fn(),
    markManualComplete: vi.fn(),
    skipRunDay: vi.fn(),
    skipWorkoutDay: vi.fn(),
    restoreRunDay: vi.fn(),
    restoreWorkoutDay: vi.fn(),
    moveRunDay: vi.fn(),
    dismissFellBehindPrompt: h.dismissFellBehindPrompt,
    realignRacePlan: h.realignRacePlan,
    setRaceEasy: h.setRaceEasy,
    easeBackIn: vi.fn(),
  }),
}));
vi.mock("@/features/program/raceWeeksAhead", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/features/program/raceWeeksAhead")
  >()),
  raceLongRunReach: (input: { recentRuns?: unknown }) => {
    h.reachRuns = input.recentRuns;
    return h.reach;
  },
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
      run: h.runReturn,
      runPending: h.runPending,
    }),
  };
});
vi.mock("@/hooks/useClaimMapForProgram", () => ({
  useClaimMapForProgram: () => ({
    claimMap: new Map(),
    unclaimedByDate: new Map(),
    runs: [],
    today: "",
    loading: false,
  }),
}));
vi.mock("@/features/streaks/useStreaks", () => ({
  useStreaks: () => ({
    currentStreak: 0,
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
    retry: vi.fn(),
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
/* The two return surfaces' dismissals, and the goal-reached ask's, are
   recorded; every other one-time surface on Home reads as already seen, so
   none of them takes the visit. */
vi.mock("@/hooks/useDismissOnce", () => ({
  useDismissOnce: (key: string) => {
    const tracked =
      key.startsWith("tropos-run-return:") ||
      key.startsWith("tropos-lift-return:") ||
      key.startsWith("tropos-goal-reached:");
    return {
      dismissed: tracked ? h.dismissed.has(key) : true,
      dismiss: () => h.dismissed.add(key),
    };
  },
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
    refresh: vi.fn(),
    primingShown: true,
    ready: true,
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
vi.mock("@/lib/lifecycleAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/speechUnlock", () => ({ unlockSpeech: vi.fn() }));

/* Display-only surfaces, stubbed. The lift's return draws a marker while
   it is the surface on show. */
vi.mock("@/components/program/LiftReturnSheet", () => ({
  default: ({ open, onClose }: { open: boolean; onClose: () => void }) =>
    open ? (
      <div role="dialog" aria-label="Lift welcome back">
        <button type="button" onClick={onClose}>
          Close the lift sheet
        </button>
      </div>
    ) : null,
}));
vi.mock("@/components/home/WeightLogSheet", () => ({ default: () => null }));
vi.mock("@/components/home/DayPeekCard", () => ({ default: () => null }));
vi.mock("@/components/home/GoalReachedSheet", () => ({
  default: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="Goal reached" /> : null,
}));
vi.mock("@/lib/goalWeightPlan", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/goalWeightPlan")>()),
  goalReachedOffer: () => h.goalOffer,
}));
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
vi.mock("@/components/home/TodayEnergy", () => ({ default: () => null }));
vi.mock("@/components/home/VerifyEmailBanner", () => ({ default: () => null }));
vi.mock("@/components/home/WeeklyReviewEntry", () => ({ default: () => null }));
vi.mock("@/components/home/ContextualTipBanner", () => ({
  default: () => null,
}));
vi.mock("@/components/home/TrackSectionView", () => ({
  default: ({ children }: any) => children,
}));

import Home from "../Home";
import { SurfaceCoordinatorProvider } from "@/components/SurfaceCoordinatorProvider";
import { RUN_RETURN } from "@/test/journeyScreens";
import {
  isDeficitStopUnsaid,
  markDeficitStopSaid,
  notePlanMoved,
} from "@/lib/deficitStopped";

/** A day n days before today, as a key. */
const daysAgo = (n: number) => localDateString(addLocalDays(new Date(), -n));

function LocationProbe() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname + location.search}
    </output>
  );
}

function homeTree() {
  return (
    <MemoryRouter initialEntries={["/"]}>
      <SurfaceCoordinatorProvider>
        <Home />
      </SurfaceCoordinatorProvider>
      <LocationProbe />
    </MemoryRouter>
  );
}

function renderHome() {
  return render(homeTree());
}

/** The coordinator picks after its settle window; the sheet is lazy. */
const findSheet = (name: string | RegExp) =>
  screen.findByRole("dialog", { name }, { timeout: 3000 });

const findRunHero = () =>
  screen.findByRole("region", { name: RUN_RETURN.region }, { timeout: 3000 });

/* Each week is the seven days setup saves. Home reads an empty one as its
   default week, whose lifts lead Home on their days, so the run's welcome
   would depend on the day these tests run. */
const freeRunner = () => ({
  uid: "u1",
  displayName: "Test",
  athleteType: "Runner",
  runMode: "freeform",
  weeklyWorkoutsTarget: 0,
  weekSchedule: generateSchedule(0, 0),
});
/** Lifts too, three days a week, and today is not one of them. */
const freeHybrid = () => {
  const lifts = [1, 3, 5].map((n) => addLocalDays(new Date(), n).getDay());
  return {
    ...freeRunner(),
    athleteType: "Hybrid",
    weeklyWorkoutsTarget: 3,
    weekSchedule: generateSchedule(0, 0).map((day) =>
      lifts.includes(day.day) ? { ...day, type: "lift" as const } : day
    ),
  };
};
const racePlan = () => ({
  uid: "u1",
  displayName: "Test",
  athleteType: "Runner",
  runMode: "race_prep",
  raceGoal: {
    distance: "half",
    targetDate: localDateString(addLocalDays(new Date(), 70)),
  },
  weeklyWorkoutsTarget: 0,
  weekSchedule: generateSchedule(0, 3),
});
const programState = (overrides: Record<string, unknown> = {}) => ({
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
});

beforeEach(() => {
  h.profile = freeRunner();
  h.programState = programState();
  h.workouts = [];
  h.runPending = null;
  h.runReturn = { daysAway: null, dismissKey: null, offer: null };
  h.recentLayoff = "none";
  h.recentRuns = [];
  h.reach = null;
  h.reachRuns = undefined;
  h.dismissed = new Set();
  h.realignRacePlan.mockReset();
  h.realignRacePlan.mockResolvedValue({
    status: "applied",
    timing: "healthy",
    totalWeeks: 10,
  });
  h.dismissFellBehindPrompt.mockReset();
  h.dismissFellBehindPrompt.mockResolvedValue({ status: "applied" });
  h.setRaceEasy.mockReset();
  h.setRaceEasy.mockResolvedValue({ status: "applied" });
  h.goalOffer = null;
});

afterEach(() => cleanup());

describe("Home — a free runner's welcome back", () => {
  beforeEach(() => {
    h.runReturn = {
      daysAway: 20,
      dismissKey: daysAgo(20),
      offer: "easy-run",
    };
  });

  it.each(["active", "paused", "finished"] as const)(
    "defers the easy-run offer while a free run is %s, without dismissing the return",
    async (phase) => {
      const now = Date.now();
      const run = {
        v: RUN_RESUME_SCHEMA_VERSION,
        config: { ...DEFAULT_CONFIG, activityType: "freerun" as const },
        startedAt: now - 120_000,
        accumulatedSeconds: phase === "active" ? 0 : 120,
        isRunning: phase === "active",
        points: [],
        lastWriteAt: now,
        phase,
        finish:
          phase === "finished"
            ? {
                finishedAt: now,
                distance: 400,
                elapsed: 120,
                splits: [],
                mileSplits: [],
                elevationGain: 0,
                routeQuality: null,
                workPortion: null,
              }
            : undefined,
      };
      expect(writeStoredRun("u1", run)).toBe(true);
      try {
        // Wait for a lower priority surface. An assertion before arbitration
        // would pass even if the competing sheet opened one render later.
        h.goalOffer = {
          storedDirection: "lose",
          goalWeightKg: 70,
          currentKg: 69,
        };
        const view = renderHome();
        await findSheet("Goal reached");
        expect(
          screen.queryByRole("region", { name: RUN_RETURN.region })
        ).toBeNull();
        expect(h.dismissed.has(`tropos-run-return:${daysAgo(20)}`)).toBe(false);
        expect(readStoredRunSummary("u1")?.phase).toBe(phase);
        view.unmount();
      } finally {
        clearStoredRun("u1");
      }
      h.goalOffer = null;
      renderHome();
      await findRunHero();
    }
  );

  it("keeps the run slot pending only until a first answer without an offer", () => {
    h.runPending = "history";
    h.runReturn = { daysAway: null, dismissKey: null, offer: null };
    const view = renderHome();
    const training = screen.getByRole("group", { name: "Today’s training" });
    expect(training.querySelector("[data-hero-pending]")).toBeInTheDocument();
    expect(within(training).queryByRole("button")).toBeNull();
    h.runPending = null;
    view.rerender(homeTree());
    expect(
      screen.getByRole("button", { name: "Start run" })
    ).toBeInTheDocument();
  });

  it("allows a cached gap to be confirmed after a slow first read", async () => {
    const welcome = h.runReturn;
    h.runReturn = { daysAway: null, dismissKey: null, offer: null };
    h.runPending = "history";
    vi.useFakeTimers();
    const view = renderHome();
    try {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1100);
      });
      h.runPending = "confirmation";
      view.rerender(homeTree());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(screen.queryByRole("button", { name: "Start run" })).toBeNull();
      expect(
        screen.queryByRole("region", { name: RUN_RETURN.region })
      ).toBeNull();
    } finally {
      vi.useRealTimers();
    }
    h.runPending = null;
    h.runReturn = welcome;
    view.rerender(homeTree());
    expect(await findRunHero()).toBeInTheDocument();
  });

  it("keeps the ordinary Start button in place after a slow history read", async () => {
    vi.useFakeTimers();
    try {
      const welcome = h.runReturn;
      h.runReturn = { daysAway: null, dismissKey: null, offer: null };
      h.runPending = "history";
      const view = renderHome();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1500);
      });
      const start = screen.getByRole("button", { name: "Start run" });
      h.runPending = null;
      h.runReturn = welcome;
      view.rerender(homeTree());
      await act(async () => {
        await vi.advanceTimersByTimeAsync(500);
      });
      expect(screen.getByRole("button", { name: "Start run" })).toBe(start);
      expect(h.dismissed.has("tropos-run-return:" + daysAgo(20))).toBe(false);
      // The late answer is useful on the next visit, without a reload.
      const visibility = vi.spyOn(document, "visibilityState", "get");
      try {
        visibility.mockReturnValue("hidden");
        fireEvent(document, new Event("visibilitychange"));
        visibility.mockReturnValue("visible");
        fireEvent(document, new Event("visibilitychange"));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(500);
        });
        vi.useRealTimers();
        expect(await findRunHero()).toBeInTheDocument();
      } finally {
        visibility.mockRestore();
      }
      view.unmount();
    } finally {
      vi.useRealTimers();
    }
  });

  it("withdraws an already visible welcome as soon as a resumable run arrives", async () => {
    const view = renderHome();
    await findRunHero();
    const startedAt = Date.now() - 60_000;
    try {
      expect(
        writeStoredRun("u1", {
          v: RUN_RESUME_SCHEMA_VERSION,
          config: { ...DEFAULT_CONFIG, activityType: "freerun" },
          startedAt,
          accumulatedSeconds: 60,
          isRunning: false,
          points: [],
          phase: "paused",
          lastWriteAt: Date.now(),
        })
      ).toBe(true);
      h.runPending = "history";
      fireEvent.focus(window);
      await waitFor(() =>
        expect(
          screen.queryByRole("region", { name: RUN_RETURN.region })
        ).toBeNull()
      );
      expect(
        screen.queryByRole("button", { name: RUN_RETURN.easyRun })
      ).toBeNull();
      expect(
        screen.getByRole("button", { name: /Resume/i })
      ).toBeInTheDocument();
      expect(h.dismissed.has("tropos-run-return:" + daysAgo(20))).toBe(false);
      expect(readStoredRunSummary("u1")?.phase).toBe("paused");
    } finally {
      view.unmount();
      clearStoredRun("u1");
    }
  });

  describe("with the welcome up, coming back to the app", () => {
    /** Leaves the app and comes back, which starts a new visit: the
     *  coordinator picks its surface again. */
    function comeBack() {
      const visibility = vi.spyOn(document, "visibilityState", "get");
      visibility.mockReturnValue("hidden");
      fireEvent(document, new Event("visibilitychange"));
      visibility.mockReturnValue("visible");
      fireEvent(document, new Event("visibilitychange"));
      visibility.mockRestore();
    }
    const training = () =>
      screen.getByRole("group", { name: "Today’s training" });
    /** Past the coordinator's settle window. */
    const picked = () =>
      act(() => new Promise((resolve) => setTimeout(resolve, 600)));

    it("leaves it drawn while the coordinator picks", async () => {
      renderHome();
      const hero = await findRunHero();
      comeBack();
      expect(screen.getByRole("region", { name: RUN_RETURN.region })).toBe(
        hero
      );
      expect(training().querySelector("[data-hero-pending]")).toBeNull();
      await picked();
      expect(screen.getByRole("region", { name: RUN_RETURN.region })).toBe(
        hero
      );
    });

    it("takes Not now before the pick is made", async () => {
      renderHome();
      await findRunHero();
      comeBack();
      fireEvent.click(screen.getByRole("button", { name: RUN_RETURN.notNow }));
      await picked();
      expect(
        screen.getByRole("button", { name: "Start run" })
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("region", { name: RUN_RETURN.region })
      ).toBeNull();
    });

    it("gives way to a surface that comes first on the new visit", async () => {
      const view = renderHome();
      await findRunHero();
      h.profile = freeHybrid();
      h.workouts = [
        { id: "w1", date: daysAgo(30), exercises: [{ sets: [{}] }] },
      ];
      comeBack();
      view.rerender(homeTree());
      await findSheet("Lift welcome back");
      expect(
        screen.queryByRole("region", { name: RUN_RETURN.region })
      ).toBeNull();
      expect(training().querySelector("[data-hero-pending]")).toBeNull();
    });
  });

  it("starts the easy run on the Run page, and settles the absence", async () => {
    renderHome();
    const training = screen.getByRole("group", { name: "Today’s training" });
    // While the coordinator picks, don't flash a different photo and start
    // button in the same place the welcome is about to occupy.
    expect(training.querySelector("[data-hero-pending]")).toBeInTheDocument();
    expect(within(training).queryByRole("button")).toBeNull();
    const hero = await findRunHero();
    expect(training).toContainElement(hero);
    expect(training.querySelectorAll("[data-hero]")).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      within(hero).getByRole("heading", { name: "Welcome back, Test" })
    ).toBeInTheDocument();
    expect(hero).toHaveTextContent("20 min · Conversational pace");
    expect(
      within(training)
        .getAllByRole("button")
        .map((b) => b.textContent)
    ).toEqual(["Start easy run", "Not now"]);
    fireEvent.click(
      within(hero).getByRole("button", { name: RUN_RETURN.easyRun })
    );
    // Home's run card starts a run the same way: the template, and the
    // start that begins it as the page opens.
    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).toBe(
        "/run?template=easy_20&start=1"
      )
    );
    expect(h.dismissed.has(`tropos-run-return:${daysAgo(20)}`)).toBe(true);
  });

  it("starts the plan's own next session, as its day's run (E2)", async () => {
    const weekKey = localWeekKey(new Date());
    h.profile = { ...freeRunner(), runMode: "starter" };
    h.programState = programState({
      runPlan: { mode: "starter", stage: 2, stageWeekKey: weekKey },
      runDays: [
        {
          id: "today-run",
          dayIndex: new Date().getDay(),
          date: daysAgo(0),
          weekKey,
          templateId: "run_walk_2",
          type: "easy",
          completed: false,
          status: "planned",
        },
      ],
    });
    renderHome();
    await findRunHero();
    fireEvent.click(screen.getByRole("button", { name: RUN_RETURN.session }));
    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).toBe(
        "/run?template=run_walk_2&scheduledRunId=today-run&start=1"
      )
    );
  });

  it.each(["stopped", "ill", "sore", "cold"] as const)(
    "does not offer a comeback over a %s pause",
    async (kind) => {
      h.programState = programState({
        runPlan: {
          mode: "starter",
          pause: {
            kind,
            since: daysAgo(19),
            askedWeek: localWeekKey(new Date()),
          },
        },
      });
      h.goalOffer = {
        storedDirection: "lose",
        goalWeightKg: 70,
        currentKg: 69,
      };
      renderHome();
      await findSheet("Goal reached");
      expect(
        screen.queryByRole("region", { name: RUN_RETURN.region })
      ).not.toBeInTheDocument();
      expect(h.dismissed.has(`tropos-run-return:${daysAgo(20)}`)).toBe(false);
    }
  );

  it("Not now starts nothing and settles the absence", async () => {
    renderHome();
    await findRunHero();
    fireEvent.click(screen.getByRole("button", { name: RUN_RETURN.notNow }));
    await waitFor(() =>
      expect(h.dismissed.has(`tropos-run-return:${daysAgo(20)}`)).toBe(true)
    );
    expect(screen.getByTestId("location").textContent).toBe("/");
    expect(
      screen.queryByRole("region", { name: RUN_RETURN.region })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Start run" })
    ).toBeInTheDocument();
  });

  it("is not shown again for an absence already settled", async () => {
    h.dismissed.add(`tropos-run-return:${daysAgo(20)}`);
    // A surface below the run return's is owed too, so the visit has
    // something to show: it can win only if the settled run return stands
    // aside, and the silence about running is measured against a sheet
    // that did open rather than a coordinator that had not picked yet.
    h.goalOffer = { storedDirection: "lose", goalWeightKg: 70, currentKg: 69 };
    renderHome();
    await findSheet("Goal reached");
    expect(
      screen.queryByRole("region", { name: RUN_RETURN.region })
    ).not.toBeInTheDocument();
  });
});

describe("Home — a race plan's welcome back", () => {
  beforeEach(() => {
    h.profile = racePlan();
    h.runReturn = { daysAway: 25, dismissKey: daysAgo(25), offer: "rebuild" };
  });

  it("opens the fell-behind sheet in its welcome-back register", async () => {
    renderHome();
    await findSheet("Welcome back");
    expect(
      screen.getByText(/It’s been a while between runs/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/ of .* runs \(/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Rebuild my plan/i }));
    await waitFor(() =>
      expect(h.dismissed.has(`tropos-run-return:${daysAgo(25)}`)).toBe(true)
    );
    expect(h.realignRacePlan).toHaveBeenCalledTimes(1);
    // No weekly prompt was set, so there is none to clear.
    expect(h.dismissFellBehindPrompt).not.toHaveBeenCalled();
  });

  it("keeps the sheet open when the rebuild didn't land", async () => {
    h.realignRacePlan.mockResolvedValue({ status: "failed" });
    renderHome();
    await findSheet("Welcome back");
    fireEvent.click(screen.getByRole("button", { name: /Rebuild my plan/i }));
    await waitFor(() => expect(h.realignRacePlan).toHaveBeenCalled());
    // The retry is offered again once the attempt has settled.
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Rebuild my plan/i })
      ).not.toBeDisabled()
    );
    expect(h.dismissed.size).toBe(0);
  });

  it("My race moved goes to the run plan, settling the absence", async () => {
    renderHome();
    await findSheet("Welcome back");
    fireEvent.click(screen.getByRole("button", { name: /My race moved/i }));
    await waitFor(() =>
      expect(screen.getByTestId("location").textContent).toBe(
        "/settings/run-plan"
      )
    );
    expect(h.dismissed.has(`tropos-run-return:${daysAgo(25)}`)).toBe(true);
    expect(h.dismissFellBehindPrompt).not.toHaveBeenCalled();
  });
});

describe("Home — a race the plan can't build up to in time", () => {
  /* Run15 (deep dive D11). The reach itself is `raceLongRunReach`'s suite
     and its words `FellBehindSheet`'s; here, that Home hands the sheet the
     runs it read. */
  beforeEach(() => {
    h.profile = racePlan();
    h.runReturn = { daysAway: 25, dismissKey: daysAgo(25), offer: "rebuild" };
    h.recentRuns = [];
  });

  it("says how far each is and leads with moving the race", async () => {
    h.reach = { longestKm: 12, raceKm: 21.1, fullKm: 20 };
    renderHome();
    await findSheet("Welcome back");
    expect(h.reachRuns).toBe(h.recentRuns);
    expect(
      screen.getByText(
        /By race day your long run gets to 12 km\. A half marathon is 21\.1 km\./
      )
    ).toBeInTheDocument();
    const names = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    const move = names.findIndex((n) => /Move my race/.test(n));
    expect(move).toBeGreaterThanOrEqual(0);
    expect(names.findIndex((n) => /Rebuild my plan/.test(n))).toBe(move + 1);
  });
});

describe("Home — one welcome back at a time", () => {
  it("stands down for the weekly check's sheet, which settles it", async () => {
    h.profile = racePlan();
    h.recentLayoff = "detrained";
    h.programState = programState({
      pendingFellBehindPrompt: {
        weekKey: localWeekKey(addLocalDays(new Date(), -7)),
        completedRatio: 0,
        realRunCount: 0,
        weeklyTarget: 3,
      },
    });
    h.runReturn = { daysAway: 25, dismissKey: daysAgo(25), offer: "rebuild" };
    renderHome();
    await findSheet("Welcome back");
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Not now/i }));
    // It was the weekly check's sheet: its Not now clears the server flag.
    await waitFor(() => expect(h.dismissFellBehindPrompt).toHaveBeenCalled());
    await waitFor(() =>
      expect(h.dismissed.has(`tropos-run-return:${daysAgo(25)}`)).toBe(true)
    );
  });

  it("lets the lift's return go first, and greets the running next visit", async () => {
    h.profile = freeHybrid();
    h.workouts = [{ id: "w1", date: daysAgo(30), exercises: [{ sets: [{}] }] }];
    h.runReturn = {
      daysAway: 30,
      dismissKey: daysAgo(30),
      offer: "easy-run",
    };
    renderHome();
    await findSheet("Lift welcome back");
    expect(
      screen.queryByRole("region", { name: RUN_RETURN.region })
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Close the lift sheet" })
    );
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Lift welcome back" })
      ).not.toBeInTheDocument()
    );

    // A different winner spent this visit's budget. The ordinary run is
    // now available without waiting for a second pick that won't happen.
    expect(
      screen.getByRole("button", { name: "Start run" })
    ).toBeInTheDocument();

    // One welcome per visit: the run's waits for the app to come
    // back to the foreground, a new visit.
    document.dispatchEvent(new Event("visibilitychange"));
    await findRunHero();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Home — a loss ended by a weigh-in", () => {
  const maintaining = () => ({
    ...freeRunner(),
    weightKg: 48,
    program: { goal: "recomp" },
  });
  beforeEach(() => {
    h.goalOffer = { storedDirection: "lose", goalWeightKg: 48, currentKg: 48 };
    notePlanMoved("u1", "recomp");
  });
  afterEach(() => markDeficitStopSaid("u1"));

  it("says so once, ahead of the goal question", async () => {
    h.profile = maintaining();
    const { unmount } = renderHome();
    await findSheet("Your plan is now at maintenance");
    expect(screen.queryByRole("dialog", { name: "Goal reached" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await waitFor(() => expect(isDeficitStopUnsaid("u1")).toBe(false));
    unmount();

    renderHome();
    await findSheet("Goal reached");
    expect(
      screen.queryByRole("dialog", { name: "Your plan is now at maintenance" })
    ).toBeNull();
  });

  it("waits until the app has read the new plan", async () => {
    // Said over the old plan it would quote the target it had just ended.
    h.profile = { ...maintaining(), program: { goal: "cut" } };
    renderHome();
    await findSheet("Goal reached");
    expect(
      screen.queryByRole("dialog", { name: "Your plan is now at maintenance" })
    ).toBeNull();
    expect(isDeficitStopUnsaid("u1")).toBe(true);
  });
});

/** D3: the flag is Monday's, about the week just ended. */
describe("Home — an old fell-behind flag", () => {
  const flagged = (weeksAgo: number) =>
    programState({
      pendingFellBehindPrompt: {
        weekKey: localWeekKey(addLocalDays(new Date(), -7 * weeksAgo)),
        completedRatio: 0.25,
        realRunCount: 1,
        weeklyTarget: 4,
      },
    });

  it("draws nothing for a week three weeks ago", async () => {
    h.profile = racePlan();
    h.programState = flagged(3);
    // A surface below it is owed too: it shows, so the visit had its say.
    h.goalOffer = { storedDirection: "lose", goalWeightKg: 70, currentKg: 69 };
    renderHome();
    await findSheet("Goal reached");
    expect(
      screen.queryByRole("dialog", { name: /Last week didn’t go to plan/ })
    ).not.toBeInTheDocument();
  });

  it("opens for the week just ended", async () => {
    h.profile = racePlan();
    h.programState = flagged(1);
    renderHome();
    await findSheet(/Last week didn’t go to plan/);
    expect(screen.getByText(/1 of 4 runs/)).toBeInTheDocument();
  });
});

/** D3: back from two weeks off with the race inside its taper. */
describe("Home — a race with no week left to build in", () => {
  it("asks about illness, saves an easy race and says so", async () => {
    h.profile = {
      ...racePlan(),
      raceGoal: { distance: "half", targetDate: daysAgo(-9) },
    };
    h.programState = programState({
      runPlan: { mode: "race_prep", raceGoal: h.profile.raceGoal },
    });
    h.recentRuns = [16, 18, 20].map((n) => ({
      date: daysAgo(n),
      distance: 8000,
      duration: 2880,
    }));
    h.runReturn = {
      daysAway: 16,
      dismissKey: `${daysAgo(16)}:race`,
      offer: "rebuild",
    };
    renderHome();
    await findSheet("Your race is in 9 days");
    fireEvent.click(screen.getByRole("button", { name: "No" }));
    fireEvent.click(await screen.findByRole("button", { name: "Run it easy" }));
    await waitFor(() => expect(h.setRaceEasy).toHaveBeenCalledWith(true));
    await waitFor(() =>
      expect(h.dismissed.has(`tropos-run-return:${daysAgo(16)}:race`)).toBe(
        true
      )
    );
    expect(h.realignRacePlan).not.toHaveBeenCalled();
  });
});
