/**
 * Two cards on one page of Progress answer the same question the same way:
 * how many days food was logged, and whether the goal weight is still ahead.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import { groupText } from "@/test/localeGrouping";

const h = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>,
  meals: [] as unknown[],
  points: [] as unknown[],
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
const nothing = { loading: false, failed: false, refresh: vi.fn() };
vi.mock("@/hooks/useRunningStats", () => ({
  useRunningStats: () => ({ weeklyData: [], runs: [], ...nothing }),
}));
vi.mock("@/hooks/useWorkouts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useWorkouts")>()),
  useWorkouts: () => ({ workouts: [], ...nothing }),
}));
vi.mock("@/hooks/useMeals", () => ({
  useMeals: () => ({
    meals: h.meals,
    deletedMeals: [],
    hasMore: false,
    loading: false,
    error: null,
    refresh: vi.fn(),
  }),
}));
vi.mock("@/hooks/useMealsInRange", () => ({
  useMealsInRange: () => ({ meals: h.meals, retry: vi.fn(), ...nothing }),
}));
vi.mock("@/hooks/useLifetimeRunStats", () => ({
  useLifetimeRunStats: () => ({
    runCount: 0,
    totalDistanceM: 0,
    firstRun: null,
    races: [],
    dated: [],
    runs: [],
    ...nothing,
  }),
}));
vi.mock("@/hooks/useLifetimeMealStats", () => ({
  useLifetimeMealStats: () => ({
    mealCount: h.meals.length,
    daysLogged: h.meals.length,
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
  useBodyweightTrend: () => ({ entries: [], points: h.points, ...nothing }),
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
    ...nothing,
  }),
}));

import History from "../History";

const daysAgo = (n: number) => localDateString(addLocalDays(new Date(), -n));
/** Opens a page of Progress and waits for its section, which loads late. */
const open = async (path: string, section: string) => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <History />
    </MemoryRouter>
  );
  await screen.findByText(section);
};

describe("one answer across a page of Progress", () => {
  beforeEach(() => {
    h.meals = [];
    h.points = [];
    h.profile = {
      createdAt: { toMillis: () => addLocalDays(new Date(), -19).getTime() },
      primaryGoal: "general",
      experience: "intermediate",
      weeklyWorkoutsTarget: 3,
      preferredWeightUnit: "kg",
    };
  });
  afterEach(cleanup);

  it("counts food days out of the days the account has had, on both cards", async () => {
    // Twenty days old, on the year: the balance card said "19 / 363".
    h.meals = Array.from({ length: 20 }, (_, i) => ({
      id: `m${i}`,
      date: daysAgo(i),
      totalCalories: 2000,
      totalProtein: 120,
      totalCarbs: 220,
      totalFat: 60,
    }));
    await open("/history?view=food&range=1Y", "Calorie balance");
    expect(
      screen.getByText((_, el) => el?.textContent === "Logged 20 of 20 days")
    ).toBeInTheDocument();
    // Less today, which is still being eaten.
    expect(screen.getByText("19 / 19")).toBeInTheDocument();
  });

  it("asks no more of a weekly rate once the trend has met the goal", async () => {
    const towards = (goalWeightKg: number) => {
      h.profile = {
        ...h.profile,
        weightKg: 51,
        goalWeightKg,
        weeklyRateKg: -0.5,
        program: { goal: "cut" },
      };
    };
    // Down a tenth every three days, to 51.
    h.points = Array.from({ length: 13 }, (_, i) => {
      const kg = Math.round((51 + (12 - i) * 0.1) * 10) / 10;
      return { date: daysAgo((12 - i) * 3), actual: kg, trend: kg };
    });
    const rate = () =>
      within(screen.getByRole("region", { name: "Your rate" }));

    towards(48);
    await open("/history?view=body&range=1M", "Your rate");
    expect(rate().getByText("Slower than your target.")).toBeInTheDocument();
    cleanup();

    towards(54);
    await open("/history?view=body&range=1M", "Your rate");
    expect(screen.getByText("Goal reached")).toBeInTheDocument();
    expect(rate().queryByText(/target/i)).toBeNull();
  });

  it("holds the rate to the pace 1,200 kcal gives, where that decides it", async () => {
    // 155 cm, 55 kg and 45, light: she burns 1,558 and loses a third of a
    // kilo a week at the 1,200 her target is, whichever pace she picked.
    h.profile = {
      ...h.profile,
      weightKg: 55,
      heightCm: 155,
      age: 45,
      sex: "female",
      activityLevel: "light",
      goalWeightKg: 50,
      weeklyRateKg: -0.5,
      program: { goal: "cut" },
    };
    h.points = Array.from({ length: 41 }, (_, i) => {
      const kg = 55 + ((40 - i) * 0.33) / 7;
      return { date: daysAgo(40 - i), actual: kg, trend: kg };
    });
    await open("/history?view=body&range=1M", "Your rate");
    const rate = within(screen.getByRole("region", { name: "Your rate" }));
    // It said −0.50 and "Slower than your target".
    expect(rate.getByText("On your target.")).toBeInTheDocument();
    expect(rate.getAllByText("−0.33")).toHaveLength(2);
    expect(
      rate.getByText(
        (_, el) =>
          el?.tagName === "P" &&
          el.textContent ===
            `${groupText(1200)} kcal is the lowest target Tropos sets, so expect about 0.3 kg a week.`
      )
    ).toBeInTheDocument();
    cleanup();

    // Nobody's pace is on the scales with a target typed in its place.
    h.profile = { ...h.profile, customCalorieTarget: 1900 };
    await open("/history?view=body&range=1M", "Your rate");
    expect(screen.queryByText(/lowest target/)).toBeNull();
  });
});
