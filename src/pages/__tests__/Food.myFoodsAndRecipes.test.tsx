/**
 * End-to-end wiring of My foods and recipes on the Food page:
 *   - opening MyFoodsSheet from Food
 *   - creating a custom food with "Save & log"
 *   - scaling a saved recipe by cooked-pot grams from pantry typeahead
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase/firestore";
import type { FoodFavourite } from "@/hooks/useFoodFavourites";

const api = vi.hoisted(() => ({
  favourites: [] as FoodFavourite[],
  createMealEntry: vi.fn(),
  addFavourite: vi.fn(),
  saveCustomFood: vi.fn(),
  saveRecipe: vi.fn(),
  updateFavourite: vi.fn(),
  removeFavourite: vi.fn(),
}));

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "u1" } },
}));
vi.mock("@/lib/auth", () => ({
  useUid: () => "u1",
  useUidForStorageKey: () => "u1",
  useAuth: () => ({
    profile: { aiAnalysisEnabled: true, sex: "male" },
    updateProfile: vi.fn(),
  }),
}));
vi.mock("@/lib/subscription", () => ({
  useSubscription: () => ({ isPro: true }),
}));
vi.mock("@/lib/mealEntry", () => ({
  FOOD_NAME_MAX: 100,
  createMealEntry: api.createMealEntry,
  undoMealEntries: vi.fn(),
  notifyMealsLogged: vi.fn(),
}));
vi.mock("@/hooks/useFirestore", () => ({
  useDailyLogs: () => ({ saveLog: vi.fn().mockResolvedValue(undefined) }),
}));
vi.mock("@/hooks/useMeals", () => ({
  useMeals: () => ({
    meals: [],
    error: null,
    loading: false,
    serverConfirmed: true,
    refresh: vi.fn(),
    getMealsForDate: () => [],
    deleteMeal: vi.fn(),
    editMeal: vi.fn(),
  }),
}));
vi.mock("@/hooks/useFoodFavourites", () => ({
  useFoodFavourites: () => ({
    favourites: api.favourites,
    getTimeRelevant: () => api.favourites,
    addFavourite: api.addFavourite,
    removeFavourite: api.removeFavourite,
    restoreFavourite: vi.fn(),
    updateFavourite: api.updateFavourite,
    saveCustomFood: api.saveCustomFood,
    saveRecipe: api.saveRecipe,
  }),
}));
vi.mock("@/hooks/useEffectiveTargets", () => ({
  useEffectiveTargets: () => ({
    finalTarget: 2200,
    protein: 150,
    carbs: 250,
    fat: 70,
    actualBurn: 0,
    trainingFuel: { eligible: false },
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
vi.mock("@/hooks/useWaterLog", () => ({
  useWaterLog: () => ({
    ml: 0,
    loading: false,
    logWater: vi.fn(() => true),
    drinks: [],
    removeDrink: vi.fn(),
    syncStatus: "",
    retry: vi.fn(),
  }),
}));
vi.mock("@/hooks/useFoodPhotoUrls", () => ({ useFoodPhotoUrls: () => ({}) }));
vi.mock("@/lib/foodPhotoStore", () => ({ sweepFoodPhotosOnce: vi.fn() }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => false }));
vi.mock("@/components/food/FoodHeroCard", () => ({ default: () => null }));
vi.mock("@/components/food/FoodTimeline", () => ({ default: () => null }));
vi.mock("@/components/ManualFoodLogger", () => ({
  ManualFoodLogger: () => null,
}));

import Food from "../Food";

const CHILLI: FoodFavourite = {
  id: "beef_chilli",
  name: "Beef chilli",
  calories: 500,
  protein: 30,
  carbs: 47.5,
  fat: 18.5,
  servingSize: "1 serving",
  useCount: 3,
  timeOfDay: "any",
  source: "manual",
  kind: "recipe",
  pinned: true,
  lastUsed: Timestamp.fromMillis(0),
  recipe: {
    servings: 4,
    cookedWeightGrams: 2000,
    ingredients: [
      { name: "Beef mince", calories: 1000, protein: 80, carbs: 0, fat: 70 },
      { name: "Kidney beans", calories: 400, protein: 28, carbs: 60, fat: 2 },
      { name: "Rice", calories: 600, protein: 12, carbs: 130, fat: 2 },
    ],
  },
};

function renderFood() {
  return render(
    <MemoryRouter initialEntries={["/food"]}>
      <Routes>
        <Route path="/food" element={<Food />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.favourites = [CHILLI];
  api.createMealEntry.mockResolvedValue({ id: "meal-1" });
  api.saveCustomFood.mockResolvedValue("saved");
  api.saveRecipe.mockResolvedValue("saved");
  api.updateFavourite.mockResolvedValue("saved");
  api.removeFavourite.mockResolvedValue(true);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ products: [] })))
  );
});

afterEach(() => {
  window.dispatchEvent(new Event("pagehide"));
  cleanup();
  vi.unstubAllGlobals();
});

describe("Food — My foods and recipes wiring", () => {
  it("opens My foods and recipes, creates a custom food with Save & log, and logs it", async () => {
    renderFood();

    fireEvent.click(
      screen.getByRole("button", { name: /My foods and recipes/i })
    );
    fireEvent.click(await screen.findByRole("button", { name: "New food" }));

    fireEvent.change(await screen.findByLabelText("Name"), {
      target: { value: "Recovery shake" },
    });
    fireEvent.change(screen.getByLabelText("Calories (kcal)"), {
      target: { value: "280" },
    });
    fireEvent.change(screen.getByLabelText("Protein (g)"), {
      target: { value: "32" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save & log" }));

    await waitFor(() =>
      expect(api.saveCustomFood).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "Recovery shake",
          calories: 280,
          protein: 32,
        })
      )
    );
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    expect(api.createMealEntry.mock.calls[0][1]).toMatchObject({
      foodName: "Recovery shake",
      totalCalories: 280,
      totalProtein: 32,
    });
  });

  it("opens cooked-pot gram scaling from pantry typeahead and logs exact grams", async () => {
    renderFood();

    const input = screen.getByLabelText("What did you eat");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "chilli" } });

    fireEvent.click(
      await screen.findByRole("button", {
        name: /^Beef chilli\b.*Change how much$/,
      })
    );

    const gramsRadio = await screen.findByRole("radio", { name: "Grams" });
    fireEvent.click(gramsRadio);
    fireEvent.change(screen.getByLabelText("Portion weight (g)"), {
      target: { value: "250" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Log this portion" }));

    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    expect(api.createMealEntry.mock.calls[0][1]).toMatchObject({
      foodName: "Beef chilli",
      totalCalories: 250,
      totalProtein: 15,
      items: [
        expect.objectContaining({
          name: "Beef chilli",
          portionSize: "250 g",
        }),
      ],
    });
  });
});
