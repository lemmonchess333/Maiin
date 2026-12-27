/**
 * Food: "What fits the rest of today" (`finishMyDay.ts`).
 *
 * The rules are tested on their own; this is the page's part: the row
 * shows today, once a week of food is logged and the day is well under
 * way, in the place "Your usual" has and never beside it, and a food
 * logged from its list goes to the diary at the portion offered, under
 * the meal the hour names.
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Meal } from "@/hooks/useMeals";

const api = vi.hoisted(() => ({
  createMealEntry: vi.fn(),
  meals: [] as unknown[],
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1", getIdToken: async () => "test-token" } },
}));
vi.mock("@/lib/auth", () => ({
  useUid: () => "u1",
  // The guide's composer hint keeps its seen flag per account.
  useUidForStorageKey: () => "u1",
  // The AI permission gate reads the answer from the profile; this account
  // has already said yes (aiConsentGate.test.tsx covers the question).
  useAuth: () => ({
    profile: { aiAnalysisEnabled: true },
    updateProfile: vi.fn(async () => ({ ok: true })),
  }),
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: true }),
}));
vi.mock("@/lib/mealEntry", () => ({
  createMealEntry: api.createMealEntry,
  notifyMealsLogged: vi.fn(),
  undoMealEntries: vi.fn(),
}));
vi.mock("@/hooks/useFirestore", () => ({
  // Today has food in it here, so the page saves the day's log.
  useDailyLogs: () => ({ saveLog: vi.fn(async () => {}) }),
}));
vi.mock("@/hooks/useMeals", () => ({
  useMeals: () => ({
    meals: api.meals,
    error: null,
    loading: false,
    refresh: vi.fn(),
    getMealsForDate: (date: string) =>
      (api.meals as { date: string }[]).filter((meal) => meal.date === date),
    getDailyTotals: () => ({ calories: 0, protein: 0, carbs: 0, fat: 0 }),
    deleteMeal: vi.fn(),
    editMeal: vi.fn(),
  }),
}));
vi.mock("@/hooks/useFoodFavourites", () => ({
  useFoodFavourites: () => ({
    favourites: [],
    getTimeRelevant: () => [],
    addFavourite: vi.fn(),
    removeFavourite: vi.fn(),
    restoreFavourite: vi.fn(),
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
vi.mock("@/hooks/useScanUsage", () => ({
  useScanUsage: () => ({
    remaining: DAILY_AI_LIMITS.pro,
    isPro: true,
    loading: false,
    limit: DAILY_AI_LIMITS.pro,
  }),
}));
vi.mock("@/lib/foodPhotoStore", () => ({ sweepFoodPhotosOnce: vi.fn() }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/components/food/FoodHeroCard", () => ({ default: () => null }));
vi.mock("@/components/food/HeroDrillDownSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/food/FoodTimeline", () => ({
  default: () => <div data-testid="diary" />,
}));
vi.mock("@/components/ManualFoodLogger", () => ({
  ManualFoodLogger: () => null,
}));

import Food from "../Food";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import { FINISH_LINK, FINISH_MIN_FOOD_DAYS } from "@/lib/finishMyDay";

const dayKey = (daysAgo: number) =>
  localDateString(addLocalDays(new Date(), -daysAgo));

const meal = (
  id: string,
  daysAgo: number,
  foodName: string,
  calories: number,
  protein: number,
  slot: Meal["meal"],
  portion = "1 serving"
): Meal => ({
  id,
  date: dayKey(daysAgo),
  foodName,
  meal: slot,
  confidence: "manual",
  createdAt: null,
  totalCalories: calories,
  totalProtein: protein,
  totalCarbs: 0,
  totalFat: 0,
  items: [
    {
      name: foodName,
      portionSize: portion,
      calories,
      protein,
      carbs: 0,
      fat: 0,
    },
  ],
});

/** A week of food days, a different lunch on each, so none is a habit. */
const week = (days = FINISH_MIN_FOOD_DAYS) =>
  Array.from({ length: days }, (_, i) =>
    meal(`filler-${i}`, i + 1, `Lunch ${i}`, 1300, 60, "lunch")
  );
