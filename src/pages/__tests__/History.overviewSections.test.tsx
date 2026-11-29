/**
 * The Progress overview, in the order a person reads it (owner, 28
 * November 2026: "fewer, clearer sections"). The Performance hero; then
 * "This period", the range pill with the range's summary and its chart;
 * then Trends; then "Muscles and form", the muscles map, Fitness and form
 * and the load pattern; then Go deeper and Lifetime. Each is a heading on
 * the page with its cards or rows under it, not a card round a heading.
 *
 * History is rendered for real with its data hooks replaced, as
 * `History.trainingCards.test.tsx` does (its setup, copied).
 */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import { parseSavedRun, type SavedRun } from "@/lib/savedRuns";

const h = vi.hoisted(() => ({
  runs: [] as SavedRun[],
  workouts: [] as unknown[],
  loadCard: null as null | { runs: readonly { id: string }[] },
  weeklyKm: [] as (number | null | undefined)[],
  profile: {
    createdAt: "2025-06-01T00:00:00.000Z",
    primaryGoal: "general",
    experience: "intermediate",
    weeklyWorkoutsTarget: 3,
  },
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: { currentUser: null } }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/historyAnalytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/paywallAnalytics", () => ({ track: vi.fn() }));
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
/* The runs of the window asked for: today and the days before it, as
   `useRunningStats` reads them. */
vi.mock("@/hooks/useRunningStats", async () => {
  const dates = await import("@/lib/dateHelpers");
  return {
    useRunningStats: (days: number) => {
      const since = dates.localDateString(
        dates.rollingWindowStart(days, new Date())
      );
      return {
        weeklyData: [],
        runs: h.runs.filter((run) => run.day >= since),
        loading: false,
        failed: false,
        refresh: vi.fn(),
      };
    },
  };
});
vi.mock("@/hooks/useWorkouts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useWorkouts")>()),
  useWorkouts: () => ({ workouts: h.workouts, loading: false, failed: false }),
}));
vi.mock("@/hooks/useMeals", () => ({
  useMeals: () => ({
    meals: [],
    deletedMeals: [],
    hasMore: false,
    loading: false,
    error: null,
  }),
}));
vi.mock("@/hooks/useMealsInRange", () => ({
  useMealsInRange: () => ({ meals: [], loading: false }),
}));
vi.mock("@/hooks/useLifetimeRunStats", () => ({
  useLifetimeRunStats: () => ({
    runCount: h.runs.length,
    totalDistanceM: h.runs.reduce((sum, run) => sum + run.distance, 0),
    firstRun: null,
    races: [],
    dated: [],
    runs: h.runs,
    loading: false,
    failed: false,
  }),
}));
vi.mock("@/hooks/useLifetimeMealStats", () => ({
  useLifetimeMealStats: () => ({ mealCount: 3, daysLogged: 1 }),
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
  default: (props: { runs: readonly { id: string }[] }) => {
    h.loadCard = props;
    return <p>Fitness and form</p>;
  },
}));
vi.mock("@/components/analytics/RacePredictionsCard", () => ({
  default: (props: { recentWeeklyKm?: number | null }) => {
    h.weeklyKm.push(props.recentWeeklyKm);
    return <p>Race predictions</p>;
  },
}));

/* Trends draws only rows with data behind them (weight, food, a race
   time); its own suite draws those. Here it stands in with its heading,
   so the order is History's alone to get right. */
vi.mock("@/components/analytics/AnalyticsTrends", () => ({
  default: () => (
    <section aria-label="Trends">
      <h2>Trends</h2>
    </section>
  ),
}));

import History from "../History";

const dayKey = (daysAgo: number) =>
  localDateString(addLocalDays(new Date(), -daysAgo));

/** Twelve weeks of 10 km runs, four a week: 40 km a week every week. The
 *  four days of each week are spread so every seven days in a row hold
 *  four of them. */
function twelveWeeks(): SavedRun[] {
  const runs: SavedRun[] = [];
  for (let ago = 0; ago < 84; ago += 1) {
    if (![1, 3, 5, 6].includes(ago % 7)) continue;
    const day = dayKey(ago);
    const run = parseSavedRun(`run-${ago}`, {
      date: day,
      completedAt: new Date(`${day}T08:00:00`),
      startedAt: new Date(`${day}T07:10:00`),
      distance: 10_000,
      duration: 3000,
      avgPace: 300,
      activityType: "easy",
      isInvalid: false,
      savedAnyway: false,
      // A strap all the way: 40 minutes easy, 10 comfortably hard.
      heartRate: {
        averageBpm: 145,
        maxBpm: 170,
        coverage: 1,
        zoneSeconds: [0, 2400, 0, 600, 0],
        maxHr: 190,
      },
    });
    if (run) runs.push(run);
  }
  return runs;
}

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <History />
    </MemoryRouter>
  );
}

/** Lets the page's lazy chunks arrive and draw. */
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** Three weeks of bench and rows, three sessions a week. */
function liftWeeks() {
  const out: unknown[] = [];
  for (let ago = 1; ago < 21; ago += 2) {
    out.push({
      id: `w-${ago}`,
      date: dayKey(ago),
      exercises: [
        {
          exerciseId: "bench-press",
          exerciseName: "Bench Press",
          category: "chest",
          caloriesBurned: 0,
          sets: [1, 2, 3, 4].map(() => ({ reps: 8, weightKg: 60 })),
        },
        {
          exerciseId: "barbell-row",
          exerciseName: "Barbell Row",
          category: "back",
          caloriesBurned: 0,
          sets: [1, 2, 3].map(() => ({ reps: 10, weightKg: 50 })),
        },
      ],
      totalCalories: 0,
      durationMinutes: 50,
      notes: "",
    });
  }
  return out;
}

beforeEach(() => {
  h.runs = twelveWeeks();
  h.workouts = [];
  h.loadCard = null;
  h.weeklyKm = [];
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the Progress overview reads in sections", () => {
  it("puts its headings in reading order", async () => {
    h.workouts = liftWeeks();
    open("/history");
    await settle();
    await screen.findByText("Fitness and form");
    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((el) => el.textContent?.trim());
    expect(headings).toEqual([
      "Performance",
      "This period",
      "Trends",
      "Muscles and form",
      "Go deeper",
      "Lifetime",
    ]);
  });

  it("holds the range pill and the range's summary under This period", async () => {
    h.workouts = liftWeeks();
    open("/history");
    await settle();
    const period = screen.getByRole("region", { name: "This period" });
    expect(
      within(period).getByRole("radiogroup", { name: "Time range" })
    ).toBeInTheDocument();
    expect(
      within(period).getByRole("heading", { name: "Last 30 days", level: 3 })
    ).toBeInTheDocument();
  });

  it("holds the muscles map, Fitness and form and the load pattern under Muscles and form", async () => {
    h.workouts = liftWeeks();
    open("/history");
    await settle();
    await screen.findByText("Fitness and form");
    const group = screen.getByRole("region", { name: "Muscles and form" });
    expect(
      within(group).getByRole("region", { name: "Muscles trained" })
    ).toBeInTheDocument();
    expect(within(group).getByText("Fitness and form")).toBeInTheDocument();
    expect(
      within(group).getByText("Training load pattern")
    ).toBeInTheDocument();
    // The muscles card names itself; the page's heading names the group.
    expect(
      screen.queryByRole("heading", { name: "Muscles trained" })
    ).toBeNull();
  });
});
