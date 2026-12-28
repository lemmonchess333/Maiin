/**
 * Progress read-error states: a read that failed says so where its figures
 * would be, with a way to try it again, rather than impersonating an empty
 * history or a day-one account.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";

const h = vi.hoisted(() => ({
  workouts: [] as unknown[],
  runs: [] as unknown[],
  runsLoading: false,
  runsFailed: false,
  refreshRuns: vi.fn(),
  weightFailed: false,
  refreshWeight: vi.fn(),
  workoutsFailed: false,
  refreshWorkouts: vi.fn(),
  mealsError: null as string | null,
  refreshMeals: vi.fn(),
  rangeMealsFailed: false,
  retryRangeMeals: vi.fn(),
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/historyAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/paywallAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({
    user: { uid: "u1", displayName: "Test" },
    profile: {
      createdAt: "2025-06-01T00:00:00.000Z",
      primaryGoal: "general",
      experience: "intermediate",
      weeklyWorkoutsTarget: 3,
    },
    updateProfile: vi.fn(),
  }),
  useUid: () => "u1",
  useUidForStorageKey: () => "u1",
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: true, isInTrial: false, trialDaysLeft: 0 }),
  isCheckoutTrialEligible: () => false,
}));
vi.mock("@/hooks/useRunningStats", () => ({
  useRunningStats: () => ({
    weeklyData: [],
    runs: h.runs,
    loading: h.runsLoading,
    failed: h.runsFailed,
    refresh: h.refreshRuns,
  }),
}));
vi.mock("@/hooks/useWorkouts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useWorkouts")>()),
  useWorkouts: () => ({
    workouts: h.workouts,
    loading: false,
    failed: h.workoutsFailed,
    refresh: h.refreshWorkouts,
  }),
}));
vi.mock("@/hooks/useMeals", () => ({
  useMeals: () => ({
    meals: [],
    deletedMeals: [],
    hasMore: false,
    loading: false,
    error: h.mealsError,
    refresh: h.refreshMeals,
  }),
}));
vi.mock("@/hooks/useMealsInRange", () => ({
  useMealsInRange: () => ({
    meals: [],
    loading: false,
    failed: h.rangeMealsFailed,
    retry: h.retryRangeMeals,
  }),
}));
vi.mock("@/hooks/useLifetimeRunStats", () => ({
  useLifetimeRunStats: () => ({
    runCount: 0,
    totalDistanceM: 0,
    firstRun: null,
    races: [],
    dated: [],
    runs: [],
    loading: false,
    failed: false,
    refresh: vi.fn(),
  }),
}));
vi.mock("@/hooks/useLifetimeMealStats", () => ({
  useLifetimeMealStats: () => ({ mealCount: 0, daysLogged: 0 }),
}));
vi.mock("@/hooks/useWeekPulse", () => ({ useWeekPulse: () => null }));
vi.mock("@/hooks/useEffectiveTargets", () => ({
  useEffectiveTargets: () => ({
    finalTarget: 2400,
    protein: 150,
    carbs: 280,
    fat: 75,
    learnedMaintenance: null,
  }),
}));
vi.mock("@/hooks/useDailyTargetsInRange", () => ({
  useDailyTargetsInRange: () => ({ targets: new Map(), loading: false }),
}));
vi.mock("@/hooks/useBodyweightTrend", () => ({
  useBodyweightTrend: () => ({
    entries: [],
    points: [],
    loading: false,
    failed: h.weightFailed,
    refresh: h.refreshWeight,
  }),
}));
vi.mock("@/hooks/useWeeklyReview", () => ({
  useReviewEligibility: () => ({ eligibility: "ineligible" }),
}));
vi.mock("@/hooks/usePerformance", () => ({
  usePerformanceWeeks: () => ({
    weeks: [],
    currentWeek: null,
    previousWeek: null,
    docsAvailable: 0,
    loading: false,
    failed: false,
    refresh: vi.fn(),
  }),
}));
vi.mock("@/components/analytics/HybridLoadCard", () => ({
  default: () => <p>Fitness and form</p>,
}));
vi.mock("@/components/analytics/RacePredictionsCard", () => ({
  default: () => <p>Race predictions</p>,
}));

import History from "../History";

const page = (path: string) => (
  <MemoryRouter initialEntries={[path]}>
    <History />
  </MemoryRouter>
);
const open = (path: string) => render(page(path));

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("Progress read-error states", () => {
  beforeEach(() => {
    h.workouts = [];
    h.runs = [];
    h.runsLoading = false;
    h.runsFailed = false;
    h.weightFailed = false;
    h.refreshRuns.mockClear();
    h.refreshWeight.mockClear();
    h.workoutsFailed = false;
    h.mealsError = null;
    h.rangeMealsFailed = false;
    h.refreshWorkouts.mockClear();
    h.refreshMeals.mockClear();
    h.retryRangeMeals.mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it("shows an actionable workouts error instead of the empty lifting CTA", async () => {
    h.workoutsFailed = true;
    open("/history?view=lifting");
    await settle();

    expect(
      screen.getByText(/Couldn’t load your workouts/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Log a workout to see your lifting analytics here/i)
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(h.refreshWorkouts).toHaveBeenCalledTimes(1);
  });

  it("shows an actionable food diary error instead of the empty nutrition CTA", async () => {
    h.rangeMealsFailed = true;
    open("/history?view=food");
    await settle();

    expect(
      screen.getByText(/Couldn’t load your food diary/i)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Log meals to see your nutrition analytics here/i)
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(h.refreshMeals).toHaveBeenCalledTimes(1);
    expect(h.retryRangeMeals).toHaveBeenCalledTimes(1);
  });

  it("shows an actionable weigh-ins error instead of asking for a first weigh-in", async () => {
    h.weightFailed = true;
    open("/history?view=body");
    await settle();

    expect(
      await screen.findByText(/Couldn’t load your weigh-ins/i)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(h.refreshWeight).toHaveBeenCalledTimes(1);
  });

  it("surfaces a failed workout read on the overview instead of showing day-one empty state", async () => {
    h.workoutsFailed = true;
    open("/history");
    await settle();

    expect(screen.queryByText("Your first week starts here")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Try again to load your workouts" })
    );
    expect(h.refreshWorkouts).toHaveBeenCalledTimes(1);
  });
});

/* A list that didn't load is empty, and an empty list was read as nothing
   run: "0 km run", and a count of lifts called sessions, in "This period"
   and again in Lifetime (owner, 26 December 2026, §14bb). */
