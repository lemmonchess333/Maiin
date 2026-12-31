/**
 * The Progress overview, in the order a person reads it: one story about
 * them with its picture, the four rows into its pages, the story's own
 * numbers, then the last seven days, then "This period", the range pill
 * with the range's summary and its chart, and Lifetime. Each is a heading
 * on the page with its cards or rows under it, not a card round a heading.
 * The four rows stood near the foot of the page under "Go deeper" until the
 * owner moved them up (26 December 2026, §14bb).
 *
 * History is rendered for real with its data hooks replaced, as
 * `History.trainingCards.test.tsx` does (its setup, copied).
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Activity } from "react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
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
      const runs = h.runs.filter((run) => run.day >= since);
      return {
        weeklyData: [
          {
            runCount: runs.length,
            totalDistance: runs.reduce(
              (total, run) => total + run.distance / 1000,
              0
            ),
          },
        ],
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

describe("returning to Progress", () => {
  function RouteProbe() {
    const { pathname, search } = useLocation();
    const navigate = useNavigate();
    return (
      <>
        <output data-testid="address">{pathname + search}</output>
        <button onClick={() => navigate(-1)}>System back</button>
        {pathname === "/history" && <History />}
      </>
    );
  }

  it("leaves the tab's restored position alone when Activity reveals it", async () => {
    const page = (mode: "visible" | "hidden") => (
      <MemoryRouter initialEntries={["/history"]}>
        <Activity mode={mode}>
          <History />
        </Activity>
      </MemoryRouter>
    );
    const { rerender } = render(page("visible"));
    await settle();
    rerender(page("hidden"));
    vi.mocked(window.scrollTo).mockClear();
    rerender(page("visible"));
    await settle();
    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it("returns to the original overview once, including after a range change", async () => {
    render(
      <MemoryRouter initialEntries={["/social", "/history"]}>
        <RouteProbe />
      </MemoryRouter>
    );
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /^Body/ }));
    await screen.findByRole(
      "button",
      { name: "Back to Progress" },
      { timeout: 5000 }
    );
    expect(screen.getByTestId("address")).toHaveTextContent(
      "/history?view=body"
    );
    fireEvent.click(screen.getByRole("radio", { name: "1W" }));
    await settle();
    await waitFor(() =>
      expect(screen.getByTestId("address")).toHaveTextContent("range=1W")
    );
    fireEvent.click(screen.getByRole("button", { name: "Back to Progress" }));
    await settle();
    await waitFor(() =>
      expect(screen.getByTestId("address").textContent).toBe("/history")
    );
    fireEvent.click(screen.getByText("System back"));
    await waitFor(() =>
      expect(screen.getByTestId("address").textContent).toBe("/social")
    );
  });

  it("replaces a standalone detail with its overview, retaining the period", async () => {
    render(
      <MemoryRouter initialEntries={["/", "/history?view=body&range=1W"]}>
        <RouteProbe />
      </MemoryRouter>
    );
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Back to Progress" }));
    await settle();
    await waitFor(() =>
      expect(screen.getByTestId("address").textContent).toBe(
        "/history?range=1W"
      )
    );
    fireEvent.click(screen.getByText("System back"));
    await waitFor(() =>
      expect(screen.getByTestId("address").textContent).toBe("/")
    );
  });
});

describe("the Progress overview reads in sections", () => {
  it("puts its headings in reading order", async () => {
    h.workouts = liftWeeks();
    open("/history");
    await settle();
    const headings = screen
      .getAllByRole("heading", { level: 2 })
      .map((el) => el.textContent?.trim());
    expect(headings).toEqual([
      expect.stringMatching(/^You’ve trained every week for \d+\sweeks$/),
      "Then and now",
      "Performance",
      "This period",
      "Lifetime",
    ]);
    // The four rows come straight after the story's picture.
    const story = document.querySelector("[data-story]")!;
    const rows = screen.getByRole("region", {
      name: "Lifting, running, body and food",
    });
    expect(story.nextElementSibling).toBe(rows);
  });

  it("counts eight improvements once and keeps a different range’s longest run", async () => {
    const names = [
      "Bench Press",
      "Barbell Row",
      "Back Squat",
      "Overhead Press",
      "Deadlift",
      "Lat Pulldown",
      "Leg Extension",
      "Barbell Curl",
      "Calf Raise",
    ];
    h.workouts = Array.from({ length: 12 }, (_, i) => {
      const ago = 7 * i + 1;
      return {
        id: `w-${ago}`,
        date: dayKey(ago),
        exercises: names.map((exerciseName, index) => ({
          exerciseName,
          exerciseId: "",
          sets: [{ reps: 8, weightKg: ago < 28 && index < 8 ? 65 : 60 }],
        })),
      };
    });
    h.runs = [1, 18, 34, 44, 56, 67, 74].map((ago) => {
      const day = dayKey(ago);
      const distance = ago === 18 ? 5000 : ago === 1 ? 3000 : 4200;
      return parseSavedRun(`run-${ago}`, {
        date: day,
        completedAt: new Date(`${day}T08:00:00`),
        distance,
        duration: distance * 0.36,
        avgPace: 360,
        activityType: "freerun",
      })!;
    });
    for (const [range, expected] of [
      ["1M", "2 runs in 30 days"],
      ["1W", "Longest run 3.0 km"],
    ]) {
      open(`/history?range=${range}`);
      await settle();
      const story = document.querySelector("[data-story]")!;
      expect(story).toHaveTextContent("8 of 9 Lifts improved");
      expect(story).toHaveTextContent("5.0 km Longest run");
      const rows = screen.getByRole("region", {
        name: "Lifting, running, body and food",
      });
      expect(rows).not.toHaveTextContent(/lifts up|Longest run 5.0/);
      expect(rows).toHaveTextContent(expected);
      cleanup();
    }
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

  it("tells the same story whatever range the pill shows", async () => {
    h.workouts = liftWeeks();
    const told = new Set<string>();
    for (const range of ["1W", "3M"]) {
      open(`/history?range=${range}`);
      await settle();
      told.add(document.querySelector("[data-story]")!.textContent!);
      cleanup();
    }
    expect(told.size).toBe(1);
  });

  it("opens the story's rows on the lift or run they are about", async () => {
    h.workouts = liftWeeks();
    open("/history");
    await settle();
    const rows = screen.getByRole("region", { name: "Then and now" });
    const links = within(rows).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toContain(
      "/history/exercise/Bench%20Press"
    );
  });

  it("keeps Fitness and form folded under Performance until it is asked for", async () => {
    h.workouts = liftWeeks();
    open("/history");
    await settle();
    const row = screen.getByRole("button", { name: "Fitness and form" });
    expect(row).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "true");
    // The row, and the card it opens.
    await waitFor(() =>
      expect(screen.getAllByText("Fitness and form")).toHaveLength(2)
    );
    expect(screen.queryByText("Training load pattern")).toBeNull();
  });

  it("offers no fold when there is too little training to draw", async () => {
    h.runs = h.runs.slice(-3);
    open("/history");
    await settle();
    expect(
      screen.queryByRole("button", { name: "Fitness and form" })
    ).toBeNull();
  });
});
