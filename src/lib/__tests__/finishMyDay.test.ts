import { describe, expect, it } from "vitest";
import type { Meal } from "@/hooks/useMeals";
import { FOOD_DAY_KCAL } from "@/lib/foodDay";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { DayBudget } from "@/lib/portionLeft";
import {
  FINISH_MAX_GAP_SHARE,
  FINISH_MAX_SUGGESTIONS,
  FINISH_MIN_COVER,
  FINISH_MIN_FOOD_DAYS,
  FINISH_MIN_GAP_KCAL,
  FINISH_MIN_REPEAT_DAYS,
  FINISH_PORTIONS,
  FINISH_WINDOW_DAYS,
  finishCountText,
  finishGap,
  finishGapText,
  finishPortionText,
  finishRowText,
  finishSuggestions,
} from "../finishMyDay";

const TODAY = "2026-09-20";
const daysAgo = (n: number) =>
  localDateString(addLocalDays(parseLocalDate(TODAY), -n));

let nextId = 0;
const meal = (
  date: string,
  foodName: string,
  calories: number,
  protein: number,
  slot: Meal["meal"] = "dinner",
  portion = "1 serving"
): Meal => ({
  id: `m${nextId++}`,
  date,
  foodName,
  meal: slot,
  confidence: "manual",
  createdAt: null,
  totalCalories: calories,
  totalProtein: protein,
  totalCarbs: 0,
  totalFat: 0,
  items: [
    {
      name: foodName,
      portionSize: portion,
      calories,
      protein,
      carbs: 0,
      fat: 0,
    },
  ],
});

/** `days` food days ending yesterday, each one a full day of "Filler N":
 *  a different name every day, so none of it is ever a repeat. */
const foodDays = (days: number): Meal[] =>
  Array.from({ length: days }, (_, i) =>
    meal(daysAgo(i + 1), `Filler ${i}`, FOOD_DAY_KCAL + 400, 40, "lunch")
  );

/** A food logged on each of the given days ago. */
const repeated = (
  name: string,
  calories: number,
  protein: number,
  ago: number[],
  slot: Meal["meal"] = "dinner",
  portion = "1 serving"
): Meal[] =>
  ago.map((n) => meal(daysAgo(n), name, calories, protein, slot, portion));

/** A 2,400 kcal day with `left` kcal and `proteinLeft` g still to eat. */
const day = (left: number, proteinLeft = 0): DayBudget => ({
  calories: 2400 - left,
  protein: 150 - proteinLeft,
  calorieTarget: 2400,
  proteinTarget: 150,
});

describe("what the day has left", () => {
  it("is the calories and protein still to eat", () => {
    expect(finishGap(day(620, 45))).toEqual({ calories: 620, protein: 45 });
  });

  it("names no protein once the protein is in", () => {
    expect(finishGap({ ...day(620), protein: 190 })).toEqual({
      calories: 620,
      protein: 0,
    });
  });

  it("has nothing to say without a calorie target", () => {
    expect(finishGap(null)).toBeNull();
    expect(finishGap({ ...day(620), calorieTarget: 0 })).toBeNull();
  });

  it("waits until the day is well under way", () => {
    const most = Math.round(2400 * FINISH_MAX_GAP_SHARE);
    expect(finishGap(day(most))).not.toBeNull();
    expect(finishGap(day(most + 1))).toBeNull();
    // Nothing logged yet: the whole day is left.
    expect(finishGap(day(2400))).toBeNull();
  });

  it("stops once the day is all but done, or over", () => {
    expect(finishGap(day(FINISH_MIN_GAP_KCAL))).not.toBeNull();
    expect(finishGap(day(FINISH_MIN_GAP_KCAL - 1))).toBeNull();
    expect(finishGap(day(-200))).toBeNull();
  });
});

