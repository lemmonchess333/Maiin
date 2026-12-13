import { useState } from "react";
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
import type { GroceryItem } from "@/lib/groceryList";
import GroceryListSheet from "../GroceryListSheet";

vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
const toastSpy = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({ toast: toastSpy }));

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
    ingredients: [
      {
        name: "Turkey mince",
        servingSize: "500g",
        calories: 800,
        protein: 110,
        carbs: 0,
        fat: 25,
      },
      {
        name: "Kidney beans",
        servingSize: "400g",
        calories: 400,
        protein: 28,
        carbs: 70,
        fat: 2,
      },
    ],
  },
};

function Harness({ initial = [] as GroceryItem[] }) {
  const [items, setItems] = useState<GroceryItem[]>(initial);
  return (
    <GroceryListSheet
      open
      onClose={vi.fn()}
      items={items}
      onChange={setItems}
      favourites={[savedRecipe]}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("GroceryListSheet", () => {
  it("adds ingredients from saved recipes, lets users add & tick off staples, clear picked up, and copy list", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    render(<Harness />);

    expect(screen.getByText("Your grocery list is empty")).toBeInTheDocument();

    // 1-tap add from saved recipe
    fireEvent.click(screen.getByRole("button", { name: /Turkey chilli/i }));
    expect(screen.getByText("Turkey mince")).toBeInTheDocument();
    expect(screen.getByText("Kidney beans")).toBeInTheDocument();

    // Quick-add manual item
    fireEvent.change(screen.getByLabelText("Add grocery item"), {
      target: { value: "Greek yogurt" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Add item to grocery list" })
    );
    expect(screen.getByText("Greek yogurt")).toBeInTheDocument();

    // Tick off an item and clear picked up
    fireEvent.click(screen.getByRole("checkbox", { name: /Turkey mince/i }));
    expect(
      screen.getByRole("checkbox", { name: /Turkey mince/i })
    ).toHaveAttribute("aria-checked", "true");

    // Copy list
    fireEvent.click(screen.getByRole("button", { name: /Copy list/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(writeText.mock.calls[0][0]).toContain("Kidney beans (400g)");

    // Clear picked up removes Turkey mince only
    fireEvent.click(screen.getByRole("button", { name: "Clear picked up" }));
    expect(screen.queryByText("Turkey mince")).toBeNull();
    expect(screen.getByText("Kidney beans")).toBeInTheDocument();
  });
});
