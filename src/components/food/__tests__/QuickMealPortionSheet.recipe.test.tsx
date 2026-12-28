import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { QuickAddItem } from "@/lib/quickAddOrder";
import { groupText } from "@/test/localeGrouping";
import QuickMealPortionSheet from "../QuickMealPortionSheet";

const weighedRecipeMeal: QuickAddItem = {
  key: "chilli",
  name: "Beef chilli",
  cal: 500,
  pro: 30,
  carb: 47.5,
  fat: 18.5,
  portionSize: "1 serving",
  favouriteId: "beef_chilli",
  kind: "recipe",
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

afterEach(cleanup);

/** The calories lead, large; the macros are named under them. */
function expectFigures(calories: number, protein: string) {
  expect(screen.getByText(groupText(calories))).toBeInTheDocument();
  expect(screen.getByText("Protein").parentElement).toHaveTextContent(protein);
}

describe("QuickMealPortionSheet — recipe portions", () => {
  it("switches between Servings and Grams for a weighed cooked pot and logs exact gram-scaled macros", async () => {
    const onLog = vi.fn().mockResolvedValue(true);
    const onClose = vi.fn();

    render(
      <QuickMealPortionSheet
        meal={weighedRecipeMeal}
        slot="dinner"
        onClose={onClose}
        onLog={onLog}
      />
    );

    // Defaults to 1 serving (500 kcal)
    expect(screen.getByLabelText("Servings")).toHaveValue("1");
    expectFigures(500, "30g");

    // Switch to Grams — defaults to 1 serving's gram share (2000 / 4 = 500 g)
    fireEvent.click(screen.getByRole("radio", { name: "Grams" }));
    expect(screen.getByLabelText("Portion weight (g)")).toHaveValue("500");

    // Weigh out a 250 g bowl (half of one serving = 250 kcal, 15g P)
    fireEvent.change(screen.getByLabelText("Portion weight (g)"), {
      target: { value: "250" },
    });
    expectFigures(250, "15g");

    fireEvent.click(screen.getByRole("button", { name: "Log this portion" }));
    await waitFor(() => expect(onLog).toHaveBeenCalledOnce());
    expect(onLog).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Beef chilli",
        cal: 250,
        pro: 15,
        carb: 23.8,
        fat: 9.3,
        portionSize: "250 g",
      }),
      "dinner"
    );
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("omits the Grams switch when a recipe has no cooked pot weight and scales by servings", async () => {
    const unweighed: QuickAddItem = {
      ...weighedRecipeMeal,
      recipe: {
        servings: 4,
        ingredients: weighedRecipeMeal.recipe!.ingredients,
      },
    };
    const onLog = vi.fn().mockResolvedValue(true);

    render(
      <QuickMealPortionSheet
        meal={unweighed}
        slot="lunch"
        onClose={vi.fn()}
        onLog={onLog}
      />
    );

    expect(screen.queryByRole("radio", { name: "Grams" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Servings"), {
      target: { value: "1.5" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Log this portion" }));
    await waitFor(() => expect(onLog).toHaveBeenCalledOnce());
    expect(onLog).toHaveBeenCalledWith(
      expect.objectContaining({
        cal: 750,
        pro: 45,
        portionSize: "1.5 servings",
      }),
      "lunch"
    );
  });

  it("supports one-tap serving multipliers and ±50 g gram adjustments", () => {
    render(
      <QuickMealPortionSheet
        meal={weighedRecipeMeal}
        slot="dinner"
        onClose={vi.fn()}
        onLog={vi.fn().mockResolvedValue(true)}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "0.5×" }));
    expect(screen.getByLabelText("Servings")).toHaveValue("0.5");
    expectFigures(250, "15g");

    fireEvent.click(screen.getByRole("button", { name: "2×" }));
    expect(screen.getByLabelText("Servings")).toHaveValue("2");
    expectFigures(1000, "60g");

    fireEvent.click(screen.getByRole("radio", { name: "Grams" }));
    expect(screen.getByLabelText("Portion weight (g)")).toHaveValue("500");

    fireEvent.click(screen.getByRole("button", { name: "−50 g" }));
    expect(screen.getByLabelText("Portion weight (g)")).toHaveValue("450");

    fireEvent.click(screen.getByRole("button", { name: "+50 g" }));
    expect(screen.getByLabelText("Portion weight (g)")).toHaveValue("500");
  });
});
