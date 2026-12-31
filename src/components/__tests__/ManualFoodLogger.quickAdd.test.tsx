/**
 * Quick add needs no name (Mob2, call 4): "about 400 kcal at the café" is
 * logged as calories, saved under "Quick add", and kept out of the pantry,
 * where it would come back as a food to repeat. A product's form still
 * asks for the product's name.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";

const createMealEntry = vi.fn();
const notifyMealsLogged = vi.fn();
const addFavourite = vi.fn();

vi.mock("@/lib/mealEntry", () => ({
  createMealEntry: (...args: unknown[]) => createMealEntry(...args),
  notifyMealsLogged: (...args: unknown[]) => notifyMealsLogged(...args),
}));
vi.mock("@/lib/auth", () => ({ useUid: () => "u1" }));
vi.mock("@/hooks/useFoodFavourites", () => ({
  useFoodFavourites: () => ({ addFavourite }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import { ManualFoodLogger } from "@/components/ManualFoodLogger";
import { toast } from "@/lib/toast";

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  createMealEntry.mockResolvedValue({ id: "m1" });
});

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe("ManualFoodLogger — Quick add", () => {
  it("is titled Quick add and says the name is optional", () => {
    render(<ManualFoodLogger open onClose={vi.fn()} />);
    expect(screen.getByText("Quick add")).toBeInTheDocument();
    expect(screen.getByText("Name (optional)")).toBeInTheDocument();
  });

  it("asks for the calories first and the name last", () => {
    render(<ManualFoodLogger open onClose={vi.fn()} />);
    const ids = Array.from(document.querySelectorAll("input")).map((i) => i.id);
    expect(ids[0]).toBe("manual-macro-calories");
    expect(ids.at(-1)).toBe("manual-food-name");
  });

  it("logs calories with no name as Quick add, and keeps it out of the pantry", async () => {
    render(<ManualFoodLogger open onClose={vi.fn()} />);
    type("Calories (kcal)", "400");
    const log = screen.getByRole("button", { name: /log meal/i });
    expect(log).toBeEnabled();
    fireEvent.click(log);
    await waitFor(() => expect(createMealEntry).toHaveBeenCalledTimes(1));
    const [, entry] = createMealEntry.mock.calls[0];
    expect(entry.foodName).toBe("Quick add");
    expect(entry.items[0]).toMatchObject({ name: "Quick add", calories: 400 });
    expect(entry.totalCalories).toBe(400);
    expect(addFavourite).not.toHaveBeenCalled();
  });

  it("still files a named entry in the pantry", async () => {
    render(<ManualFoodLogger open onClose={vi.fn()} />);
    type("Meal name", "Flat white");
    type("Calories (kcal)", "120");
    fireEvent.click(screen.getByRole("button", { name: /log meal/i }));
    await waitFor(() => expect(addFavourite).toHaveBeenCalledTimes(1));
    expect(createMealEntry.mock.calls[0][1].foodName).toBe("Flat white");
  });

  it("a product's form still needs the product's name", () => {
    render(<ManualFoodLogger open onClose={vi.fn()} barcode="5000112548167" />);
    type("Calories (kcal)", "140");
    expect(screen.getByRole("button", { name: /log meal/i })).toBeDisabled();
  });

  // The fat on a packet, on a phone whose keypad has a comma.
  it.each(["3,5", "3.5"])(
    "logs %s g of fat as three and a half",
    async (fat) => {
      render(<ManualFoodLogger open onClose={vi.fn()} />);
      type("Calories (kcal)", "120");
      type("Fat (g)", fat);
      fireEvent.click(screen.getByRole("button", { name: /log meal/i }));
      await waitFor(() => expect(createMealEntry).toHaveBeenCalledTimes(1));
      const [, entry] = createMealEntry.mock.calls[0];
      expect(entry.totalFat).toBe(3.5);
      expect(entry.items[0].fat).toBe(3.5);
      expect(entry.totalProtein).toBe(0);
    }
  );

  it("is still blank with only a comma typed", () => {
    render(<ManualFoodLogger open onClose={vi.fn()} />);
    type("Calories (kcal)", ",");
    const log = screen.getByRole("button", { name: /log meal/i });
    expect(log).toBeDisabled();
    type("Calories (kcal)", ",5");
    expect(log).toBeEnabled();
  });

  it("says a figure below zero can’t be logged", () => {
    const error = vi.spyOn(toast, "error");
    render(<ManualFoodLogger open onClose={vi.fn()} />);
    type("Calories (kcal)", "120");
    type("Fat (g)", "-5");
    fireEvent.click(screen.getByRole("button", { name: /log meal/i }));
    expect(error).toHaveBeenCalledWith("Macros can’t be negative.", {
      id: "food-validation-error",
    });
    expect(createMealEntry).not.toHaveBeenCalled();
  });
});
