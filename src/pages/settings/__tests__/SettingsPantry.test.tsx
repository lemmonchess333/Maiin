/**
 * My pantry (F2d's "Settings → My pantry", Mob2 call 1): the saved foods
 * by name, each opening a sheet to correct it or take it out.
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase/firestore";
import type { FoodFavourite } from "@/hooks/useFoodFavourites";

const api = vi.hoisted(() => ({
  favourites: [] as FoodFavourite[],
  loading: false,
  error: null as string | null,
  retry: vi.fn(),
  removeFavourite: vi.fn(),
  restoreFavourite: vi.fn(),
  updateFavourite: vi.fn(),
  saveCustomFood: vi.fn(),
  saveRecipe: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: api.toast }));
vi.mock("@/hooks/useFoodFavourites", () => ({
  useFoodFavourites: () => ({
    favourites: api.favourites,
    loading: api.loading,
    error: api.error,
    retry: api.retry,
    removeFavourite: api.removeFavourite,
    restoreFavourite: api.restoreFavourite,
    updateFavourite: api.updateFavourite,
    saveCustomFood: api.saveCustomFood,
    saveRecipe: api.saveRecipe,
  }),
}));

import SettingsPantry from "../SettingsPantry";

function food(
  id: string,
  name: string,
  calories: number,
  extra: Partial<FoodFavourite> = {}
): FoodFavourite {
  return {
    id,
    name,
    calories,
    protein: 7,
    carbs: 10,
    fat: 6,
    servingSize: "1 cup",
    lastUsed: Timestamp.fromMillis(0),
    useCount: 3,
    timeOfDay: "any",
    source: "manual",
    ...extra,
  };
}

function renderPage() {
  return render(
    <MemoryRouter>
      <SettingsPantry />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.loading = false;
  api.error = null;
  api.favourites = [
    food("mocha", "Mocha", 230),
    food("flat", "Flat white", 120),
  ];
  api.removeFavourite.mockResolvedValue(true);
  api.restoreFavourite.mockResolvedValue(true);
  api.updateFavourite.mockResolvedValue("saved");
  api.saveCustomFood.mockResolvedValue("saved");
  api.saveRecipe.mockResolvedValue("saved");
});
afterEach(cleanup);

describe("SettingsPantry", () => {
  it("lists the saved foods by name, each with its serving and figures", () => {
    renderPage();
    expect(
      screen.getByRole("heading", { name: "My foods and recipes" })
    ).toBeInTheDocument();
    const rows = screen
      .getAllByRole("button")
      .filter((b) => /^(Flat white|Mocha)/.test(b.textContent ?? ""));
    expect(rows.map((r) => r.textContent?.split("1 cup")[0])).toEqual([
      "Flat white",
      "Mocha",
    ]);
    expect(
      screen.getByText("1 cup · 120 kcal · P 7g · C 10g · F 6g")
    ).toBeInTheDocument();
  });

  it("saves a corrected figure through the hook", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /^Flat white/ }));
    fireEvent.change(screen.getByLabelText("Calories (kcal)"), {
      target: { value: "140" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.updateFavourite).toHaveBeenCalledOnce());
    const [target, changes] = api.updateFavourite.mock.calls[0];
    expect(target.id).toBe("flat");
    expect(changes).toEqual({
      name: "Flat white",
      servingSize: "1 cup",
      calories: 140,
      protein: 7,
      carbs: 10,
      fat: 6,
    });
    await waitFor(() =>
      expect(screen.queryByLabelText("Calories (kcal)")).toBeNull()
    );
  });

  it("keeps the sheet open when the new name is another food's", async () => {
    api.updateFavourite.mockResolvedValue("taken");
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /^Flat white/ }));
    fireEvent.change(screen.getByLabelText("Name"), {
      target: { value: "Mocha" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Mocha is already in My foods."
    );
    expect(screen.getByLabelText("Name")).toBeInvalid();
    expect(api.toast.error).not.toHaveBeenCalled();
  });

  it("holds Save on a figure that is not a number", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /^Mocha/ }));
    fireEvent.change(screen.getByLabelText("Protein (g)"), {
      target: { value: "-3" },
    });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Enter 0 or more.");
  });

  it("removes a food with Undo", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: /^Mocha/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "Remove from My foods" })
    );
    await waitFor(() =>
      expect(api.removeFavourite).toHaveBeenCalledWith("mocha")
    );
    expect(screen.queryByRole("button", { name: /^Mocha/ })).toBeNull();
    const [message, options] = api.toast.mock.calls[0];
    expect(message).toBe("Removed Mocha");
    await options.action.onClick();
    expect(api.restoreFavourite).toHaveBeenCalledWith(api.favourites[0]);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^Mocha/ })).toBeInTheDocument()
    );
  });

  it("says what the pantry is for when it is empty", () => {
    api.favourites = [];
    renderPage();
    expect(
      screen.getByText("No saved foods or recipes yet")
    ).toBeInTheDocument();
  });

  it("shows an error with Try again instead of empty state when the read fails", () => {
    api.favourites = [];
    api.error = "Couldn’t load your saved foods.";
    renderPage();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn’t load your foods"
    );
    expect(screen.queryByText("No saved foods or recipes yet")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(api.retry).toHaveBeenCalledOnce();
  });

  it("creates a custom food via New food", async () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "New food" }));
    const nameInput = await screen.findByLabelText("Name");
    fireEvent.change(nameInput, { target: { value: "Protein oats" } });
    fireEvent.change(screen.getByLabelText("Calories (kcal)"), {
      target: { value: "420" },
    });
    fireEvent.change(screen.getByLabelText("Protein (g)"), {
      target: { value: "35" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save food" }));

    await waitFor(() =>
      expect(api.saveCustomFood).toHaveBeenCalledWith({
        name: "Protein oats",
        servingSize: "1 serving",
        calories: 420,
        protein: 35,
        carbs: 0,
        fat: 0,
      })
    );
  });

  it("groups kept foods and recipes above logged foods and opens RecipeBuilderSheet for recipes", async () => {
    api.favourites = [
      food("mocha", "Mocha", 230),
      food("chilli", "Turkey chilli", 500, {
        servingSize: "1 serving",
        kind: "recipe",
        pinned: true,
        recipe: {
          servings: 4,
          cookedWeightGrams: 1600,
          ingredients: [
            {
              name: "Turkey mince",
              calories: 1200,
              protein: 120,
              carbs: 0,
              fat: 40,
            },
            {
              name: "Kidney beans",
              calories: 800,
              protein: 40,
              carbs: 160,
              fat: 8,
            },
          ],
        },
      }),
    ];
    renderPage();

    expect(screen.getByText("Saved by hand")).toBeInTheDocument();
    expect(screen.getByText("1 logged food")).toBeInTheDocument();
    expect(
      screen.getByText(/Recipe · 4 servings · 1600 g pot · 500 kcal/)
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Turkey chilli/ }));
    expect(await screen.findByLabelText("Recipe name")).toHaveValue(
      "Turkey chilli"
    );
  });

  it("filters larger pantries by search query (including recipe ingredients) and category", () => {
    api.favourites = [
      food("mocha", "Mocha", 230),
      food("flat", "Flat white", 120),
      food("oats", "Protein oats", 420, { kind: "custom", pinned: true }),
      food("chilli", "Turkey chilli", 500, {
        servingSize: "1 serving",
        kind: "recipe",
        pinned: true,
        recipe: {
          servings: 4,
          ingredients: [
            {
              name: "Kidney beans",
              calories: 800,
              protein: 40,
              carbs: 160,
              fat: 8,
            },
          ],
        },
      }),
    ];
    renderPage();

    const search = screen.getByLabelText("Search your foods");
    fireEvent.change(search, { target: { value: "kidney" } });
    expect(
      screen.getByRole("button", { name: /^Turkey chilli/ })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Mocha/ })).toBeNull();

    fireEvent.change(search, { target: { value: "zzzz" } });
    expect(screen.getByText("No matching foods")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getByRole("button", { name: /^Mocha/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Recipes" }));
    expect(
      screen.getByRole("button", { name: /^Turkey chilli/ })
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Protein oats/ })).toBeNull();
  });
});
