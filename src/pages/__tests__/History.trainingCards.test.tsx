/**
 * History's training cards after the 28 November audit and the owner's
 * decisions of that day (#3599).
 *
 * The training cards and the marathon range read the runner's own weeks,
 * never the range pill's subset (Appendices E and F; owner: keep the
 * cards, fix the bugs). The Running page's 80/20 card is the person's easy
 * and hard minutes, with no verdict. The muscles each week count one way,
 * as Train does, with no 0.5× toggle.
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
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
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
  /** The one-shot read of every run is still out. */
  lifetimeLoading: false,
  /** Hand the page the window's totals too, as the real hook does. The
   *  older tests here read cards that take the runs themselves. */
  windowTotals: false,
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
      const runs = h.runs.filter((run) => run.day >= since);
      return {
        weeklyData: h.windowTotals
          ? [
              {
                week: since,
                runCount: runs.length,
                totalDistance:
                  runs.reduce((km, run) => km + run.distance, 0) / 1000,
                avgPace: 300,
              },
            ]
          : [],
        runs,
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
/* Until it answers the hook holds nothing, as the real one does. */
vi.mock("@/hooks/useLifetimeRunStats", () => ({
  useLifetimeRunStats: () => {
    const runs = h.lifetimeLoading ? [] : h.runs;
    return {
      runCount: runs.length,
      totalDistanceM: runs.reduce((sum, run) => sum + run.distance, 0),
      firstRun: null,
      races: [],
      dated: [],
      runs,
      loading: h.lifetimeLoading,
      failed: false,
    };
  },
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
  h.lifetimeLoading = false;
  h.windowTotals = false;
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
    fireEvent.click(
      await screen.findByRole("button", { name: "Fitness and form" })
    );
    await waitFor(() => expect(h.loadCard).not.toBeNull());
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

describe("the muscles each week count one way", () => {
  it("offers no 0.5× count, so History and Train agree", async () => {
    h.workouts = liftWeeks();
    open("/history?view=lifting&range=1M");
    expect(
      await screen.findByRole("region", { name: "Muscles each week" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("radiogroup", { name: "Synergist set counting" })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.5×/)).not.toBeInTheDocument();
  });
});

/* The range before, and the runner's first run, come from the read of
   every run, which lands after the range's own. What they fill used to
   land with it: the sentence under a card's title and the weekly
   average's key under its chart, each pushing the rest of the page down.
   While that read is out their lines are held. */
describe("while every run is still being read", () => {
  const page = (path: string) => (
    <MemoryRouter initialEntries={[path]}>
      <History />
    </MemoryRouter>
  );
  const profile = h.profile;
  beforeEach(() => {
    h.windowTotals = true;
  });
  afterEach(() => {
    h.profile = profile;
  });

  it("the Distance card holds its sentence and its average, then says them in place", async () => {
    h.lifetimeLoading = true;
    const view = render(page("/history?view=running&range=1M"));
    const key = await screen.findByTestId("average-pending");
    expect(key).toHaveTextContent("Weekly average");
    const held = screen.getByTestId("chart-reading-pending");
    // A sentence of the kind that is coming, to size the line. Not said.
    expect(held).toHaveTextContent(
      /^You ran .+ more than the 30 days before\.$/
    );
    expect(held.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByTestId("chart-reading")).toBeNull();

    h.lifetimeLoading = false;
    view.rerender(page("/history?view=running&range=1M"));
    await settle();
    expect(screen.queryByTestId("average-pending")).toBeNull();
    expect(screen.queryByTestId("chart-reading-pending")).toBeNull();
    // Twelve even weeks: the same distance as the 30 days before.
    expect(screen.getByTestId("chart-reading")).toHaveTextContent(
      /^You ran .+ the 30 days before\.$/
    );
    expect(screen.getByText("Weekly average")).toBeInTheDocument();
    expect(screen.getByTestId("weekly-average")).toBeInTheDocument();
  });

  it("the overview's range card holds its sentence where the compared-with line would flash", async () => {
    h.lifetimeLoading = true;
    const view = render(page("/history?range=1M"));
    const held = await screen.findByTestId("chart-reading-pending");
    expect(held).toHaveTextContent(
      /^You trained \d+ more sessions than the 30 days before\.$/
    );
    expect(screen.queryByText("Compared with the 30 days before")).toBeNull();

    h.lifetimeLoading = false;
    view.rerender(page("/history?range=1M"));
    await settle();
    expect(screen.queryByTestId("chart-reading-pending")).toBeNull();
    expect(screen.getByTestId("chart-reading")).toHaveTextContent(
      /the 30 days before\.$/
    );
  });

  it("holds nothing for an account younger than the range, which has its own line", async () => {
    // Joined 10 days ago: the line says when it starts comparing, and
    // that needs no read.
    h.profile = {
      ...h.profile,
      // As Firestore hands a timestamp over.
      createdAt: {
        toMillis: () => addLocalDays(new Date(), -10).getTime(),
      } as unknown as string,
    };
    h.runs = h.runs.filter((run) => run.day >= dayKey(9));
    h.lifetimeLoading = true;
    render(page("/history?range=1M"));
    const line = await screen.findByTestId("chart-reading");
    expect(line).toHaveTextContent(
      /^From .+, this compares with the 30 days before\.$/
    );
    expect(screen.queryByTestId("chart-reading-pending")).toBeNull();
  });
});
