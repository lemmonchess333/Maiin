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
    typed: "150g chicken breast and 200g cooked rice",
    name: "Chicken and rice",
    slot: "Lunch",
    time: "13:13",
    items: [
      { name: "150g chicken breast", kcal: 248, protein: 47, carbs: 0, fat: 6 },
      { name: "200g cooked rice", kcal: 253, protein: 5, carbs: 57, fat: 0 },
    ],
    kcal: 501,
    protein: 52,
    carbs: 57,
    fat: 6,
  },
  {
    typed: "greek yoghurt with berries, 30g almonds",
    name: "Yoghurt, berries and almonds",
    slot: "Snack",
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
    typed: "150g salmon, 200g rice and 100g broccoli",
    name: "Salmon, rice and broccoli",
    slot: "Dinner",
    time: "19:31",
    items: [
      { name: "150g salmon", kcal: 312, protein: 30, carbs: 0, fat: 20 },
      { name: "200g rice", kcal: 253, protein: 5, carbs: 57, fat: 0 },
      { name: "100g broccoli", kcal: 35, protein: 3, carbs: 7, fat: 1 },
    ],
    kcal: 600,
    protein: 38,
    carbs: 64,
    fat: 21,
  },
];

/** The log added up. */
export const FOOD_EATEN: SiteMacros = {
  kcal: 1715,
  protein: 121,
  carbs: 203,
  fat: 47,
};

/** What the target has left after it. */
export const FOOD_LEFT: SiteMacros = {
  kcal: 407,
  protein: 9,
  carbs: 65,
  fat: 12,
};

/** What the app suggests for the rest of that evening, from foods logged the week before. */
export const WHAT_FITS = {
  source: "From foods you’ve logged before.",
  foods: [
    { name: "Peanut butter toast", portions: 1.5, kcal: 402, protein: 17 },
    { name: "Tuna pasta", portions: 1, kcal: 350, protein: 36 },
    { name: "Turkey sandwich", portions: 1, kcal: 350, protein: 18 },
  ],
} as const;

/** Four lines to try in the composer. */
export const TYPED_EXAMPLES: readonly SiteMeal[] = [
  {
    typed: "2 eggs on toast",
    name: "2 eggs on toast",
    slot: "Breakfast",
    time: "08:10",
    items: [
      { name: "Eggs (x2)", kcal: 156, protein: 12, carbs: 2, fat: 10 },
      { name: "Toast", kcal: 80, protein: 3, carbs: 14, fat: 1 },
    ],
    kcal: 236,
    protein: 15,
    carbs: 16,
    fat: 11,
  },
  {
    typed: "jacket potato with beans and cheese",
    name: "Jacket potato, beans and cheese",
    slot: "Lunch",
    time: "12:45",
    items: [
      {
        name: "Jacket potato with beans",
        kcal: 347,
        protein: 14,
        carbs: 73,
        fat: 0,
      },
      { name: "Cheese", kcal: 113, protein: 7, carbs: 0, fat: 9 },
    ],
    kcal: 460,
    protein: 21,
    carbs: 73,
    fat: 9,
  },
  {
    typed: "tuna pasta",
    name: "Tuna pasta",
    slot: "Dinner",
    time: "18:50",
    items: [{ name: "Tuna pasta", kcal: 350, protein: 36, carbs: 43, fat: 2 }],
    kcal: 350,
    protein: 36,
    carbs: 43,
    fat: 2,
  },
  {
    typed: "an apple and a banana",
    name: "An apple and a banana",
    slot: "Snack",
    time: "16:20",
    items: [
      { name: "Apple", kcal: 95, protein: 0, carbs: 25, fat: 0 },
      { name: "Banana", kcal: 105, protein: 1, carbs: 27, fat: 0 },
    ],
    kcal: 200,
    protein: 1,
    carbs: 52,
    fat: 0,
  },
];

/** Six weeks on the scales, made up, and the trend the app draws through them. Say Example beside it. */
export const WEIGHT_TREND = [
  { date: "2027-01-04", kg: 65, trend: 65 },
  { date: "2027-01-05", kg: 64.4, trend: 64.9 },
  { date: "2027-01-06", kg: 65.1, trend: 65 },
  { date: "2027-01-07", kg: 65.5, trend: 65 },
  { date: "2027-01-08", kg: 65.3, trend: 65 },
  { date: "2027-01-09", kg: 65.6, trend: 65.1 },
  { date: "2027-01-10", kg: 64.7, trend: 65.1 },
  { date: "2027-01-11", kg: 64.9, trend: 65 },
  { date: "2027-01-12", kg: 64.3, trend: 65 },
  { date: "2027-01-13", kg: 65.7, trend: 65 },
  { date: "2027-01-14", kg: 65.8, trend: 65.1 },
  { date: "2027-01-15", kg: 65.2, trend: 65.1 },
  { date: "2027-01-16", kg: 65.2, trend: 65.1 },
  { date: "2027-01-17", kg: 64.6, trend: 65.1 },
  { date: "2027-01-18", kg: 65, trend: 65.1 },
  { date: "2027-01-19", kg: 64.4, trend: 65 },
  { date: "2027-01-20", kg: 65.1, trend: 65 },
  { date: "2027-01-21", kg: 65.5, trend: 65.1 },
  { date: "2027-01-22", kg: 65.3, trend: 65.1 },
  { date: "2027-01-23", kg: 65.6, trend: 65.1 },
  { date: "2027-01-24", kg: 64.7, trend: 65.1 },
  { date: "2027-01-25", kg: 64.9, trend: 65.1 },
  { date: "2027-01-26", kg: 64.3, trend: 65 },
  { date: "2027-01-27", kg: 65.7, trend: 65.1 },
  { date: "2027-01-28", kg: 65.8, trend: 65.1 },
  { date: "2027-01-29", kg: 65.2, trend: 65.1 },
  { date: "2027-01-30", kg: 65.2, trend: 65.2 },
  { date: "2027-01-31", kg: 64.6, trend: 65.1 },
  { date: "2027-02-01", kg: 65, trend: 65.1 },
  { date: "2027-02-02", kg: 64.4, trend: 65 },
  { date: "2027-02-03", kg: 65.1, trend: 65 },
  { date: "2027-02-04", kg: 65.5, trend: 65.1 },
  { date: "2027-02-05", kg: 65.3, trend: 65.1 },
  { date: "2027-02-06", kg: 65.6, trend: 65.1 },
  { date: "2027-02-07", kg: 64.7, trend: 65.1 },
  { date: "2027-02-08", kg: 64.9, trend: 65.1 },
  { date: "2027-02-09", kg: 64.3, trend: 65 },
  { date: "2027-02-10", kg: 65.7, trend: 65.1 },
  { date: "2027-02-11", kg: 65.8, trend: 65.1 },
  { date: "2027-02-12", kg: 65.2, trend: 65.2 },
  { date: "2027-02-13", kg: 65.2, trend: 65.2 },
  { date: "2027-02-14", kg: 64.6, trend: 65.1 },
] as const;
