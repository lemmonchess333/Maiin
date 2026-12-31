/**
 * End-to-end wiring of My foods and recipes on the Food page:
 *   - opening MyFoodsSheet from Food
 *   - creating a custom food with "Save & log"
 *   - scaling a saved recipe by cooked-pot grams from pantry typeahead
 *   - what is left in the box once a saved food found by typing is logged
 */
import {
  act,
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

const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: Object.assign(vi.fn(), toasts, { dismiss: vi.fn() }),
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

  /** Types into the composer, as a person looking for a saved food does. */
  const type = (text: string) => {
    const input = screen.getByLabelText("What did you eat");
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: text } });
    return input;
  };
  const openPortion = async () => {
    fireEvent.click(
      await screen.findByRole("button", {
        name: /^Beef chilli\b.*Change how much$/,
      })
    );
    return screen.findByRole("dialog", { name: "Change portion" });
  };

  it("keeps the foods typed before a saved food logged from the list", async () => {
    renderFood();
    const input = type("2 eggs, chill");
    fireEvent.click(
      await screen.findByRole("button", { name: "Log Beef chilli" })
    );
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    await waitFor(() => expect(input).toHaveValue("2 eggs"));
  });

  it("clears a saved food's words once its portion is logged, so Send can't log it twice", async () => {
    renderFood();
    const input = type("2 eggs, chill");
    await openPortion();
    fireEvent.click(screen.getByRole("button", { name: "Log this portion" }));
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    await waitFor(() => expect(input).toHaveValue("2 eggs"));
  });

  it("keeps the words when the portion is closed without logging it", async () => {
    renderFood();
    const input = type("2 eggs, chill");
    const sheet = await openPortion();
    fireEvent.keyDown(sheet, { key: "Escape" });
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Change portion" })
      ).not.toBeInTheDocument()
    );
    expect(input).toHaveValue("2 eggs, chill");
    expect(api.createMealEntry).not.toHaveBeenCalled();
  });
});

describe("Food: Save & log on a new food", () => {
  async function fillInShake() {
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
    fireEvent.click(screen.getByRole("button", { name: "Save & log" }));
  }

  it("logs the meal and closes while the saved food is still on its way", async () => {
    let answer!: (result: "saved" | "failed") => void;
    api.saveCustomFood.mockReturnValue(
      new Promise((resolve) => (answer = resolve))
    );
    await fillInShake();
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(screen.queryByLabelText("Name")).not.toBeInTheDocument()
    );
    await act(async () => answer("saved"));
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it("says a food that didn't save after all, and saves it again without logging it twice", async () => {
    let answer!: (result: "saved" | "failed") => void;
    api.saveCustomFood.mockReturnValueOnce(
      new Promise((resolve) => (answer = resolve))
    );
    await fillInShake();
    await waitFor(() => expect(api.createMealEntry).toHaveBeenCalledOnce());
    await act(async () => answer("failed"));
    expect(toasts.error).toHaveBeenCalledWith(
      "Couldn’t save Recovery shake to My foods",
      expect.objectContaining({
        action: expect.objectContaining({ label: "Try again" }),
      })
    );
    const [, options] = toasts.error.mock.calls[0];
    await act(async () => options.action.onClick());
    expect(api.saveCustomFood).toHaveBeenCalledTimes(2);
    expect(api.saveCustomFood.mock.calls[1]).toEqual(
      api.saveCustomFood.mock.calls[0]
    );
    expect(api.createMealEntry).toHaveBeenCalledOnce();
  });

  it("logs nothing when My foods already has the name", async () => {
    api.saveCustomFood.mockResolvedValue("taken");
    await fillInShake();
    expect(
      await screen.findByText("Recovery shake is already in My foods.")
    ).toBeInTheDocument();
    expect(api.createMealEntry).not.toHaveBeenCalled();
  });
});
