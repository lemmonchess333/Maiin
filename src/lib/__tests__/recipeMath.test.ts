import { describe, expect, it } from "vitest";
import {
  formatRecipeSummary,
  isKeptFood,
  parseRecipeData,
  scaleRecipeIngredient,
  scaleRecipePortion,
  sumRecipeMacros,
  type RecipeData,
} from "../recipeMath";

const chilli: RecipeData = {
  servings: 4,
  cookedWeightGrams: 2000,
  ingredients: [
    { name: "Beef mince", calories: 1000, protein: 80, carbs: 0, fat: 70 },
    { name: "Kidney beans", calories: 400, protein: 28, carbs: 60, fat: 2, fiber: 24 },
    { name: "Rice", calories: 600, protein: 12, carbs: 130, fat: 2 },
  ],
};

describe("sumRecipeMacros", () => {
  it("adds every ingredient, treating junk as zero", () => {
    expect(sumRecipeMacros(chilli.ingredients)).toEqual({
      calories: 2000,
      protein: 120,
      carbs: 190,
      fat: 74,
      fiber: 24,
    });
    expect(
      sumRecipeMacros([
        { name: "x", calories: Number.NaN, protein: -5, carbs: 3, fat: 1 },
      ])
    ).toEqual({ calories: 0, protein: 0, carbs: 3, fat: 1, fiber: 0 });
  });
});

describe("scaleRecipePortion", () => {
  it("shares the pot by servings", () => {
    expect(scaleRecipePortion(chilli, { kind: "servings", count: 1 })).toEqual({
      calories: 500,
      protein: 30,
      carbs: 47.5,
      fat: 18.5,
      fiber: 6,
      servingSize: "1 serving",
    });
    expect(
      scaleRecipePortion(chilli, { kind: "servings", count: 0.5 }).calories
    ).toBe(250);
    expect(
      scaleRecipePortion(chilli, { kind: "servings", count: 2 }).servingSize
    ).toBe("2 servings");
  });

  it("weighs a portion off the cooked pot", () => {
    const bowl = scaleRecipePortion(chilli, { kind: "grams", grams: 250 });
    expect(bowl.calories).toBe(250);
    expect(bowl.protein).toBe(15);
    expect(bowl.servingSize).toBe("250 g");
  });

  it("falls back to one serving when the pot was never weighed", () => {
    const { cookedWeightGrams: _ignored, ...unweighed } = chilli;
    const bowl = scaleRecipePortion(unweighed, { kind: "grams", grams: 250 });
    expect(bowl.calories).toBe(500);
    expect(bowl.servingSize).toBe("1 serving");
  });
});

describe("parseRecipeData", () => {
  it("keeps a well-formed recipe", () => {
    expect(parseRecipeData(chilli)).toEqual(chilli);
  });

  it("reads anything unusable as absent", () => {
    expect(parseRecipeData(null)).toBeUndefined();
    expect(parseRecipeData({ servings: 2 })).toBeUndefined();
    expect(parseRecipeData({ servings: 2, ingredients: [{ calories: 3 }] })).toBeUndefined();
  });

  it("floors servings at one and drops a non-positive cooked weight", () => {
    expect(
      parseRecipeData({
        servings: 0,
        cookedWeightGrams: -10,
        ingredients: [{ name: "Oats", calories: 150, protein: 5, carbs: 27, fat: 3 }],
      })
    ).toEqual({
      servings: 1,
      ingredients: [{ name: "Oats", calories: 150, protein: 5, carbs: 27, fat: 3 }],
    });
  });
});

describe("isKeptFood", () => {
  it("identifies custom, recipe, and pinned foods as kept", () => {
    expect(isKeptFood({ kind: "custom" })).toBe(true);
    expect(isKeptFood({ kind: "recipe" })).toBe(true);
    expect(isKeptFood({ pinned: true })).toBe(true);
    expect(isKeptFood({ kind: "pantry" })).toBe(false);
    expect(isKeptFood({})).toBe(false);
  });
});

describe("formatRecipeSummary", () => {
  it("shows cooked pot weight when weighed and ingredient count otherwise", () => {
    expect(formatRecipeSummary(chilli)).toBe("4 servings · 2000 g pot");
    const { cookedWeightGrams: _ignored, ...unweighed } = chilli;
    expect(formatRecipeSummary(unweighed)).toBe("4 servings · 3 ingredients");
    expect(
      formatRecipeSummary({
        servings: 1,
        ingredients: [chilli.ingredients[0]],
      })
    ).toBe("1 serving · 1 ingredient");
  });
});

describe("scaleRecipeIngredient", () => {
  it("scales an ingredient cleanly from its base serving without mutating it", () => {
    const egg = {
      name: "Egg",
      calories: 78,
      protein: 6,
      carbs: 1,
      fat: 5,
      servingSize: "1 large (50g)",
    };
    expect(scaleRecipeIngredient(egg, 1)).toEqual(egg);
    expect(scaleRecipeIngredient(egg, 2.5)).toEqual({
      name: "Egg",
      calories: 195,
      protein: 15,
      carbs: 2.5,
      fat: 12.5,
      servingSize: "2.5 × 1 large (50g)",
    });
  });
});
