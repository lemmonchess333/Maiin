/**
 * History's training cards after the 28 November audit and the owner's
 * decisions of that day (#3599).
 *
 * The training cards and the marathon range read the runner's own weeks,
 * never the range pill's subset (Appendices E and F; owner: keep the
 * cards, fix the bugs). The Running page's 80/20 card is the person's easy
 * and hard minutes, with no verdict. Sets per muscle counts one way, as
 * Train does, with no 0.5× toggle.
 *
 * Fitness and form read 84 days, twice fitness's 42-day time constant,
 * and History handed them only the runs of the range on the pill: the
 * same twelve weeks of training read form -1.9 on 3M and -10.1 on 1W. The
 * marathon range read "weekly km" from the range's usual bar, which is a
 * day on 1W and a month on 6M and 1Y: for one runner it read 3:31 to
 * 3:56 on 1W and disappeared on 6M.
 *
 * History is rendered for real with its data hooks replaced, as the other
 * History page tests do. `useRunningStats(days)` answers with the runs of
 * its own window, as the real hook reads them. The two cards are replaced
 * by what they are handed; the cards' own suites draw them.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addLocalDays,
  localDateString,
  rollingWindowStart,
} from "@/lib/dateHelpers";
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

const RANGES = ["1W", "1M", "3M", "6M", "1Y"];
const loadWindowStart = localDateString(rollingWindowStart(84, new Date()));

describe("the training cards read the runner's own 84 days", () => {
  it.each(RANGES)("Fitness and form gets the same runs on %s", async (r) => {
    open(`/history?range=${r}`);
    expect(await screen.findByText("Fitness and form")).toBeInTheDocument();
    await settle();
    const handed = (h.loadCard?.runs ?? []).map((run) => run.id).sort();
    const expected = h.runs
      .filter((run) => run.day >= loadWindowStart)
      .map((run) => run.id)
      .sort();
    expect(handed).toHaveLength(48);
    expect(handed).toEqual(expected);
  });
});

describe("the marathon range reads the last four weeks", () => {
  it.each(RANGES)("is given 40 km a week on %s", async (r) => {
    open(`/history?view=running&range=${r}`);
    expect(await screen.findByText("Race predictions")).toBeInTheDocument();
    expect(h.weeklyKm.length).toBeGreaterThan(0);
    for (const km of h.weeklyKm) expect(km).toBeCloseTo(40, 5);
  });
});

describe("the Running page's easy and hard minutes", () => {
  it.each(["1W", "1M"])(
    "shows the minutes, and no 80/20 verdict, on %s",
    async (r) => {
      open(`/history?view=running&range=${r}`);
      const card = await screen.findByRole("region", {
        name: "Easy and hard minutes",
      });
      // Each run in the range: 40 minutes easy and 10 comfortably hard.
      const since = localDateString(
        rollingWindowStart(r === "1W" ? 7 : 30, new Date())
      );
      const inRange = h.runs.filter((run) => run.day >= since).length;
      expect(card).toHaveTextContent(`Easy ${40 * inRange} min`);
      expect(card).toHaveTextContent(`Hard ${10 * inRange} min`);
      expect(screen.queryByText(/80\/20/)).not.toBeInTheDocument();
      expect(screen.queryByText(/On target|share is high|All easy/)).toBeNull();
    }
  );
});

describe("Sets per muscle counts one way", () => {
  it("offers no 0.5× count, so History and Train agree", async () => {
    h.workouts = liftWeeks();
    open("/history?view=lifting&range=1M");
    expect(
      await screen.findByRole("region", { name: "Sets per muscle" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("radiogroup", { name: "Synergist set counting" })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.5×/)).not.toBeInTheDocument();
  });
});