describe("what fits", () => {
  it("offers the person's own repeated foods, each within what is left", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      ...repeated("Chicken and rice", 560, 48, [2, 5, 9]),
      ...repeated("Greek yoghurt", 180, 20, [1, 3], "snacks", "1 pot"),
      ...repeated("Pizza", 900, 35, [4, 8]),
    ];
    const found = finishSuggestions(history, TODAY, day(620, 45), "dinner");
    expect(found.map((s) => s.food.name)).toEqual([
      "Chicken and rice",
      "Greek yoghurt",
      "Pizza",
    ]);
    for (const s of found) expect(s.calories).toBeLessThanOrEqual(620);
    // 560 of 620 kcal and all 45 g of protein at one portion.
    expect(found[0]).toMatchObject({ portions: 1, calories: 560, protein: 48 });
    // Two pots close more of both than one.
    expect(found[1]).toMatchObject({ portions: 2, calories: 360, protein: 40 });
    // A whole pizza would take the day over; half fits.
    expect(found[2]).toMatchObject({ portions: 0.5, calories: 450 });
  });

  it("offers nothing before a week of food is logged", () => {
    const foods = repeated("Chicken and rice", 560, 48, [2, 5]);
    expect(
      finishSuggestions(
        [...foodDays(FINISH_MIN_FOOD_DAYS - 1), ...foods],
        TODAY,
        day(620, 45),
        "dinner"
      )
    ).toEqual([]);
    expect(
      finishSuggestions(
        [...foodDays(FINISH_MIN_FOOD_DAYS), ...foods],
        TODAY,
        day(620, 45),
        "dinner"
      )
    ).toHaveLength(1);
  });

  it("does not count a day of a coffee as a day of food", () => {
    const coffees = Array.from({ length: 10 }, (_, i) =>
      meal(daysAgo(i + 1), `Coffee ${i}`, 120, 4)
    );
    expect(
      finishSuggestions(
        [...coffees, ...repeated("Chicken and rice", 560, 48, [2, 5])],
        TODAY,
        day(620, 45),
        "dinner"
      )
    ).toEqual([]);
  });

  it("offers a food only once it has been logged on two days", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      // Twice on one day is still one day.
      ...repeated("Birthday cake", 400, 5, [3, 3]),
      ...repeated("Chicken and rice", 560, 48, [2, 5]),
    ];
    expect(FINISH_MIN_REPEAT_DAYS).toBe(2);
    expect(
      finishSuggestions(history, TODAY, day(620, 45), "dinner").map(
        (s) => s.food.name
      )
    ).toEqual(["Chicken and rice"]);
  });

  it("leaves out a food already logged today", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      ...repeated("Chicken and rice", 560, 48, [2, 5]),
      ...repeated("Greek yoghurt", 180, 20, [1, 3]),
      meal(TODAY, "chicken and rice ", 560, 48, "lunch"),
    ];
    expect(
      finishSuggestions(history, TODAY, day(620, 45), "dinner").map(
        (s) => s.food.name
      )
    ).toEqual(["Greek yoghurt"]);
  });

  it("never offers a portion that takes the day over", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      // The smallest portion tried is still more than what is left.
      ...repeated("Pizza", 900, 35, [4, 8]),
    ];
    expect(900 * Math.min(...FINISH_PORTIONS)).toBeGreaterThan(400);
    expect(finishSuggestions(history, TODAY, day(400, 20), "dinner")).toEqual(
      []
    );
  });

  it("does not offer a food too small to matter", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      ...repeated("Black coffee", 5, 0, [1, 2, 3, 4]),
    ];
    expect(5 * Math.max(...FINISH_PORTIONS)).toBeLessThan(
      620 * FINISH_MIN_COVER
    );
    expect(finishSuggestions(history, TODAY, day(620, 45), "dinner")).toEqual(
      []
    );
  });

  it("offers three at most", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      ...["A", "B", "C", "D", "E"].flatMap((name, i) =>
        repeated(`Meal ${name}`, 400 + i * 20, 30, [2, 5])
      ),
    ];
    expect(
      finishSuggestions(history, TODAY, day(620, 45), "dinner")
    ).toHaveLength(FINISH_MAX_SUGGESTIONS);
  });

  it("prefers, between equal fits, the food usually eaten at this meal", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      ...repeated("Porridge", 500, 30, [2, 5], "breakfast"),
      ...repeated("Stir fry", 500, 30, [3, 6], "dinner"),
    ];
    const names = (slot: Meal["meal"] & string) =>
      finishSuggestions(history, TODAY, day(620, 45), slot).map(
        (s) => s.food.name
      );
    expect(names("dinner")).toEqual(["Stir fry", "Porridge"]);
    expect(names("breakfast")).toEqual(["Porridge", "Stir fry"]);
  });

  it("prefers the food that closes the protein when the calories are equal", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      ...repeated("Pasta", 500, 12, [2, 5]),
      ...repeated("Tuna wrap", 500, 42, [3, 6]),
    ];
    expect(
      finishSuggestions(history, TODAY, day(620, 45), "dinner").map(
        (s) => s.food.name
      )
    ).toEqual(["Tuna wrap", "Pasta"]);
  });

  it("uses the portion and figures a food was last logged with", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      meal(daysAgo(6), "Chicken and rice", 700, 55, "dinner", "1 large bowl"),
      meal(daysAgo(2), "Chicken and rice", 560, 48, "dinner", "1 bowl"),
    ];
    const [first] = finishSuggestions(history, TODAY, day(620, 45), "dinner");
    expect(first.food.portionSize).toBe("1 bowl");
    expect(first.calories).toBe(560);
  });

  it("reads no further back than its window, and nothing after the day", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      ...repeated("Old favourite", 500, 30, [
        FINISH_WINDOW_DAYS + 1,
        FINISH_WINDOW_DAYS + 3,
      ]),
      meal(daysAgo(-1), "Tomorrow's lunch", 500, 30),
      meal(daysAgo(-2), "Tomorrow's lunch", 500, 30),
    ];
    expect(finishSuggestions(history, TODAY, day(620, 45), "dinner")).toEqual(
      []
    );
  });

  it("skips deleted meals, unnamed meals and quick adds", () => {
    const history: Meal[] = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      ...repeated("Gone", 500, 30, [2, 5]).map((m) => ({
        ...m,
        deletedAt: new Date(),
      })),
      ...repeated("Quick add", 500, 30, [2, 5]),
      ...repeated("  ", 500, 30, [2, 5]),
    ];
    expect(finishSuggestions(history, TODAY, day(620, 45), "dinner")).toEqual(
      []
    );
  });

  it("offers nothing when the day has no gap worth filling", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      ...repeated("Chicken and rice", 560, 48, [2, 5]),
    ];
    expect(finishSuggestions(history, TODAY, day(100), "dinner")).toEqual([]);
    expect(finishSuggestions(history, TODAY, day(2400), "dinner")).toEqual([]);
    expect(finishSuggestions(history, TODAY, null, "dinner")).toEqual([]);
  });
});

