/**
 * Food — stepping back through days shows one day's wheel.
 *
 * Owner's recording, 29 November 2026: on Saturday the page showed two
 * calorie wheels one above the other, then three, one more for each day
 * visited. The wheel (`FoodHeroCard`) and the macros under it
 * (`FoodMacroRow`) are siblings, and both were keyed by the day alone: two
 * children with one key. React keeps one fiber per key when it matches a
 * changed list, so on a day change the macros' old row was removed and
 * the wheel's was never found again, and its node stayed on the page.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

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
  useDailyLogs: () => ({ saveLog: vi.fn() }),
}));
vi.mock("@/hooks/useMeals", () => ({
  useMeals: () => ({
    meals: api.meals,
    error: null,
    loading: false,
    refresh: vi.fn(),
    getMealsForDate: () => [],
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
/* The hero stands for itself by the day it draws: what matters here is
   how many of them the page keeps, not what each one draws. */
vi.mock("@/components/food/FoodHeroCard", () => ({
  default: ({ selectedDate }: { selectedDate: string }) => (
    <div data-testid="day-hero">{selectedDate}</div>
  ),
}));
vi.mock("@/components/food/HeroDrillDownSheet", () => ({
  default: () => null,
}));
vi.mock("@/components/food/FoodTimeline", () => ({ default: () => null }));
vi.mock("@/components/ManualFoodLogger", () => ({
  ManualFoodLogger: () => null,
}));

import Food from "../Food";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  api.meals = [];
});

describe("Food — one day at a time", () => {
  it("keeps one wheel on the page as the person steps back through days", () => {
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    const day = (back: number) =>
      localDateString(addLocalDays(new Date(), -back));
    expect(screen.getAllByTestId("day-hero").map((h) => h.textContent)).toEqual(
      [day(0)]
    );
    for (const back of [1, 2, 3]) {
      act(() => {
        fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
      });
      expect(
        screen.getAllByTestId("day-hero").map((h) => h.textContent)
      ).toEqual([day(back)]);
    }
    // And forward again, as the recording went from Saturday to today.
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Next day" }));
    });
    expect(screen.getAllByTestId("day-hero").map((h) => h.textContent)).toEqual(
      [day(2)]
    );
  });

  it("supports one-handed horizontal swiping on the hero zone to step between days", () => {
    render(
      <MemoryRouter>
        <Food />
      </MemoryRouter>
    );
    const day = (back: number) =>
      localDateString(addLocalDays(new Date(), -back));
    const zone = screen.getByTestId("food-hero-swipe-zone");

    // Swiping left on Today cannot move into the future.
    act(() => {
      fireEvent.touchStart(zone, { touches: [{ clientX: 220, clientY: 120 }] });
      fireEvent.touchMove(zone, { touches: [{ clientX: 120, clientY: 122 }] });
      fireEvent.touchEnd(zone, {
        changedTouches: [{ clientX: 120, clientY: 122 }],
      });
    });
    expect(screen.getAllByTestId("day-hero").map((h) => h.textContent)).toEqual(
      [day(0)]
    );

    // Swiping right steps back to yesterday.
    act(() => {
      fireEvent.touchStart(zone, { touches: [{ clientX: 100, clientY: 120 }] });
      fireEvent.touchMove(zone, { touches: [{ clientX: 190, clientY: 124 }] });
      fireEvent.touchEnd(zone, {
        changedTouches: [{ clientX: 190, clientY: 124 }],
      });
    });
    expect(screen.getAllByTestId("day-hero").map((h) => h.textContent)).toEqual(
      [day(1)]
    );

    // Swiping left steps forward back to Today.
    act(() => {
      fireEvent.touchStart(zone, { touches: [{ clientX: 200, clientY: 120 }] });
      fireEvent.touchMove(zone, { touches: [{ clientX: 110, clientY: 122 }] });
      fireEvent.touchEnd(zone, {
        changedTouches: [{ clientX: 110, clientY: 122 }],
      });
    });
    expect(screen.getAllByTestId("day-hero").map((h) => h.textContent)).toEqual(
      [day(0)]
    );
  });
});
