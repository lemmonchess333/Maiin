/**
 * The manual logger as a scanned product's details (F2d).
 *
 * A barcode the food database did not have used to end in a toast. Type
 * details opens this form for the product: the meal keeps the code, and
 * "Save to My foods", on by default, files the product under it so the
 * next scan of the same pack finds it.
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
const addFavourite = vi.fn();

vi.mock("@/lib/mealEntry", () => ({
  createMealEntry: (...args: unknown[]) => createMealEntry(...args),
  notifyMealsLogged: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ useUid: () => "u1" }));
vi.mock("@/hooks/useFoodFavourites", () => ({
  useFoodFavourites: () => ({ addFavourite }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));

import { ManualFoodLogger } from "@/components/ManualFoodLogger";

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  createMealEntry.mockResolvedValue({ id: "m1" });
});

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function fillProduct() {
  type("Product name", "Corner shop flapjack");
  type("Calories (kcal)", "320");
  type("Protein (g)", "5");
}

describe("ManualFoodLogger — a product the scan did not find", () => {
  it("files the product in the pantry under its barcode, with the switch on", async () => {
    const onSaved = vi.fn();
    render(
      <ManualFoodLogger
        open
        onClose={vi.fn()}
        onSaved={onSaved}
        barcode="5012345678900"
      />
    );
    expect(
      screen.getByRole("switch", { name: "Save to My foods" })
    ).toHaveAttribute("aria-checked", "true");
    fillProduct();
    fireEvent.click(screen.getByRole("button", { name: /log meal/i }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(createMealEntry.mock.calls[0][1]).toMatchObject({
      foodName: "Corner shop flapjack",
      totalCalories: 320,
      barcode: "5012345678900",
    });
    expect(addFavourite).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Corner shop flapjack",
        calories: 320,
        source: "barcode",
        barcode: "5012345678900",
      })
    );
  });

  it("keeps the pack’s 3,5 g as three and a half, for the next scan too", async () => {
    render(<ManualFoodLogger open onClose={vi.fn()} barcode="5012345678900" />);
    fillProduct();
    type("Fat (g)", "3,5");
    fireEvent.click(screen.getByRole("button", { name: /log meal/i }));
    await waitFor(() => expect(addFavourite).toHaveBeenCalledTimes(1));
    expect(addFavourite.mock.calls[0][0]).toMatchObject({ fat: 3.5 });
    expect(createMealEntry.mock.calls[0][1]).toMatchObject({ totalFat: 3.5 });
  });

  it("logs a one-off without filing it when the switch is off", async () => {
    const onSaved = vi.fn();
    render(
      <ManualFoodLogger
        open
        onClose={vi.fn()}
        onSaved={onSaved}
        barcode="5012345678900"
      />
    );
    fillProduct();
    fireEvent.click(screen.getByRole("switch", { name: "Save to My foods" }));
    fireEvent.click(screen.getByRole("button", { name: /log meal/i }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(createMealEntry).toHaveBeenCalledTimes(1);
    expect(addFavourite).not.toHaveBeenCalled();
  });

  it("opens with the name the database knew, and takes it away again", () => {
    const form = (barcode: string | null, productName?: string) => (
      <ManualFoodLogger
        open
        onClose={vi.fn()}
        barcode={barcode}
        productName={productName}
      />
    );
    const { rerender } = render(form(null));
    rerender(form("5012345678900", "Corner shop flapjack"));
    const name = () => screen.getByLabelText<HTMLInputElement>("Product name");
    expect(name()).toHaveValue("Corner shop flapjack");
    rerender(form("5099999999999", "Oat bites"));
    expect(name()).toHaveValue("Oat bites");
    rerender(form(null));
    expect(screen.getByLabelText("Meal name")).toHaveValue("");
    // A name the person wrote is theirs to keep.
    type("Meal name", "Porridge");
    rerender(form("5012345678900"));
    expect(name()).toHaveValue("Porridge");
  });

  it("does not log a named product with no figures; a 0 that was typed is one", async () => {
    render(
      <ManualFoodLogger
        open
        onClose={vi.fn()}
        barcode="5012345678900"
        productName="Sparkling water"
      />
    );
    const log = screen.getByRole("button", { name: /log meal/i });
    expect(log).toBeDisabled();
    // On the way to ",5": not a figure yet.
    type("Fat (g)", ",");
    expect(log).toBeDisabled();
    type("Calories (kcal)", "0");
    expect(log).toBeEnabled();
    fireEvent.click(log);
    await waitFor(() => expect(createMealEntry).toHaveBeenCalledTimes(1));
    expect(createMealEntry.mock.calls[0][1]).toMatchObject({
      foodName: "Sparkling water",
      totalCalories: 0,
    });
  });

  it("keeps the ordinary manual log as it was: no switch, no barcode", async () => {
    const onSaved = vi.fn();
    render(<ManualFoodLogger open onClose={vi.fn()} onSaved={onSaved} />);
    expect(screen.queryByRole("switch")).toBeNull();
    type("Meal name", "Porridge");
    type("Calories (kcal)", "300");
    fireEvent.click(screen.getByRole("button", { name: /log meal/i }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(createMealEntry.mock.calls[0][1]).not.toHaveProperty("barcode");
    expect(addFavourite).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Porridge", source: "manual" })
    );
    expect(addFavourite.mock.calls[0][0]).not.toHaveProperty("barcode");
  });
});