describe("Progress when the runs didn't load", () => {
  const weeks = (from: number, to: number, kg: number) =>
    Array.from({ length: from - to + 1 }, (_, i) => from - i)
      .filter((ago) => ago % 2 === 1)
      .map((ago) => ({
        id: `w-${ago}`,
        date: localDateString(addLocalDays(new Date(), -ago)),
        exercises: ["Bench Press", "Barbell Row"].map((exerciseName) => ({
          exerciseId: "",
          exerciseName,
          category: "chest",
          caloriesBurned: 0,
          sets: [1, 2, 3].map(() => ({ reps: 8, weightKg: kg })),
        })),
        totalCalories: 0,
        durationMinutes: 40,
        notes: "",
      }));

  beforeEach(() => {
    h.workoutsFailed = false;
    h.workouts = [...weeks(55, 29, 60), ...weeks(27, 1, 65)];
    h.runs = [];
    h.runsLoading = false;
    h.runsFailed = true;
    h.refreshRuns.mockClear();
  });
  afterEach(cleanup);

  const period = () => screen.getByRole("region", { name: "This period" });

  it("says only what the lifts show, with dashes for the rest", async () => {
    open("/history");
    await settle();

    expect(document.querySelector("[data-story] h2")).toHaveTextContent(
      "You’re getting stronger this month"
    );
    const [sessions, lifted, run] = within(period())
      .getAllByRole("radiogroup")
      .slice(-1)
      .flatMap((group) => within(group).getAllByRole("radio"));
    expect(sessions).toHaveTextContent("–");
    expect(run).toHaveTextContent("–");
    expect(run).not.toHaveTextContent("0");
    expect(lifted).toBeChecked();
    expect(
      within(period()).getByText(/need your runs, which couldn’t load/)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Your runs couldn’t load, so some days you trained/)
    ).toBeInTheDocument();
  });

  it("offers one Try again, on the runs' own row, and leaves the rest alone", async () => {
    open("/history");
    await settle();

    fireEvent.click(
      screen.getByRole("button", { name: "Try again to load your runs" })
    );
    // The range's runs and the training load's.
    expect(h.refreshRuns).toHaveBeenCalledTimes(2);
    expect(
      screen.queryAllByRole("button", { name: /^Try again/ })
    ).toHaveLength(1);
    expect(
      screen.queryByRole("button", { name: "Fitness and form" })
    ).toBeNull();
  });

  it("does not turn into a story about both while the runs are asked again", async () => {
    const view = open("/history");
    await settle();
    // Asked again: no rows yet, and no failure either.
    h.runsLoading = true;
    h.runsFailed = false;
    view.rerender(page("/history"));
    expect(document.querySelector("[data-story] h2")).toHaveTextContent(
      "You’re getting stronger this month"
    );
    expect(screen.queryByRole("button", { name: /^Try again/ })).toBeNull();
  });
});
