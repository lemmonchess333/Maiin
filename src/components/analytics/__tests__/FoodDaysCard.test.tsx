import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import FoodDaysCard from "../FoodDaysCard";
import type { FoodDaysReading } from "@/lib/foodDays";
import { formatCalories } from "@/utils/formatNutrition";

/**
 * How the days went (DS3): days counted against each day's own target,
 * the weekend against the week, protein per kilogram. A row with nothing
 * to count is left out, never "0 of 0".
 */

const READING: FoodDaysReading = {
  calories: { onTarget: 17, judged: 25 },
  protein: { met: 12, judged: 25 },
  weekendCalories: 2650,
  weekdayCalories: 2080,
  averageProtein: 150,
};

const rowText = (label: string) =>
  screen.getByText(label).closest("li")?.textContent;

describe("FoodDaysCard", () => {
  it("counts the days on target, and protein met", () => {
    render(<FoodDaysCard reading={READING} proteinPerKg={1.97} />);
    expect(rowText("Calories on target")).toBe(
      "Calories on target17 of 25 days"
    );
    expect(rowText("Protein target met")).toBe(
      "Protein target met12 of 25 days"
    );
  });

  it("sets the weekend beside the week, in the page's own figures", () => {
    render(<FoodDaysCard reading={READING} proteinPerKg={null} />);
    // Row text is raw textContent, so it carries the runtime's grouping
    // as the formatter wrote it (fr-FR's U+202F included).
    expect(rowText("Weekend days")).toBe(
      `Weekend days${formatCalories(2650)} kcal`
    );
    expect(rowText("Weekdays")).toBe(`Weekdays${formatCalories(2080)} kcal`);
  });

  it("gives protein per kilogram, when there is a weight to divide by", () => {
    const { unmount } = render(
      <FoodDaysCard reading={READING} proteinPerKg={1.97} />
    );
    expect(rowText("Protein")).toBe("Protein2.0 g per kg of body weight");
    unmount();
    render(<FoodDaysCard reading={READING} proteinPerKg={null} />);
    expect(screen.queryByText("Protein")).toBeNull();
  });

  it("leaves out what it cannot count, and itself when that is everything", () => {
    const bare: FoodDaysReading = {
      calories: { onTarget: 0, judged: 0 },
      protein: { met: 0, judged: 0 },
      weekendCalories: null,
      weekdayCalories: null,
      averageProtein: null,
    };
    const { container } = render(
      <FoodDaysCard reading={bare} proteinPerKg={null} />
    );
    expect(container).toBeEmptyDOMElement();
  });
});

/* The rows come from three reads. Waiting for all of them, the section
   arrived late and whole, above two cards it pushed about 265 px down.
   It is drawn with the meals now, and the rows the days' targets fill
   hold their places until those land. */
describe("FoodDaysCard while the days' targets are read", () => {
  const MEALS_ONLY: FoodDaysReading = {
    calories: { onTarget: 0, judged: 0 },
    protein: { met: 0, judged: 0 },
    weekendCalories: 2650,
    weekdayCalories: 2080,
    averageProtein: 150,
  };

  it("holds the two target rows where they will stand, named, figures to come", () => {
    render(
      <FoodDaysCard reading={MEALS_ONLY} proteinPerKg={null} targetsPending />
    );
    const labels = screen
      .getAllByRole("listitem")
      .map((li) => li.firstElementChild?.textContent);
    expect(labels).toEqual([
      "Calories on target",
      "Protein target met",
      "Weekend days",
      "Weekdays",
    ]);
    // The figures are placeholders: nothing is read out, and no count is
    // claimed.
    const held = screen.getAllByTestId("food-days-pending");
    expect(held).toHaveLength(2);
    for (const figure of held) {
      for (const part of figure.children) {
        expect(part).toHaveAttribute("aria-hidden", "true");
        expect(part.className).toMatch(/\btext-transparent\b/);
      }
    }
  });

  it("sets a held figure in the type of the figure it stands for", () => {
    // A row is as tall as its largest type, so the placeholder carries
    // the figure's own.
    const { unmount } = render(
      <FoodDaysCard reading={MEALS_ONLY} proteinPerKg={null} targetsPending />
    );
    const held = screen.getAllByTestId("food-days-pending")[0];
    const heldType = held.firstElementChild!.className;
    unmount();
    render(<FoodDaysCard reading={READING} proteinPerKg={null} />);
    const real = screen.getByText("17");
    for (const token of real.className.split(" ")) {
      if (/^(text-(xs|sm|base)|font-)/.test(token))
        expect(heldType.split(" ")).toContain(token);
    }
    expect(held.className).toMatch(/\btext-sm\b/);
    expect(real.parentElement!.className).toMatch(/\btext-sm\b/);
  });

  it("gives the rows their counts when the targets land, in the same places", () => {
    const view = render(
      <FoodDaysCard reading={MEALS_ONLY} proteinPerKg={null} targetsPending />
    );
    view.rerender(<FoodDaysCard reading={READING} proteinPerKg={null} />);
    expect(screen.queryByTestId("food-days-pending")).toBeNull();
    expect(
      screen
        .getAllByRole("listitem")
        .map((li) => li.firstElementChild?.textContent)
    ).toEqual([
      "Calories on target",
      "Protein target met",
      "Weekend days",
      "Weekdays",
    ]);
    expect(rowText("Calories on target")).toBe(
      "Calories on target17 of 25 days"
    );
  });

  it("holds nothing for a range with no finished food day", () => {
    // No day to judge, so the rows will not come.
    const none: FoodDaysReading = {
      ...MEALS_ONLY,
      weekendCalories: null,
      weekdayCalories: null,
      averageProtein: null,
    };
    const { container } = render(
      <FoodDaysCard reading={none} proteinPerKg={null} targetsPending />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("holds nothing once the targets are in", () => {
    render(<FoodDaysCard reading={MEALS_ONLY} proteinPerKg={null} />);
    expect(screen.queryByTestId("food-days-pending")).toBeNull();
    expect(screen.queryByText("Calories on target")).toBeNull();
  });
});
