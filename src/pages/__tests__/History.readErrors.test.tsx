/**
 * Progress read-error states: a failed workout or food read renders an
 * actionable error card with a retry button rather than impersonating an
 * empty history or day-one account.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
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
    runs: [],
    loading: false,
    failed: false,
    refresh: vi.fn(),
  }),
}));
vi.mock("@/hooks/useWorkouts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useWorkouts")>()),
  useWorkouts: () => ({
    workouts: [],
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
  useBodyweightTrend: () => ({ entries: [], points: [], loading: false }),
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
vi.mock("@/components/analytics/AnalyticsTrends", () => ({
  default: () => <section aria-label="Trends" />,
}));

import History from "../History";

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <History />
    </MemoryRouter>
  );
}

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("Progress read-error states", () => {
  beforeEach(() => {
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

  it("surfaces a failed workout read on the overview instead of showing day-one empty state", async () => {
    h.workoutsFailed = true;
    open("/history");
    await settle();

    expect(
      screen.getByText(/Couldn’t load your workouts/i)
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(h.refreshWorkouts).toHaveBeenCalledTimes(1);
  });
});
