/**
 * Before anything is logged, Progress is one first-week card: the
 * person's own week drawn a column a day (owner, 6 December 2026,
 * DESIGN_GUIDE §14w) over the card's words and button. A hexagon is for
 * no results and errors (§0 rule 11), not a first use.
 *
 * History is rendered for real with its data hooks replaced and empty, as
 * `History.overviewSections.test.tsx` does with data.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* Whether the page's reads are still out. Each of the four hooks whose
   `loading` the page waits on reads it, so a test can open the page
   before they answer. With it: the profile's `launchMilestones` (none on
   an account set up before the server stamped it) and the food days the
   meal reads have found. */
const reads = vi.hoisted(() => ({
  loading: false,
  launchMilestones: undefined as
    | undefined
    | { firstSession?: { atMs: number; kind: "lift"; daysSinceSetup: number } },
  daysLogged: 0,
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
      createdAt: new Date().toISOString(),
      primaryGoal: "general",
      experience: "beginner",
      weeklyWorkoutsTarget: 3,
      ...(reads.launchMilestones
        ? { launchMilestones: reads.launchMilestones }
        : {}),
    },
    updateProfile: vi.fn(),
  }),
  useUid: () => "u1",
  useUidForStorageKey: () => "u1",
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: false, isInTrial: false, trialDaysLeft: 0 }),
  isCheckoutTrialEligible: () => false,
}));
vi.mock("@/hooks/useRunningStats", () => ({
  useRunningStats: () => ({
    weeklyData: [],
    runs: [],
    loading: reads.loading,
    failed: false,
    refresh: vi.fn(),
  }),
}));
vi.mock("@/hooks/useWorkouts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useWorkouts")>()),
  useWorkouts: () => ({
    workouts: [],
    loading: reads.loading,
    failed: false,
  }),
}));
vi.mock("@/hooks/useMeals", () => ({
  useMeals: () => ({
    meals: [],
    deletedMeals: [],
    hasMore: false,
    loading: reads.loading,
    error: null,
  }),
}));
vi.mock("@/hooks/useMealsInRange", () => ({
  useMealsInRange: () => ({ meals: [], loading: reads.loading }),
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
  }),
}));
vi.mock("@/hooks/useLifetimeMealStats", () => ({
  useLifetimeMealStats: () => ({
    mealCount: reads.daysLogged,
    daysLogged: reads.daysLogged,
  }),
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

import History from "../History";

beforeEach(() => {
  reads.loading = false;
  reads.launchMilestones = undefined;
  reads.daysLogged = 0;
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Progress before the first session", () => {
  it("draws the person's week over the first-week words, with no hexagon", async () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/history"]}>
        <History />
      </MemoryRouter>
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(await screen.findByText("Your first week starts here")).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Start a workout" }).getAttribute("href")
    ).toBe("/program");
    // The person's own week, a column a day.
    const picture = screen.getByTestId("progress-day-one-picture");
    expect(picture.querySelectorAll("ul > li").length).toBeGreaterThan(6);
    expect(container.querySelector("polygon")).toBeNull();
    // Nothing of the populated overview stands beside it.
    expect(screen.queryByRole("heading", { name: "Performance" })).toBeNull();
  });
});

/* While the reads are out every list is empty, which is what day one
   looks like. The page took it for day one: it opened without
   Performance, the "This period" heading and the range, then put them
   back a frame later for everyone with anything logged, and the range
   card dropped 375 px down the screen. Empty lists that have not been
   read say nothing, so the page keeps the shape its route placeholder
   drew until they have. */
describe("Progress while its reads are out", () => {
  const page = () => (
    <MemoryRouter initialEntries={["/history"]}>
      <History />
    </MemoryRouter>
  );

  it("keeps the populated overview's shape, and does not call it day one", () => {
    reads.loading = true;
    const { container } = render(page());
    const order = [
      screen.getByRole("heading", { name: "Performance" }),
      container.querySelector('[data-skeleton="performance-card"]'),
      screen.getByRole("heading", { name: "This period" }),
      screen.getByRole("radiogroup", { name: "Time range" }),
      container.querySelector('[data-skeleton="period-summary"]'),
    ];
    for (const part of order) expect(part).not.toBeNull();
    // Top to bottom, as the loaded page has them.
    for (let i = 1; i < order.length; i++) {
      expect(
        order[i - 1]!.compareDocumentPosition(order[i]!) &
          Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
    expect(screen.queryByText("Your first week starts here")).toBeNull();
    // The score's read answered "none" already. Which of the empty
    // card's sentences applies is not known until the page's reads say
    // what is logged, so neither is shown.
    expect(screen.queryByText("No sessions logged yet")).toBeNull();
    expect(screen.queryByText("Performance is still catching up")).toBeNull();
  });

  it("is day one once the reads say nothing is logged", async () => {
    reads.loading = true;
    const view = render(page());
    expect(screen.queryByText("Your first week starts here")).toBeNull();
    reads.loading = false;
    view.rerender(page());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(await screen.findByText("Your first week starts here")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Performance" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "This period" })).toBeNull();
  });
});

/* The profile can say one thing before any read: the server stamps
   `launchMilestones` empty at setup and writes `firstSession` on the first
   session that counts. An account with the map and no first session is
   most likely on day one, so it waits in the first-week card's shape, not
   the populated overview's. The profile knows nothing of meals, so the
   card's words wait for the reads. */
describe("Progress while its reads are out, for an account with no counted session", () => {
  const page = () => (
    <MemoryRouter initialEntries={["/history"]}>
      <History />
    </MemoryRouter>
  );
  const dayOnePlaceholder = (container: HTMLElement) =>
    container.querySelector('[data-skeleton="progress-day-one"]');
  const populatedParts = (container: HTMLElement) => [
    screen.queryByRole("heading", { name: "Performance" }),
    container.querySelector('[data-skeleton="performance-card"]'),
    screen.queryByRole("heading", { name: "This period" }),
    screen.queryByRole("radiogroup", { name: "Time range" }),
    container.querySelector('[data-skeleton="period-summary"]'),
  ];

  it("waits in the first-week card's shape, with none of its words or its button", () => {
    reads.loading = true;
    reads.launchMilestones = {};
    const { container } = render(page());
    expect(dayOnePlaceholder(container)).not.toBeNull();
    for (const part of populatedParts(container)) expect(part).toBeNull();
    // The stand-ins hold the words' place and say nothing.
    expect(
      screen.queryByText("Your first week starts here", {
        ignore: "[aria-hidden]",
      })
    ).toBeNull();
    expect(screen.queryByRole("link", { name: "Start a workout" })).toBeNull();
    expect(screen.queryByTestId("progress-day-one-picture")).toBeNull();
  });

  it("puts the card where its placeholder was once the reads say nothing is logged", async () => {
    reads.loading = true;
    reads.launchMilestones = {};
    const view = render(page());
    reads.loading = false;
    view.rerender(page());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(
      await screen.findByRole("link", { name: "Start a workout" })
    ).toBeTruthy();
    expect(screen.getByTestId("progress-day-one-picture")).toBeTruthy();
    expect(dayOnePlaceholder(view.container)).toBeNull();
    for (const part of populatedParts(view.container)) expect(part).toBeNull();
  });

  it("keeps the day-one card when only meals are logged before a first workout or run", async () => {
    reads.loading = false;
    reads.launchMilestones = {};
    reads.daysLogged = 3;
    const { container } = render(page());
    expect(
      await screen.findByRole("link", { name: "Start a workout" })
    ).toBeTruthy();
    expect(screen.getByTestId("progress-day-one-picture")).toBeTruthy();
    for (const part of populatedParts(container)) expect(part).toBeNull();
  });

  it("keeps the populated shape for an account with a first session", () => {
    reads.loading = true;
    reads.launchMilestones = {
      firstSession: { atMs: 1, kind: "lift", daysSinceSetup: 0 },
    };
    const { container } = render(page());
    expect(dayOnePlaceholder(container)).toBeNull();
    for (const part of populatedParts(container)) expect(part).not.toBeNull();
  });

  it("keeps the card through a later refresh", async () => {
    reads.launchMilestones = {};
    const view = render(page());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const card = await screen.findByTestId("progress-day-one-picture");
    // A refresh: the reads are out again, with the lists they had.
    reads.loading = true;
    view.rerender(page());
    expect(screen.getByTestId("progress-day-one-picture")).toBe(card);
    expect(dayOnePlaceholder(view.container)).toBeNull();
    for (const part of populatedParts(view.container)) expect(part).toBeNull();
  });
});
