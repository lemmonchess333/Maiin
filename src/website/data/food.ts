// Written by `npm run website:plans` from the app's own planner. Do not edit.

import type { SiteMacros, SiteMeal } from "./types";

/** Friday’s log, each line as the phone reads what was typed. */
export const FOOD_LOG: readonly SiteMeal[] = [
  {
    typed: "porridge with a banana, a coffee with milk",
    name: "Porridge, banana and a coffee",
    slot: "Breakfast",
    time: "07:40",
    items: [
      {
        name: "Porridge with a banana",
        kcal: 255,
        protein: 6,
        carbs: 54,
        fat: 3,
      },
      { name: "Coffee with milk", kcal: 24, protein: 1, carbs: 2, fat: 1 },
    ],
    kcal: 279,
    protein: 7,
    carbs: 56,
    fat: 4,
  },
  {
    typed: "150g chicken breast and 150g cooked rice",
    name: "Chicken and rice",
    slot: "Lunch",
    time: "13:13",
    items: [
      { name: "150g chicken breast", kcal: 248, protein: 47, carbs: 0, fat: 6 },
      { name: "150g cooked rice", kcal: 190, protein: 4, carbs: 43, fat: 0 },
    ],
    kcal: 438,
    protein: 51,
    carbs: 43,
    fat: 6,
  },
  {
    typed: "greek yoghurt with berries, 30g almonds",
    name: "Greek yoghurt with berries",
    slot: "Snacks",
    time: "16:20",
    items: [
      {
        name: "Greek yoghurt with berries",
        kcal: 164,
        protein: 18,
        carbs: 20,
        fat: 1,
      },
      { name: "30g almonds", kcal: 171, protein: 6, carbs: 6, fat: 15 },
    ],
    kcal: 335,
    protein: 24,
    carbs: 26,
    fat: 16,
  },
  {
    typed: "150g salmon, 150g rice and 100g broccoli",
    name: "Salmon, rice and broccoli",
    slot: "Dinner",
    time: "19:31",
    items: [
      { name: "150g salmon", kcal: 312, protein: 30, carbs: 0, fat: 20 },
      { name: "150g rice", kcal: 190, protein: 4, carbs: 43, fat: 0 },
      { name: "100g broccoli", kcal: 35, protein: 3, carbs: 7, fat: 1 },
    ],
    kcal: 537,
    protein: 37,
    carbs: 50,
    fat: 21,
  },
];

/** The log added up. */
export const FOOD_EATEN: SiteMacros = {
  kcal: 1589,
  protein: 119,
  carbs: 175,
  fat: 47,
};

/** What the target has left after it. */
export const FOOD_LEFT: SiteMacros = {
  kcal: 293,
  protein: 11,
  carbs: 49,
  fat: 5,
};

/** What the app suggests for the rest of that evening, from foods logged the week before. */
export const WHAT_FITS = {
  source: "From foods you’ve logged before.",
  foods: [
    { name: "Peanut butter toast", portions: 1, kcal: 268, protein: 11 },
    { name: "Tuna pasta", portions: 0.5, kcal: 175, protein: 18 },
    { name: "Turkey sandwich", portions: 0.5, kcal: 175, protein: 9 },
  ],
} as const;
