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
import MyFoodsSheet from "../MyFoodsSheet";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

const learnedFood: FoodFavourite = {
  id: "coffee",
  name: "Flat white",
  calories: 120,
  protein: 7,
  carbs: 10,
  fat: 6,
  servingSize: "1 cup",
  lastUsed: Timestamp.fromMillis(0),
  useCount: 4,
  timeOfDay: "morning",
  source: "manual",
};

const customFood: FoodFavourite = {
  id: "protein_oats",
  name: "Protein oats",
  calories: 420,
  protein: 35,
  carbs: 48,
  fat: 9,
  servingSize: "1 bowl",
  lastUsed: Timestamp.fromMillis(0),
  useCount: 2,
  timeOfDay: "any",
  source: "manual",
  kind: "custom",
  pinned: true,
};

const savedRecipe: FoodFavourite = {
  id: "turkey_chilli",
  name: "Turkey chilli",
  calories: 500,
  protein: 40,
  carbs: 45,
  fat: 14,
  servingSize: "1 serving",
  lastUsed: Timestamp.fromMillis(0),
  useCount: 3,
  timeOfDay: "any",
  source: "manual",
  kind: "recipe",
  pinned: true,
  recipe: {
    servings: 4,
    cookedWeightGrams: 1600,
    ingredients: [
      { name: "Turkey mince", calories: 1200, protein: 120, carbs: 0, fat: 40 },
      { name: "Kidney beans", calories: 800, protein: 40, carbs: 180, fat: 16 },
    ],
  },
};

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("MyFoodsSheet", () => {
  it("lists only kept custom foods and recipes (excluding learned foods) and wires Log, portion, edit, and create actions", async () => {
    const onLog = vi.fn().mockResolvedValue(true);
    const onChoosePortion = vi.fn();
    const onCreateCustomFood = vi.fn();
    const onCreateRecipe = vi.fn();
    const onEdit = vi.fn();
    const onClose = vi.fn();

    render(
      <MyFoodsSheet
        open
        favourites={[learnedFood, customFood, savedRecipe]}
        onClose={onClose}
        onLog={onLog}
        onChoosePortion={onChoosePortion}
        onCreateCustomFood={onCreateCustomFood}
        onCreateRecipe={onCreateRecipe}
        onEdit={onEdit}
      />
    );

    expect(screen.queryByText("Flat white")).toBeNull();
    expect(screen.getByText("Protein oats")).toBeInTheDocument();
    expect(screen.getByText("Turkey chilli")).toBeInTheDocument();
    expect(
      screen.getByText("Recipe · 4 servings · 1600 g pot")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Change portion for Turkey chilli" })
    );
    expect(onChoosePortion).toHaveBeenCalledWith(savedRecipe);

    fireEvent.click(screen.getByRole("button", { name: "Edit Protein oats" }));
    expect(onEdit).toHaveBeenCalledWith(customFood);

    fireEvent.click(screen.getByRole("button", { name: "New food" }));
    expect(onCreateCustomFood).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "New recipe" }));
    expect(onCreateRecipe).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole("button", { name: "Log Turkey chilli" }));
    await waitFor(() => expect(onLog).toHaveBeenCalledWith(savedRecipe));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("with nothing saved, says what it is for and how to start, and lists nothing", () => {
    render(
      <MyFoodsSheet
        open
        favourites={[learnedFood]}
        onClose={vi.fn()}
        onLog={vi.fn()}
        onChoosePortion={vi.fn()}
        onCreateCustomFood={vi.fn()}
        onCreateRecipe={vi.fn()}
        onEdit={vi.fn()}
      />
    );

    expect(
      screen.getByText("Save a food or recipe once, then log it in one tap.")
    ).toBeInTheDocument();
    for (const name of ["New food", "New recipe"])
      expect(screen.getByRole("button", { name })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /^Log / })).toBeNull();
    expect(screen.queryByText(/No saved foods/)).toBeNull();
  });

  it("shows the Grocery list trigger with unchecked item count when wired", () => {
    const onOpenGroceryList = vi.fn();
    render(
      <MyFoodsSheet
        open
        favourites={[savedRecipe]}
        onClose={vi.fn()}
        onLog={vi.fn()}
        onChoosePortion={vi.fn()}
        onCreateCustomFood={vi.fn()}
        onCreateRecipe={vi.fn()}
        onEdit={vi.fn()}
        onOpenGroceryList={onOpenGroceryList}
        groceryCount={4}
      />
    );

    const groceryBtn = screen.getByRole("button", { name: /Grocery list/i });
    expect(groceryBtn).toHaveTextContent("4 to buy");
    fireEvent.click(groceryBtn);
    expect(onOpenGroceryList).toHaveBeenCalledOnce();
  });
});
