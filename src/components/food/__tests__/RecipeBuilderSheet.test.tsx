import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase/firestore";
import type { FoodFavourite } from "@/hooks/useFoodFavourites";
import RecipeBuilderSheet from "../RecipeBuilderSheet";

const mocks = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: mocks.toast }));

const pantryOats: FoodFavourite = {
  id: "oats_pantry",
  name: "Jumbo oats",
  calories: 300,
  protein: 10,
  carbs: 54,
  fat: 5,
  fiber: 8,
  servingSize: "80 g",
  lastUsed: Timestamp.fromMillis(0),
  useCount: 5,
  timeOfDay: "morning",
  source: "manual",
  kind: "custom",
  pinned: true,
};

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("RecipeBuilderSheet", () => {
  it("builds a multi-ingredient recipe from pantry + manual input, previews per-serving and per-100g, and saves", async () => {
    const onSave = vi.fn().mockResolvedValue("saved");
    const onClose = vi.fn();

    render(
      <RecipeBuilderSheet
        open
        favourites={[pantryOats]}
        onClose={onClose}
        onSave={onSave}
      />
    );

    fireEvent.change(screen.getByLabelText("Recipe name"), {
      target: { value: "Baked protein oats" },
    });
    fireEvent.change(screen.getByLabelText("Servings"), {
      target: { value: "2" },
    });
    fireEvent.change(screen.getByLabelText("Cooked weight (g)"), {
      target: { value: "500" },
    });

    // Search and add from user's pantry
    fireEvent.change(screen.getByLabelText("Search ingredients"), {
      target: { value: "jumbo" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add Jumbo oats" }));

    // Add a second ingredient manually
    fireEvent.click(screen.getByRole("button", { name: "Add manually" }));
    fireEvent.change(screen.getByLabelText("Ingredient name"), {
      target: { value: "Whey scoop" },
    });
    fireEvent.change(screen.getByLabelText("Amount in pot"), {
      target: { value: "60 g" },
    });
    fireEvent.change(screen.getByLabelText("Calories (kcal)"), {
      target: { value: "240" },
    });
    fireEvent.change(screen.getByLabelText("Protein (g)"), {
      target: { value: "48" },
    });
    fireEvent.change(screen.getByLabelText("Carbs (g)"), {
      target: { value: "4" },
    });
    fireEvent.change(screen.getByLabelText("Fat (g)"), {
      target: { value: "3" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add ingredient" }));

    // Live totals: pot = 540 kcal, 2 servings => 270 kcal/serving; 500 g pot => 108 kcal/100g
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === "SPAN" &&
          /^270\s+kcal$/.test(el.textContent?.trim() ?? "")
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/Per 100 g: 108 kcal/)).toBeInTheDocument();

    // Bump Jumbo oats from 1× to 1.5× (+150 kcal => pot 690 kcal => 345 kcal/serving)
    fireEvent.click(
      screen.getByRole("button", { name: "Increase Jumbo oats" })
    );
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === "SPAN" &&
          /^345\s+kcal$/.test(el.textContent?.trim() ?? "")
      )
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save recipe" }));

    await waitFor(() => expect(onSave).toHaveBeenCalledOnce());
    const saved = onSave.mock.calls[0][0];
    expect(saved.name).toBe("Baked protein oats");
    expect(saved.recipe.servings).toBe(2);
    expect(saved.recipe.cookedWeightGrams).toBe(500);
    expect(saved.recipe.ingredients).toHaveLength(2);
    expect(saved.perServing.calories).toBe(345);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("can pick ingredients from the built-in food library", () => {
    render(
      <RecipeBuilderSheet
        open
        favourites={[]}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText("Search ingredients"), {
      target: { value: "banana" },
    });
    const addBanana = screen.getByRole("button", { name: /^Add Banana/i });
    fireEvent.click(addBanana);
    expect(screen.getByText("Ingredients (1)")).toBeInTheDocument();
  });

  it("keeps Save recipe disabled until a name and at least one ingredient are present", () => {
    render(
      <RecipeBuilderSheet
        open
        favourites={[]}
        onClose={vi.fn()}
        onSave={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText("Recipe name"), {
      target: { value: "Empty pot" },
    });
    expect(screen.getByRole("button", { name: "Save recipe" })).toBeDisabled();
  });
});