const chicken = [2, 5].map((ago) =>
  meal(`chicken-${ago}`, ago, "Chicken and rice", 560, 48, "dinner", "1 bowl")
);
/** Today so far: 1,500 of the 2,200 kcal and 60 of the 150 g of protein. */
const todaySoFar = meal("today", 0, "Big lunch", 1500, 60, "lunch");

const show = () =>
  render(
    <MemoryRouter>
      <Food />
    </MemoryRouter>
  );
const fitsRow = () =>
  screen.queryByRole("button", { name: new RegExp(`^${FINISH_LINK}`) });

beforeEach(() => {
  /* The evening, when the hour names dinner. Only Date is faked, and the
     days come from the clock, so nothing here can expire. */
  vi.useFakeTimers({ toFake: ["Date"] });
  const evening = new Date();
  evening.setHours(19, 30, 0, 0);
  vi.setSystemTime(evening);
  api.createMealEntry.mockResolvedValue({ id: "m1" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  api.meals = [];
});

describe("Food: what fits the rest of today", () => {
  it("offers the person's own food at a portion that fits, and logs it to the hour's meal", async () => {
    api.meals = [...week(), ...chicken, todaySoFar];
    show();

    const row = fitsRow();
    // The wheel says what is left; the row says whose foods these are.
    expect(row).toHaveTextContent("1 food you’ve logged before");
    expect(row).not.toHaveTextContent("700 kcal");
    // Under the meal input, over the log (owner, 26 December 2026, §14bd).
    expect(
      row!.compareDocumentPosition(screen.getByTestId("diary")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      screen.getByLabelText("What did you eat").compareDocumentPosition(row!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    fireEvent.click(row!);

    const sheet = await screen.findByRole("dialog", { name: "What fits" });
    expect(sheet).toHaveTextContent("From foods you’ve logged before.");
    expect(within(sheet).getByText("Chicken and rice")).toBeInTheDocument();
    expect(
      within(sheet).getByText("560 kcal · 48g protein · 1 bowl")
    ).toBeInTheDocument();
    // Never a food the person has not logged twice, or today's own.
    expect(within(sheet).queryByText(/Lunch \d|Big lunch/)).toBeNull();

    fireEvent.click(
      within(sheet).getByRole("button", { name: "Log, Chicken and rice" })
    );
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    expect(api.createMealEntry).toHaveBeenCalledWith(
      "u1",
      expect.objectContaining({
        date: dayKey(0),
        foodName: "Chicken and rice",
        meal: "dinner",
        totalCalories: 560,
      }),
      expect.any(String)
    );
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "What fits" })).toBeNull()
    );
  });

  it("shows nothing before a week of food is logged", () => {
    api.meals = [...week(FINISH_MIN_FOOD_DAYS - 1), ...chicken, todaySoFar];
    show();
    expect(fitsRow()).toBeNull();
  });

  it("shows nothing until the day is well under way", () => {
    api.meals = [...week(), ...chicken];
    show();
    expect(fitsRow()).toBeNull();
  });

  it("gives its place to a usual meal still to log", () => {
    // Chicken and rice at dinner on three of the last days: a usual.
    api.meals = [
      ...week(),
      ...chicken,
      meal("chicken-3", 3, "Chicken and rice", 560, 48, "dinner", "1 bowl"),
      todaySoFar,
    ];
    show();
    expect(
      screen.getByRole("group", { name: "Your usual at dinner" })
    ).toBeInTheDocument();
    expect(fitsRow()).toBeNull();
  });

  it("is today's alone: a day that is over has nothing to finish", () => {
    api.meals = [
      ...week(),
      ...chicken,
      todaySoFar,
      // Yesterday was as far along as today is.
      meal("yesterday", 1, "Big lunch", 200, 0, "lunch"),
    ];
    show();
    expect(fitsRow()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
    expect(fitsRow()).toBeNull();
  });
});
