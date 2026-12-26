// Written by food/__tests__/figures.test.ts from the app's own code. Do not edit.

import type { SiteRecipe } from "./types";

/** Two recipes to cook this week, and what a portion of each holds. */
export const RECIPES: readonly SiteRecipe[] = [
  {
    name: "Turkey chilli",
    servings: 4,
    ingredients: [
      { name: "Turkey mince", amount: "500g" },
      { name: "Kidney beans", amount: "400g" },
      { name: "Chopped tomatoes", amount: "400g" },
      { name: "Onion", amount: "200g" },
      { name: "Rice", amount: "300g" },
    ],
    kcal: 572,
    protein: 45,
  },
  {
    name: "Chickpea and spinach curry",
    servings: 4,
    ingredients: [
      { name: "Chickpeas", amount: "800g" },
      { name: "Chopped tomatoes", amount: "400g" },
      { name: "Onion", amount: "200g" },
      { name: "Spinach", amount: "200g" },
      { name: "Rice", amount: "300g" },
    ],
    kcal: 471,
    protein: 22,
  },
];