describe("the words", () => {
  it("says what is left as the food surface does", () => {
    expect(finishGapText({ calories: 620, protein: 45 })).toBe(
      "620 kcal and 45g protein left"
    );
    expect(finishGapText({ calories: 620, protein: 0 })).toBe("620 kcal left");
  });

  it("counts the foods on the row, one or many", () => {
    expect(finishCountText(1)).toBe("1 food you’ve logged before");
    expect(finishCountText(3)).toBe("3 foods you’ve logged before");
  });

  it("shows a portion as the diary will once it is logged", () => {
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      ...repeated("Greek yoghurt", 180, 20, [1, 3], "snacks", "1 pot"),
    ];
    const [yoghurt] = finishSuggestions(history, TODAY, day(620, 45), "snacks");
    expect(finishPortionText(yoghurt)).toBe("2 × 1 pot");
    expect(finishRowText(yoghurt)).toBe("360 kcal · 40g protein · 2 × 1 pot");
    expect(finishPortionText({ ...yoghurt, portions: 1 })).toBe("1 pot");
  });

  it("shows no portion for one whole meal of several foods", () => {
    const base = meal(daysAgo(2), "Eggs on toast", 480, 30);
    const several: Meal = {
      ...base,
      items: [
        { ...base.items[0], name: "Eggs", calories: 280, protein: 24 },
        { ...base.items[0], name: "Toast", calories: 200, protein: 6 },
      ],
    };
    const history = [
      ...foodDays(FINISH_MIN_FOOD_DAYS),
      several,
      { ...several, id: "again", date: daysAgo(4) },
    ];
    const [eggs] = finishSuggestions(history, TODAY, day(620, 45), "dinner");
    expect(eggs.portions).toBe(1);
    expect(finishPortionText(eggs)).toBeNull();
    expect(finishRowText(eggs)).toBe("480 kcal · 30g protein");
    expect(finishPortionText({ ...eggs, portions: 0.5 })).toBe("0.5 × 1 meal");
  });
});
