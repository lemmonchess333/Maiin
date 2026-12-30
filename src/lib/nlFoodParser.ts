import { logger } from "@/lib/logger";
import { EVERYDAY_FOODS, EVERYDAY_OTHER_NAMES } from "@/lib/everydayFoods";
import {
  isOneServing,
  measureHolds,
  takeMeasure,
  type Measure,
} from "@/lib/foodMeasures";

/**
 * NL food parser — parses natural-language food descriptions
 * into structured macro data using a common food database lookup.
 *
 * Features:
 *   - Common foods with approximate macros per typical serving
 *   - Quantity parsing: "2 eggs" → qty=2
 *   - Compound matching: "toast with butter" → sums both
 *   - Multi-word fallback: "ham sandwich" → ham + sandwich if no exact match
 *   - Spelling aliases: yoghurt→yogurt, prawns→shrimp, etc.
 *   - Measures: "a bottle of wine", "2 slices of ham" (`foodMeasures`)
 *   - A row it had to guess at says so (`check`), so the page can ask
 *
 * Examples:
 *   "2 eggs, toast with butter"  → [{name:"Eggs (x2)", …}, {name:"Toast with butter", …}]
 *   "ham sandwich, orange juice" → [{name:"Ham sandwich", …}, {name:"Orange juice", …}]
 */

export interface ParsedFood {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  unrecognized?: boolean;
  /** The food is known, but its reference cannot measure the typed amount.
   *  Callers must request correction rather than save one-serving macros. */
  quantityIssue?: {
    referencePortion: string;
    expectedUnit: "g" | "ml" | null;
  };
  /** Human-readable portion the user typed ("200g", "150ml", "1.5kg",
   *  "1 pint"). Persisted as the diary row's portionSize so the saved
   *  entry reads back what the user wrote instead of a generic "1
   *  serving". Only set when a mass/volume unit was detected in the
   *  input. */
  portionLabel?: string;
  /** The row rests on a guess: a count of something with no weight for one,
   *  or words beside the food that no row accounts for. Nothing carrying
   *  this is saved until the person has seen what it was read as. */
  check?: {
    /** What the row counts, as the table names it: "6 × chicken (150g
     *  cooked)". */
    readAs: string;
    /** The typed words nothing was made of. */
    unread: string[];
  };
  /** Internal — canonical FOOD_DB key. Used for output dedup. Strip before persisting. */
  _canonicalKey?: string;
  /** Internal — parsed count and base label for updating (xN) on canonical merge. Strip before persisting. */
  _qty?: number;
  _baseName?: string;
}

type Macros = {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  serving: string;
};

/* Common foods with approximate macros per serving (USDA averages). Each
   row's numbers are for the serving it names, because a typed "150g"
   scales against the grams in that string: a row whose figures are per
   100 g names 100g, and a counted serving ("1 medium (150g)") carries the
   figures for that weight. `foodDbIntegrity.test.ts` checks rows against
   reference values per 100 g.

   A food typed with no amount logs one serving, so a serving is a portion
   someone eats. The main protein of a plate (meat, poultry, salmon, cod
   and other fish served as a main, tofu, tempeh) is 150 g cooked. At
   100 g, "salmon, potatoes, broccoli" logged 393 kcal and "chicken
   breast, rice" 365, about a fifth short of the plate, and logged intake
   is what the adaptive TDEE learns from. Foods eaten in pieces, slices or
   smaller amounts (thighs, wings, ham, tuna, crab, liver, mackerel) keep
   100 g. */
export const FOOD_DB: Record<string, Macros> = {
  ...EVERYDAY_FOODS.rows,
  // ── Proteins ──
  egg: { calories: 78, protein: 6, carbs: 1, fat: 5, serving: "1 large (50g)" },
  eggs: {
    calories: 78,
    protein: 6,
    carbs: 1,
    fat: 5,
    serving: "1 large (50g)",
  },
  "fried egg": {
    calories: 90,
    protein: 6,
    carbs: 0,
    fat: 7,
    serving: "1 large (46g)",
  },
  "boiled egg": {
    calories: 78,
    protein: 6,
    carbs: 1,
    fat: 5,
    serving: "1 large (50g)",
  },
  "scrambled eggs": {
    calories: 91,
    protein: 6,
    carbs: 1,
    fat: 7,
    serving: "1 large (61g)",
  },
  "poached egg": {
    calories: 71,
    protein: 6,
    carbs: 0,
    fat: 5,
    serving: "1 large (50g)",
  },
  omelette: {
    calories: 154,
    protein: 11,
    carbs: 1,
    fat: 12,
    serving: "1 omelette (2 eggs)",
  },
  omelet: {
    calories: 154,
    protein: 11,
    carbs: 1,
    fat: 12,
    serving: "1 omelette (2 eggs)",
  },
  chicken: {
    calories: 248,
    protein: 47,
    carbs: 0,
    fat: 6,
    serving: "150g cooked",
  },
  "chicken breast": {
    calories: 248,
    protein: 47,
    carbs: 0,
    fat: 6,
    serving: "150g cooked",
  },
  "chicken thigh": {
    calories: 209,
    protein: 26,
    carbs: 0,
    fat: 11,
    serving: "100g cooked",
  },
  /* Meat and skin: nobody skins a wing. */
  "chicken wing": {
    calories: 290,
    protein: 27,
    carbs: 0,
    fat: 19,
    serving: "100g cooked",
  },
  wing: {
    calories: 290,
    protein: 27,
    carbs: 0,
    fat: 19,
    serving: "100g cooked",
  },
  turkey: {
    calories: 203,
    protein: 45,
    carbs: 0,
    fat: 2,
    serving: "150g cooked",
  },
  ham: {
    calories: 145,
    protein: 21,
    carbs: 2,
    fat: 6,
    serving: "100g cooked",
  },
  sausage: {
    calories: 170,
    protein: 7,
    carbs: 1,
    fat: 15,
    serving: "1 link (56g)",
  },
  beef: {
    calories: 375,
    protein: 39,
    carbs: 0,
    fat: 23,
    serving: "150g cooked",
  },
  steak: {
    calories: 407,
    protein: 39,
    carbs: 0,
    fat: 27,
    serving: "150g cooked",
  },
  mince: {
    calories: 375,
    protein: 39,
    carbs: 0,
    fat: 23,
    serving: "150g cooked",
  },
  "ground beef": {
    calories: 375,
    protein: 39,
    carbs: 0,
    fat: 23,
    serving: "150g cooked",
  },
  pork: {
    calories: 363,
    protein: 41,
    carbs: 0,
    fat: 21,
    serving: "150g cooked",
  },
  lamb: {
    calories: 375,
    protein: 38,
    carbs: 0,
    fat: 24,
    serving: "150g cooked",
  },
  duck: {
    calories: 506,
    protein: 29,
    carbs: 0,
    fat: 42,
    serving: "150g cooked",
  },
  liver: {
    calories: 175,
    protein: 26,
    carbs: 4,
    fat: 5,
    serving: "100g cooked",
  },
  salmon: {
    calories: 312,
    protein: 30,
    carbs: 0,
    fat: 20,
    serving: "150g cooked",
  },
  tuna: {
    calories: 130,
    protein: 28,
    carbs: 0,
    fat: 1,
    serving: "100g cooked",
  },
  fish: {
    calories: 204,
    protein: 30,
    carbs: 0,
    fat: 9,
    serving: "150g cooked",
  },
  cod: {
    calories: 158,
    protein: 35,
    carbs: 0,
    fat: 2,
    serving: "150g cooked",
  },
  mackerel: {
    calories: 262,
    protein: 24,
    carbs: 0,
    fat: 18,
    serving: "100g cooked",
  },
  sardines: {
    calories: 191,
    protein: 23,
    carbs: 0,
    fat: 10,
    serving: "1 can (92g)",
  },
  prawns: {
    calories: 85,
    protein: 18,
    carbs: 0,
    fat: 1,
    serving: "85g cooked",
  },
  shrimp: {
    calories: 85,
    protein: 18,
    carbs: 0,
    fat: 1,
    serving: "85g cooked",
  },
  crab: {
    calories: 97,
    protein: 19,
    carbs: 0,
    fat: 2,
    serving: "100g cooked",
  },
  tofu: {
    calories: 216,
    protein: 26,
    carbs: 5,
    fat: 14,
    serving: "150g",
  },
  tempeh: {
    calories: 293,
    protein: 30,
    carbs: 12,
    fat: 17,
    serving: "150g",
  },
  jerky: { calories: 116, protein: 9, carbs: 3, fat: 7, serving: "28g" },
  "cottage cheese": {
    calories: 98,
    protein: 11,
    carbs: 3,
    fat: 4,
    serving: "100g",
  },

  // ── Carbs & Grains ──
  rice: {
    calories: 200,
    protein: 4,
    carbs: 45,
    fat: 0,
    serving: "158g cooked",
  },
  "brown rice": {
    calories: 216,
    protein: 5,
    carbs: 45,
    fat: 2,
    serving: "195g cooked",
  },
  "fried rice": {
    calories: 238,
    protein: 5,
    carbs: 34,
    fat: 9,
    serving: "165g",
  },
  pasta: {
    calories: 220,
    protein: 8,
    carbs: 43,
    fat: 1,
    serving: "140g cooked",
  },
  noodles: {
    calories: 220,
    protein: 7,
    carbs: 40,
    fat: 3,
    serving: "160g cooked",
  },
  bread: {
    calories: 80,
    protein: 3,
    carbs: 14,
    fat: 1,
    serving: "1 slice (30g)",
  },
  sourdough: {
    calories: 136,
    protein: 5,
    carbs: 26,
    fat: 1,
    serving: "1 slice (50g)",
  },
  toast: {
    calories: 80,
    protein: 3,
    carbs: 14,
    fat: 1,
    serving: "1 slice (30g)",
  },
  "garlic bread": {
    calories: 204,
    protein: 5,
    carbs: 25,
    fat: 9,
    serving: "2 slices (60g)",
  },
  bagel: {
    calories: 250,
    protein: 9,
    carbs: 48,
    fat: 2,
    serving: "1 bagel (95g)",
  },
  tortilla: {
    calories: 150,
    protein: 4,
    carbs: 26,
    fat: 4,
    serving: "1 medium (45g)",
  },
  wrap: { calories: 300, protein: 15, carbs: 35, fat: 10, serving: "1 wrap" },
  pita: {
    calories: 165,
    protein: 5,
    carbs: 33,
    fat: 1,
    serving: "1 pita (60g)",
  },
  naan: {
    calories: 260,
    protein: 9,
    carbs: 45,
    fat: 5,
    serving: "1 piece (90g)",
  },
  flatbread: {
    calories: 200,
    protein: 6,
    carbs: 36,
    fat: 4,
    serving: "1 piece (60g)",
  },
  croissant: {
    calories: 231,
    protein: 5,
    carbs: 26,
    fat: 12,
    serving: "1 croissant (57g)",
  },
  muffin: {
    calories: 340,
    protein: 5,
    carbs: 50,
    fat: 14,
    serving: "1 muffin (113g)",
  },
  pancake: {
    calories: 175,
    protein: 5,
    carbs: 22,
    fat: 7,
    serving: "1 medium (77g)",
  },
  pancakes: {
    calories: 175,
    protein: 5,
    carbs: 22,
    fat: 7,
    serving: "1 medium (77g)",
  },
  waffle: {
    calories: 218,
    protein: 6,
    carbs: 25,
    fat: 11,
    serving: "1 waffle (75g)",
  },
  cracker: {
    calories: 65,
    protein: 1,
    carbs: 10,
    fat: 2,
    serving: "5 crackers (15g)",
  },
  crackers: {
    calories: 65,
    protein: 1,
    carbs: 10,
    fat: 2,
    serving: "5 crackers (15g)",
  },
  oats: {
    calories: 150,
    protein: 5,
    carbs: 27,
    fat: 3,
    serving: "40g dry",
  },
  // Oats by their packet names, weighed dry. Without these rows "50g porridge
  // oats" found "porridge", a cooked bowl, and logged 32 kcal for 187.
  "porridge oats": {
    calories: 150,
    protein: 5,
    carbs: 27,
    fat: 3,
    serving: "40g dry",
  },
  "rolled oats": {
    calories: 150,
    protein: 5,
    carbs: 27,
    fat: 3,
    serving: "40g dry",
  },
  oatmeal: {
    calories: 150,
    protein: 5,
    carbs: 27,
    fat: 3,
    serving: "234g cooked",
  },
  porridge: {
    calories: 150,
    protein: 5,
    carbs: 27,
    fat: 3,
    serving: "234g cooked",
  },
  cereal: {
    calories: 200,
    protein: 4,
    carbs: 40,
    fat: 2,
    serving: "55g",
  },
  granola: {
    calories: 200,
    protein: 5,
    carbs: 30,
    fat: 8,
    serving: "45g",
  },
  couscous: {
    calories: 176,
    protein: 6,
    carbs: 36,
    fat: 0,
    serving: "157g cooked",
  },
  potato: {
    calories: 130,
    protein: 3,
    carbs: 30,
    fat: 0,
    serving: "1 medium (150g)",
  },
  // A jacket potato is a large baked potato, eaten as a meal.
  "jacket potato": {
    calories: 233,
    protein: 6,
    carbs: 53,
    fat: 0,
    serving: "1 large (250g)",
  },
  mash: {
    calories: 226,
    protein: 4,
    carbs: 34,
    fat: 8,
    serving: "200g",
  },
  "mashed potato": {
    calories: 226,
    protein: 4,
    carbs: 34,
    fat: 8,
    serving: "200g",
  },
  "sweet potato": {
    calories: 112,
    protein: 2,
    carbs: 26,
    fat: 0,
    serving: "1 medium (130g)",
  },
  /* "Chips" are what a British plate means by them, as in "steak and
     chips" (`everydayFoods`). The snack keeps "crisps" and the American
     "potato chips"; "tortilla chips" is its own food, where the
     longest-name match would otherwise log a tortilla wrap. */
  crisps: {
    calories: 152,
    protein: 2,
    carbs: 15,
    fat: 10,
    serving: "28g bag",
  },
  "potato chips": {
    calories: 152,
    protein: 2,
    carbs: 15,
    fat: 10,
    serving: "28g bag",
  },
  /* A flavour named with "and" is still one bag: the joiner would
     otherwise split "cheese and onion crisps" into cheese and crisps. */
  "salt and vinegar crisps": {
    calories: 152,
    protein: 2,
    carbs: 15,
    fat: 10,
    serving: "28g bag",
  },
  "cheese and onion crisps": {
    calories: 152,
    protein: 2,
    carbs: 15,
    fat: 10,
    serving: "28g bag",
  },
  "sour cream and onion crisps": {
    calories: 152,
    protein: 2,
    carbs: 15,
    fat: 10,
    serving: "28g bag",
  },
  "tortilla chips": {
    calories: 140,
    protein: 2,
    carbs: 19,
    fat: 7,
    serving: "28g serving",
  },
  fries: {
    calories: 365,
    protein: 4,
    carbs: 48,
    fat: 18,
    serving: "1 medium portion (117g)",
  },
  "french fries": {
    calories: 365,
    protein: 4,
    carbs: 48,
    fat: 18,
    serving: "1 medium portion (117g)",
  },
  popcorn: {
    calories: 106,
    protein: 3,
    carbs: 21,
    fat: 1,
    serving: "24g popped",
  },
  "rice cake": {
    calories: 35,
    protein: 1,
    carbs: 7,
    fat: 0,
    serving: "1 cake (9g)",
  },
  dumpling: {
    calories: 80,
    protein: 3,
    carbs: 10,
    fat: 3,
    serving: "1 dumpling (30g)",
  },
  dumplings: {
    calories: 80,
    protein: 3,
    carbs: 10,
    fat: 3,
    serving: "1 dumpling (30g)",
  },
  gnocchi: {
    calories: 250,
    protein: 6,
    carbs: 50,
    fat: 2,
    serving: "145g",
  },

  // ── Fruits ──
  banana: {
    calories: 105,
    protein: 1,
    carbs: 27,
    fat: 0,
    serving: "1 medium (118g)",
  },
  apple: {
    calories: 95,
    protein: 0,
    carbs: 25,
    fat: 0,
    serving: "1 medium (182g)",
  },
  orange: {
    calories: 62,
    protein: 1,
    carbs: 15,
    fat: 0,
    serving: "1 medium (131g)",
  },
  mango: {
    calories: 99,
    protein: 1,
    carbs: 25,
    fat: 1,
    serving: "165g sliced",
  },
  strawberry: {
    calories: 4,
    protein: 0,
    carbs: 1,
    fat: 0,
    serving: "1 berry (12g)",
  },
  strawberries: {
    calories: 49,
    protein: 1,
    carbs: 12,
    fat: 0,
    serving: "152g",
  },
  blueberry: {
    calories: 1,
    protein: 0,
    carbs: 0,
    fat: 0,
    serving: "1 berry (1.5g)",
  },
  blueberries: {
    calories: 84,
    protein: 1,
    carbs: 21,
    fat: 0,
    serving: "148g",
  },
  raspberry: {
    calories: 1,
    protein: 0,
    carbs: 0,
    fat: 0,
    serving: "1 berry (3g)",
  },
  raspberries: {
    calories: 64,
    protein: 1,
    carbs: 15,
    fat: 1,
    serving: "123g",
  },
  grapes: {
    calories: 62,
    protein: 1,
    carbs: 16,
    fat: 0,
    serving: "92g",
  },
  pineapple: {
    calories: 82,
    protein: 1,
    carbs: 22,
    fat: 0,
    serving: "165g chunks",
  },
  watermelon: {
    calories: 46,
    protein: 1,
    carbs: 12,
    fat: 0,
    serving: "152g diced",
  },
  coconut: {
    calories: 283,
    protein: 3,
    carbs: 10,
    fat: 27,
    serving: "80g shredded",
  },
  dates: {
    calories: 66,
    protein: 0,
    carbs: 18,
    fat: 0,
    serving: "1 date (24g)",
  },
  raisins: {
    calories: 85,
    protein: 1,
    carbs: 22,
    fat: 0,
    serving: "1 small box (28g)",
  },
  pear: {
    calories: 101,
    protein: 1,
    carbs: 27,
    fat: 0,
    serving: "1 medium (178g)",
  },
  peach: {
    calories: 59,
    protein: 1,
    carbs: 14,
    fat: 0,
    serving: "1 medium (150g)",
  },
  kiwi: {
    calories: 42,
    protein: 1,
    carbs: 10,
    fat: 0,
    serving: "1 medium (69g)",
  },
  cherry: {
    calories: 5,
    protein: 0,
    carbs: 1,
    fat: 0,
    serving: "1 cherry (8g)",
  },
  cherries: {
    calories: 77,
    protein: 1,
    carbs: 20,
    fat: 0,
    serving: "138g",
  },
  melon: {
    calories: 53,
    protein: 1,
    carbs: 13,
    fat: 0,
    serving: "160g diced",
  },
  grapefruit: {
    calories: 52,
    protein: 1,
    carbs: 13,
    fat: 0,
    serving: "1/2 medium (123g)",
  },
  berries: {
    calories: 64,
    protein: 1,
    carbs: 14,
    fat: 0,
    serving: "140g",
  },

  // ── Vegetables ──
  salad: {
    calories: 50,
    protein: 2,
    carbs: 8,
    fat: 1,
    serving: "1 bowl (100g)",
  },
  broccoli: {
    calories: 55,
    protein: 4,
    carbs: 11,
    fat: 1,
    serving: "156g chopped",
  },
  spinach: {
    calories: 23,
    protein: 3,
    carbs: 4,
    fat: 0,
    serving: "100g cooked",
  },
  kale: {
    calories: 33,
    protein: 3,
    carbs: 6,
    fat: 1,
    serving: "67g chopped",
  },
  carrot: {
    calories: 25,
    protein: 1,
    carbs: 6,
    fat: 0,
    serving: "1 medium (61g)",
  },
  carrots: {
    calories: 25,
    protein: 1,
    carbs: 6,
    fat: 0,
    serving: "1 medium (61g)",
  },
  tomato: {
    calories: 22,
    protein: 1,
    carbs: 5,
    fat: 0,
    serving: "1 medium (123g)",
  },
  cucumber: {
    calories: 16,
    protein: 1,
    carbs: 4,
    fat: 0,
    serving: "1/2 medium (100g)",
  },
  pepper: {
    calories: 31,
    protein: 1,
    carbs: 6,
    fat: 0,
    serving: "1 medium (119g)",
  },
  corn: { calories: 86, protein: 3, carbs: 19, fat: 1, serving: "1 ear (90g)" },
  peas: {
    calories: 81,
    protein: 5,
    carbs: 14,
    fat: 0,
    serving: "100g",
  },
  lentils: {
    calories: 115,
    protein: 9,
    carbs: 20,
    fat: 0,
    serving: "99g cooked",
  },
  chickpeas: {
    calories: 134,
    protein: 7,
    carbs: 22,
    fat: 2,
    serving: "82g cooked",
  },
  mushroom: {
    calories: 15,
    protein: 2,
    carbs: 2,
    fat: 0,
    serving: "70g sliced",
  },
  mushrooms: {
    calories: 15,
    protein: 2,
    carbs: 2,
    fat: 0,
    serving: "70g sliced",
  },
  onion: {
    calories: 44,
    protein: 1,
    carbs: 10,
    fat: 0,
    serving: "1 medium (110g)",
  },
  "spring onion": {
    calories: 5,
    protein: 0,
    carbs: 1,
    fat: 0,
    serving: "1 spring onion (15g)",
  },
  garlic: {
    calories: 4,
    protein: 0,
    carbs: 1,
    fat: 0,
    serving: "1 clove (3g)",
  },
  celery: {
    calories: 6,
    protein: 0,
    carbs: 1,
    fat: 0,
    serving: "1 stalk (40g)",
  },
  lettuce: {
    calories: 10,
    protein: 1,
    carbs: 2,
    fat: 0,
    serving: "47g shredded",
  },
  cabbage: {
    calories: 22,
    protein: 1,
    carbs: 5,
    fat: 0,
    serving: "89g shredded",
  },
  cauliflower: {
    calories: 25,
    protein: 2,
    carbs: 5,
    fat: 0,
    serving: "107g",
  },
  zucchini: {
    calories: 33,
    protein: 2,
    carbs: 6,
    fat: 0,
    serving: "1 medium (196g)",
  },
  courgette: {
    calories: 33,
    protein: 2,
    carbs: 6,
    fat: 0,
    serving: "1 medium (196g)",
  },
  eggplant: {
    calories: 20,
    protein: 1,
    carbs: 5,
    fat: 0,
    serving: "82g diced",
  },
  aubergine: {
    calories: 20,
    protein: 1,
    carbs: 5,
    fat: 0,
    serving: "82g diced",
  },
  asparagus: {
    calories: 27,
    protein: 3,
    carbs: 5,
    fat: 0,
    serving: "5 spears (93g)",
  },
  "green beans": {
    calories: 31,
    protein: 2,
    carbs: 7,
    fat: 0,
    serving: "100g",
  },

  // ── Dairy & Fats ──
  milk: {
    calories: 150,
    protein: 8,
    carbs: 12,
    fat: 8,
    serving: "240ml",
  },
  "almond milk": {
    calories: 30,
    protein: 1,
    carbs: 1,
    fat: 3,
    serving: "240ml",
  },
  "oat milk": {
    calories: 120,
    protein: 3,
    carbs: 16,
    fat: 5,
    serving: "240ml",
  },
  cheese: {
    calories: 113,
    protein: 7,
    carbs: 0,
    fat: 9,
    serving: "28g",
  },
  cheddar: {
    calories: 113,
    protein: 7,
    carbs: 0,
    fat: 9,
    serving: "28g",
  },
  mozzarella: {
    calories: 85,
    protein: 6,
    carbs: 1,
    fat: 6,
    serving: "28g",
  },
  parmesan: {
    calories: 110,
    protein: 10,
    carbs: 1,
    fat: 7,
    serving: "28g",
  },
  "cream cheese": {
    calories: 99,
    protein: 2,
    carbs: 1,
    fat: 10,
    serving: "2 tbsp (29g)",
  },
  yogurt: {
    calories: 100,
    protein: 17,
    carbs: 6,
    fat: 1,
    serving: "170g",
  },
  yoghurt: {
    calories: 100,
    protein: 17,
    carbs: 6,
    fat: 1,
    serving: "170g",
  },
  "greek yogurt": {
    calories: 100,
    protein: 17,
    carbs: 6,
    fat: 1,
    serving: "170g",
  },
  "greek yoghurt": {
    calories: 100,
    protein: 17,
    carbs: 6,
    fat: 1,
    serving: "170g",
  },
  butter: {
    calories: 100,
    protein: 0,
    carbs: 0,
    fat: 11,
    serving: "1 tbsp (14g)",
  },
  cream: {
    calories: 52,
    protein: 0,
    carbs: 1,
    fat: 6,
    serving: "1 tbsp (15ml)",
  },
  "ice cream": {
    calories: 207,
    protein: 4,
    carbs: 24,
    fat: 11,
    serving: "100g",
  },
  avocado: {
    calories: 240,
    protein: 3,
    carbs: 13,
    fat: 22,
    serving: "1 medium (150g)",
  },
  "olive oil": {
    calories: 119,
    protein: 0,
    carbs: 0,
    fat: 14,
    serving: "1 tbsp (14g)",
  },
  "coconut oil": {
    calories: 121,
    protein: 0,
    carbs: 0,
    fat: 14,
    serving: "1 tbsp (14g)",
  },
  hummus: {
    calories: 166,
    protein: 8,
    carbs: 14,
    fat: 10,
    serving: "100g",
  },
  houmous: {
    calories: 166,
    protein: 8,
    carbs: 14,
    fat: 10,
    serving: "100g",
  },
  mayo: {
    calories: 94,
    protein: 0,
    carbs: 0,
    fat: 10,
    serving: "1 tbsp (13g)",
  },
  mayonnaise: {
    calories: 94,
    protein: 0,
    carbs: 0,
    fat: 10,
    serving: "1 tbsp (13g)",
  },
  "peanut butter": {
    calories: 188,
    protein: 8,
    carbs: 6,
    fat: 16,
    serving: "2 tbsp (32g)",
  },
  "almond butter": {
    calories: 196,
    protein: 7,
    carbs: 6,
    fat: 18,
    serving: "2 tbsp (32g)",
  },

  // ── Nuts & Seeds ──
  almonds: {
    calories: 160,
    protein: 6,
    carbs: 6,
    fat: 14,
    serving: "28g",
  },
  nuts: { calories: 170, protein: 5, carbs: 6, fat: 15, serving: "28g" },
  walnuts: {
    calories: 185,
    protein: 4,
    carbs: 4,
    fat: 18,
    serving: "28g",
  },
  cashews: {
    calories: 157,
    protein: 5,
    carbs: 9,
    fat: 12,
    serving: "28g",
  },
  peanuts: {
    calories: 161,
    protein: 7,
    carbs: 5,
    fat: 14,
    serving: "28g",
  },
  "trail mix": {
    calories: 175,
    protein: 5,
    carbs: 16,
    fat: 11,
    serving: "28g",
  },

  // ── Drinks ──
  coffee: {
    calories: 5,
    protein: 0,
    carbs: 0,
    fat: 0,
    serving: "240ml",
  },
  espresso: {
    calories: 3,
    protein: 0,
    carbs: 0,
    fat: 0,
    serving: "1 shot (30ml)",
  },
  cappuccino: {
    calories: 120,
    protein: 6,
    carbs: 10,
    fat: 6,
    serving: "240ml",
  },
  latte: {
    calories: 190,
    protein: 10,
    carbs: 18,
    fat: 7,
    serving: "1 grande (470ml)",
  },
  // A flat white is a short latte with less milk; an americano is espresso
  // and water. Both are among the commonest UK coffee orders, and without
  // rows a typed "and a flat white" logged nothing for the coffee.
  "flat white": {
    calories: 110,
    protein: 6,
    carbs: 9,
    fat: 6,
    serving: "1 regular (180ml)",
  },
  americano: {
    calories: 10,
    protein: 1,
    carbs: 1,
    fat: 0,
    serving: "1 regular (350ml)",
  },
  mocha: {
    calories: 290,
    protein: 11,
    carbs: 38,
    fat: 11,
    serving: "1 regular (350ml)",
  },
  tea: { calories: 2, protein: 0, carbs: 0, fat: 0, serving: "240ml" },
  "hot chocolate": {
    calories: 190,
    protein: 8,
    carbs: 27,
    fat: 6,
    serving: "240ml",
  },
  juice: {
    calories: 110,
    protein: 1,
    carbs: 26,
    fat: 0,
    serving: "240ml",
  },
  "orange juice": {
    calories: 110,
    protein: 2,
    carbs: 26,
    fat: 0,
    serving: "240ml",
  },
  "apple juice": {
    calories: 113,
    protein: 0,
    carbs: 28,
    fat: 0,
    serving: "240ml",
  },
  smoothie: {
    calories: 250,
    protein: 10,
    carbs: 40,
    fat: 5,
    serving: "240ml",
  },
  soda: {
    calories: 140,
    protein: 0,
    carbs: 39,
    fat: 0,
    serving: "1 can (355ml)",
  },
  coke: {
    calories: 139,
    protein: 0,
    carbs: 35,
    fat: 0,
    serving: "1 can (330ml)",
  },
  "diet coke": {
    calories: 1,
    protein: 0,
    carbs: 0,
    fat: 0,
    serving: "1 can (330ml)",
  },
  "energy drink": {
    calories: 110,
    protein: 0,
    carbs: 28,
    fat: 0,
    serving: "1 can (250ml)",
  },
  "coconut water": {
    calories: 46,
    protein: 2,
    carbs: 9,
    fat: 0,
    serving: "240ml",
  },
  beer: {
    calories: 153,
    protein: 2,
    carbs: 13,
    fat: 0,
    serving: "1 can (355ml)",
  },
  lager: {
    calories: 153,
    protein: 2,
    carbs: 13,
    fat: 0,
    serving: "1 can (355ml)",
  },
  wine: {
    calories: 125,
    protein: 0,
    carbs: 4,
    fat: 0,
    serving: "148ml glass",
  },

  // ── Supplements ──
  "protein shake": {
    calories: 150,
    protein: 30,
    carbs: 5,
    fat: 2,
    serving: "1 shake (350ml)",
  },
  "protein powder": {
    calories: 120,
    protein: 24,
    carbs: 3,
    fat: 1,
    serving: "1 scoop (31g)",
  },
  whey: {
    calories: 120,
    protein: 24,
    carbs: 3,
    fat: 1,
    serving: "1 scoop (31g)",
  },
  "protein bar": {
    calories: 230,
    protein: 20,
    carbs: 25,
    fat: 8,
    serving: "1 bar (60g)",
  },
  "granola bar": {
    calories: 190,
    protein: 4,
    carbs: 29,
    fat: 7,
    serving: "1 bar (42g)",
  },
  creatine: {
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    serving: "1 scoop (5g)",
  },

  // ── Meals & Snacks ──
  sandwich: {
    calories: 350,
    protein: 18,
    carbs: 35,
    fat: 14,
    serving: "1 sandwich",
  },
  // A toastie is a toasted sandwich: the sandwich's row, by its own name,
  // so "cheese toastie" is the toastie and not a slice of cheese.
  toastie: {
    calories: 350,
    protein: 18,
    carbs: 35,
    fat: 14,
    serving: "1 toastie",
  },
  burger: {
    calories: 500,
    protein: 28,
    carbs: 40,
    fat: 25,
    serving: "1 burger",
  },
  pizza: { calories: 285, protein: 12, carbs: 36, fat: 10, serving: "1 slice" },
  burrito: {
    calories: 450,
    protein: 20,
    carbs: 50,
    fat: 18,
    serving: "1 burrito",
  },
  taco: { calories: 210, protein: 9, carbs: 21, fat: 10, serving: "1 taco" },
  tacos: { calories: 210, protein: 9, carbs: 21, fat: 10, serving: "1 taco" },
  quesadilla: {
    calories: 310,
    protein: 13,
    carbs: 32,
    fat: 14,
    serving: "1 quesadilla",
  },
  nachos: {
    calories: 346,
    protein: 9,
    carbs: 36,
    fat: 19,
    serving: "1 serving",
  },
  sushi: { calories: 200, protein: 9, carbs: 38, fat: 1, serving: "6 pieces" },
  curry: {
    calories: 350,
    protein: 20,
    carbs: 30,
    fat: 16,
    serving: "1 serving",
  },
  soup: {
    calories: 150,
    protein: 8,
    carbs: 18,
    fat: 5,
    serving: "240ml",
  },
  chili: {
    calories: 300,
    protein: 20,
    carbs: 25,
    fat: 14,
    serving: "240ml",
  },
  // Everyday plated dishes, each a typical home or ready-meal portion, so
  // a typed dish logs a meal rather than nothing.
  "chilli con carne": {
    calories: 330,
    protein: 26,
    carbs: 24,
    fat: 14,
    serving: "1 portion (300g)",
  },
  "spaghetti bolognese": {
    calories: 540,
    protein: 30,
    carbs: 62,
    fat: 18,
    serving: "1 plate (400g)",
  },
  lasagne: {
    calories: 450,
    protein: 26,
    carbs: 40,
    fat: 21,
    serving: "1 portion (300g)",
  },
  lasagna: {
    calories: 450,
    protein: 26,
    carbs: 40,
    fat: 21,
    serving: "1 portion (300g)",
  },
  "mac and cheese": {
    calories: 500,
    protein: 20,
    carbs: 52,
    fat: 23,
    serving: "1 portion (300g)",
  },
  "macaroni cheese": {
    calories: 500,
    protein: 20,
    carbs: 52,
    fat: 23,
    serving: "1 portion (300g)",
  },
  // Two pork sausages, mash and gravy.
  "bangers and mash": {
    calories: 600,
    protein: 19,
    carbs: 39,
    fat: 41,
    serving: "1 plate (370g)",
  },
  "stir fry": {
    calories: 300,
    protein: 20,
    carbs: 30,
    fat: 10,
    serving: "1 serving",
  },
  kebab: { calories: 500, protein: 30, carbs: 45, fat: 20, serving: "1 kebab" },
  ramen: { calories: 436, protein: 15, carbs: 60, fat: 16, serving: "1 bowl" },
  pho: { calories: 350, protein: 25, carbs: 40, fat: 8, serving: "1 bowl" },
  pie: { calories: 350, protein: 10, carbs: 35, fat: 19, serving: "1 slice" },

  // ── Sweets & Desserts ──
  chocolate: {
    calories: 155,
    protein: 2,
    carbs: 17,
    fat: 9,
    serving: "28g",
  },
  cookie: {
    calories: 150,
    protein: 2,
    carbs: 20,
    fat: 7,
    serving: "1 cookie (30g)",
  },
  cookies: {
    calories: 150,
    protein: 2,
    carbs: 20,
    fat: 7,
    serving: "1 cookie (30g)",
  },
  cake: {
    calories: 350,
    protein: 4,
    carbs: 50,
    fat: 15,
    serving: "1 slice (80g)",
  },
  "mince pie": {
    calories: 224,
    protein: 2,
    carbs: 35,
    fat: 9,
    serving: "1 pie (59g)",
  },
  jam: {
    calories: 56,
    protein: 0,
    carbs: 14,
    fat: 0,
    serving: "1 tbsp (20g)",
  },
  honey: {
    calories: 64,
    protein: 0,
    carbs: 17,
    fat: 0,
    serving: "1 tbsp (21g)",
  },
  sugar: {
    calories: 16,
    protein: 0,
    carbs: 4,
    fat: 0,
    serving: "1 tsp (4g)",
  },
  brownie: {
    calories: 260,
    protein: 3,
    carbs: 36,
    fat: 12,
    serving: "1 brownie (60g)",
  },
  doughnut: {
    calories: 253,
    protein: 4,
    carbs: 30,
    fat: 14,
    serving: "1 doughnut (60g)",
  },
  donut: {
    calories: 253,
    protein: 4,
    carbs: 30,
    fat: 14,
    serving: "1 doughnut (60g)",
  },
};

for (const [name, food] of Object.entries(EVERYDAY_OTHER_NAMES))
  FOOD_DB[name] = FOOD_DB[food];

/**
 * Maps non-canonical FOOD_DB keys to their canonical equivalent. Only
 * include pairs whose macros are byte-identical — different foods that
 * happen to share macros (e.g. cheese/cheddar, yogurt/greek yogurt,
 * protein powder/whey) are deliberately NOT aliased here, because the
 * user typing both probably means two distinct things.
 *
 * Used by the post-parse merge in parseFoodText so that "eggs, boiled
 * egg" doesn't produce two rows with identical totals.
 */
const FOOD_ALIASES: Record<string, string> = {
  // ── Egg cluster (78 / 6 / 1 / 5) ──
  eggs: "egg",
  "boiled egg": "egg",
  // (poached egg differs at 71 cal — not aliased)
  // (fried/scrambled differ — not aliased)

  // ── Plurals ──
  pancakes: "pancake",
  crackers: "cracker",
  dumplings: "dumpling",
  carrots: "carrot",
  mushrooms: "mushroom",
  tacos: "taco",
  cookies: "cookie",

  // ── Regional / spelling variants of the same product ──
  prawns: "shrimp", // UK ↔ US
  mince: "ground beef", // UK ↔ US
  beef: "ground beef", // generic ↔ specific (DB treats equal)
  toast: "bread", // toasted ↔ untoasted (DB treats equal)
  oatmeal: "oats",
  porridge: "oats",
  "porridge oats": "oats",
  "rolled oats": "oats",
  "potato chips": "crisps", // US ↔ UK (the snack)
  mash: "mashed potato",
  omelet: "omelette", // US ↔ UK
  houmous: "hummus", // the UK supermarket spelling
  wing: "chicken wing", // wings are chicken wings
  lager: "beer", // a lager is a beer; the row is the same
  "french fries": "fries",
  courgette: "zucchini", // UK ↔ US
  aubergine: "eggplant", // UK ↔ US
  yoghurt: "yogurt",
  "greek yoghurt": "greek yogurt",
  mayo: "mayonnaise",
  donut: "doughnut",
  lasagna: "lasagne", // US ↔ UK
  "macaroni cheese": "mac and cheese", // the UK name
};

/** Canonical form of a FOOD_DB key. Non-aliased keys pass through. */
function canonicalKey(key: string): string {
  return FOOD_ALIASES[key] ?? key;
}

/**
 * What one of a food weighs, for foods weighed by the portion but eaten
 * in pieces. A count of them counts pieces: "6 chicken wings" logged six
 * 100 g portions, 600 g of wings, and "10 almonds" 280 g of nuts. Weights
 * are edible portions from USDA household measures. A bare food keeps its
 * portion, and a count of something else ("2 cans of sardines", "3 bowls
 * of grapes") keeps counting that.
 */
const PIECE_GRAMS: Record<string, number> = {
  ...EVERYDAY_FOODS.pieces,
  "chicken wing": 34,
  wing: 34,
  "chicken thigh": 52,
  prawns: 6,
  shrimp: 6,
  sardines: 12,
  strawberries: 12,
  grapes: 5,
  cherries: 8,
  mushroom: 18,
  mushrooms: 18,
  almonds: 1.2,
  cashews: 1.6,
  nuts: 1.5,
  peanuts: 1,
  walnuts: 4,
  raisins: 0.5,
  raspberries: 4,
  blueberries: 1.5,
  crisps: 2,
  "tortilla chips": 2,
  doritos: 2,
  fries: 5,
  "chicken breast": 150,
  "salmon fillet": 130,
  "cod fillet": 120,
  steak: 150,
  asparagus: 18,
  cucumber: 200,
  grapefruit: 246,
  mango: 165,
  cracker: 3,
  crackers: 3,
  "rice cake": 9,
};

/** Foods people buy by the bag or the portion. "10 chips" are ten chips; "2
 *  crisps" are more likely two packets than 4 g, so so few are a guess. */
const BY_THE_BAG = new Set([
  "chips",
  "oven chips",
  "sweet potato fries",
  "fries",
  "crisps",
  "tortilla chips",
  "doritos",
  "prawn crackers",
  "wotsits",
  "monster munch",
  "quavers",
  "skips",
  "hula hoops",
  "ravioli",
  "tortellini",
]);
const FEW = 3;

/** The grams of one piece when `rest` names the food itself, plural or
 *  not, and nothing it comes in. */
function pieceGrams(key: string, rest: string): number | null {
  const grams = PIECE_GRAMS[key];
  if (!grams) return null;
  const typed = rest.toLowerCase().trim();
  const singular = typed.split(/\s+/).map(depluralize).join(" ");
  const keySingular = key.split(/\s+/).map(depluralize).join(" ");
  return typed === key || singular === keySingular ? grams : null;
}

/** A British (imperial) pint. */
const PINT_ML = 568;
const OZ_GRAMS = 28.3495;
const LB_GRAMS = 453.592;
const FL_OZ_ML = 29.5735;

const MASS_UNIT_ALIASES: Record<string, "kg" | "g" | "oz" | "lb" | "lbs"> = {
  kg: "kg",
  kilogram: "kg",
  kilograms: "kg",
  kilo: "kg",
  kilos: "kg",
  g: "g",
  gr: "g",
  gram: "g",
  grams: "g",
  gramme: "g",
  grammes: "g",
  oz: "oz",
  ounce: "oz",
  ounces: "oz",
  lb: "lb",
  lbs: "lbs",
  pound: "lb",
  pounds: "lbs",
};

const VOL_UNIT_ALIASES: Record<string, "ml" | "l"> = {
  ml: "ml",
  milliliter: "ml",
  milliliters: "ml",
  millilitre: "ml",
  millilitres: "ml",
  l: "l",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
};

const MASS_UNIT_RE =
  "kg|kilograms?|kilos?|gr|grams?|grammes?|g|oz|ounces?|lbs?|pounds?";
const VOL_UNIT_RE = "ml|millilit(?:er|re)s?|lit(?:er|re)s?|l";

const LEADING_MASS_RE = new RegExp(
  `^(\\d+(?:\\.\\d+)?)\\s*(${MASS_UNIT_RE})\\b\\s+(?:of\\s+)?(.+)`,
  "i"
);
const LEADING_VOL_RE = new RegExp(
  `^(\\d+(?:\\.\\d+)?)\\s*(${VOL_UNIT_RE})\\b\\s+(?:of\\s+)?(.+)`,
  "i"
);
const LEADING_AMOUNT_RE = new RegExp(
  `^(\\d+(?:\\.\\d+)?)\\s*(fl\\.?\\s*oz|${MASS_UNIT_RE}|${VOL_UNIT_RE})\\b\\s+(?:of\\s+)?(.+)`,
  "i"
);
const WRITTEN_UNIT_RE = new RegExp(
  `^(fl\\.?\\s*oz|fluid\\s+ounces?|${MASS_UNIT_RE}|${VOL_UNIT_RE})\\b\\s+(?:of\\s+)?(.+)`,
  "i"
);
const TRAILING_UNIT_RE = new RegExp(
  `^(.+?)\\s+(\\d+(?:\\.\\d+)?)\\s*(fl\\.?\\s*oz|fluid\\s+ounces?|${MASS_UNIT_RE}|${VOL_UNIT_RE})$`,
  "i"
);
const AMOUNT = `\\d+(?:\\.\\d+)?\\s*(?:fl\\.?\\s*oz|${MASS_UNIT_RE}|${VOL_UNIT_RE})\\b`;

const THOUSANDS_FIRST_RE = new RegExp(
  `(^|[,\\n]\\s*)(\\d{1,3}),(?=\\d{3}\\s*(?:${MASS_UNIT_RE}|${VOL_UNIT_RE})\\b)`,
  "gi"
);
const THOUSANDS_LAST_RE = new RegExp(
  `(\\d{1,3}),(?=\\d{3}\\s*(?:${MASS_UNIT_RE}|${VOL_UNIT_RE})\\s*(?:$|[,\\n]))`,
  "gi"
);
/** The commas inside a number taken out, so that those left stand between
 *  foods: "1,5 bananas" is 1.5 and "1,500g potatoes" is 1500g. "2 eggs,100g
 *  ham" keeps its comma: the 100g there has a food before it. */
export function withoutNumberCommas(input: string): string {
  return input
    .replace(/(\d),(\d{1,2})(?!\d)/g, "$1.$2")
    .replace(THOUSANDS_FIRST_RE, "$1$2")
    .replace(THOUSANDS_LAST_RE, "$1");
}

const LAST_COUNTED_RE = new RegExp(
  `^.*[a-z] (?=(?:\\d+|${AMOUNT}) [a-z])`,
  "i"
);
/** The food named in the last part of what is typed, without its amount:
 *  "2 eggs, 200g chick" is "chick", "a tin of tun" is "tun". A name that
 *  opens with a number ("7 up") keeps it, and a second count opens a new
 *  part, comma or not ("3 eggs 1 toa" is "toa"). */
export function foodSearchWords(input: string): string {
  const last = (withoutNumberCommas(input).split(",").pop() ?? "")
    .trim()
    .replace(LAST_COUNTED_RE, "");
  const { rest } = extractQty(last);
  const text = readable(rest);
  // "Double cr" is on its way to double cream, not a double of "cr".
  if (NAMES_LONGEST_FIRST.some((name) => name.startsWith(text))) return rest;
  const food = takeMeasure(text)?.food;
  // The typed words are kept as typed, so what is left of the part is its
  // amount (`applyFoodSuggestionToInput`).
  return food && rest.toLowerCase().endsWith(food)
    ? rest.slice(rest.length - food.length)
    : rest;
}

/**
 * Replace the trailing food fragment with a tapped autocomplete suggestion
 * while preserving any typed quantity AND unit prefix (e.g. "200g chi" ->
 * "200g chicken breast", "200 grams chi" -> "200 grams chicken breast",
 * "1 tbsp pea" -> "1 tbsp peanut butter", "a dozen eg" -> "a dozen eggs").
 * Without preserving the unit, "200g chi" became "200 chicken breast"
 * (200 servings = ~49,600 kcal).
 */
export function applyFoodSuggestionToInput(
  input: string,
  suggestionName: string
): string {
  const parts = withoutNumberCommas(input).split(/,/);
  const lastPart = (parts[parts.length - 1] || "").trim();
  const words = foodSearchWords(lastPart);
  const rawPrefix = lastPart.endsWith(words)
    ? lastPart.slice(0, lastPart.length - words.length).trim()
    : "";
  const prefix = rawPrefix ? rawPrefix + " " : "";
  parts[parts.length - 1] = " " + prefix + suggestionName.toLowerCase();
  return parts.join(",").trim();
}

function parseUnitMeasure(
  num: number,
  rawUnit: string,
  rest: string,
  labelNum?: string
): {
  qty: number;
  grams?: number;
  ml?: number;
  portionLabel: string;
  rest: string;
} | null {
  if (!Number.isFinite(num) || num < 0) return null;
  const compact = rawUnit
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\s+/g, " ")
    .trim();
  const displayNum = labelNum ?? String(Math.round(num * 100) / 100);
  if (
    compact === "fl oz" ||
    compact === "fluid ounce" ||
    compact === "fluid ounces"
  ) {
    return {
      qty: 1,
      ml: num * FL_OZ_ML,
      portionLabel: `${displayNum} fl oz`,
      rest,
    };
  }
  const massUnit = MASS_UNIT_ALIASES[compact];
  if (massUnit) {
    const grams =
      massUnit === "kg"
        ? num * 1000
        : massUnit === "oz"
          ? num * OZ_GRAMS
          : massUnit === "lb" || massUnit === "lbs"
            ? num * LB_GRAMS
            : num;
    return {
      qty: 1,
      grams,
      portionLabel: `${displayNum}${massUnit}`,
      rest,
    };
  }
  const volUnit = VOL_UNIT_ALIASES[compact];
  if (volUnit) {
    return {
      qty: 1,
      ml: volUnit === "l" ? num * 1000 : num,
      portionLabel: `${displayNum}${volUnit}`,
      rest,
    };
  }
  return null;
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};
/** "a dozen eggs", "half a dozen eggs", "2 dozen oysters", "a couple of
 *  beers", "a pair of kippers". */
const DOZEN_RE =
  /^(?:an?\s+|one\s+|(\d+)\s+|(half)\s+(?:a\s+)?)?(dozen|couple|pair)\s+(?:of\s+)?(.+)/i;
const NUMBER_WORD_RE = new RegExp(
  `^(${Object.keys(NUMBER_WORDS).join("|")})\\s+(.+)`,
  "i"
);
/** Dishes named by a number, in the singular: "3 bean salad". */
const NUMBERED_DISH_RE =
  /^(?:two|three|four|five|[2-5])[- ](?:cheese|bean|meat) (?:pizza|pasta|salad|chilli|chili|soup|stew)$/i;
const UNICODE_FRACTIONS: Record<string, number> = {
  "½": 1 / 2,
  "¼": 1 / 4,
  "¾": 3 / 4,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
};

/** "of", "of a", "an" between a fraction and its food: "half of an avocado". */
function afterFraction(rest: string): string {
  return rest.replace(/^(?:of\s+)?(?:an?\s+|the\s+)?/i, "").trim();
}

/**
 * A count written as a fraction or a word: "1/2 avocado", "1 1/2 cups",
 * "½ avocado", "half an avocado", "a quarter of a pizza", "two eggs".
 * Before this a fraction was no count at all (the whole avocado was
 * logged for half) and a number word was part of the name ("two eggs"
 * found one egg). A segment that is itself a food's name is left alone,
 * so a dish named with a number keeps its name.
 */
function fractionOrWordCount(
  segment: string
): { qty: number; rest: string } | null {
  if (FOOD_DB[segment.toLowerCase()]) return null;
  let m = segment.match(DOZEN_RE);
  if (m) {
    const each = m[3].toLowerCase() === "dozen" ? 12 : 2;
    return {
      qty: each * (m[1] ? Number(m[1]) : m[2] ? 1 / 2 : 1),
      rest: m[4].trim(),
    };
  }
  m = segment.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)\s+(.+)/);
  if (m && Number(m[3]) > 0) {
    return {
      qty: Number(m[1]) + Number(m[2]) / Number(m[3]),
      rest: afterFraction(m[4]),
    };
  }
  m = segment.match(/^(\d+)\s*\/\s*(\d+)\s+(.+)/);
  if (m && Number(m[2]) > 0) {
    return { qty: Number(m[1]) / Number(m[2]), rest: afterFraction(m[3]) };
  }
  m = segment.match(/^(\d+)?\s*([½¼¾⅓⅔])\s*(.+)/);
  if (m) {
    return {
      qty: (m[1] ? Number(m[1]) : 0) + UNICODE_FRACTIONS[m[2]],
      rest: afterFraction(m[3]),
    };
  }
  m = segment.match(/^(?:an?\s+)?(half|quarter)\s+(.+)/i);
  if (m) {
    return {
      qty: m[1].toLowerCase() === "half" ? 1 / 2 : 1 / 4,
      rest: afterFraction(m[2]),
    };
  }
  m = segment.match(NUMBER_WORD_RE);
  if (m) return { qty: NUMBER_WORDS[m[1].toLowerCase()], rest: m[2].trim() };
  return null;
}

/** The row's name for a count: "eggs (x2)", "avocado (x0.5)", "avocado". */
function countedName(rest: string, qty: number): string {
  return qty > 0 && qty !== 1
    ? `${rest} (x${Math.round(qty * 100) / 100})`
    : rest;
}

/**
 * Attempt to extract a quantity prefix like "2 eggs" → { qty: 2, rest: "eggs" }
 * Also handles "a" and "an" as qty=1.
 * Handles missing spaces: "2chocolate" → { qty: 2, rest: "chocolate" }
 *
 * Mass/volume units (`g`, `kg`, `ml`, `l`) are detected separately and
 * returned as `grams` / `ml` instead of `qty`. The caller scales macros
 * against the FOOD_DB serving's gram/ml count. Without this branch, an
 * input like "200g chicken" was hitting the bare-number regex below
 * (`200 → qty=200, rest="g chicken"`) and producing ~33000 calories
 * via the word-boundary match on "chicken". The unit branch fires
 * first so the bare-number path never sees those segments.
 *
 * `portionLabel` mirrors the user's typed unit ("200g", "1.5kg",
 * "150ml") so the diary row reads back what they wrote. Whitespace
 * between number and unit is normalised out ("200 g" → "200g") for
 * a tidy display.
 */
function extractQty(typed: string): {
  qty: number;
  grams?: number;
  ml?: number;
  portionLabel?: string;
  /** How the row's name opens when it is not the portion label alone:
   *  "1 pint of" before "lager". */
  namePrefix?: string;
  /** A number or "a"/"an" was typed: "6 wings", "a wing". */
  counted?: boolean;
  rest: string;
} {
  // "A 300g pizza" is 300g, and "an 8oz steak" 8oz.
  const segment = typed.replace(/^an?\s+(?=\d)/i, "");
  // A name that opens with a number is a name: "7up" is not seven of "up",
  // nor "four cheese pizza" four of them.
  if (FOOD_DB[segment.toLowerCase()] || NUMBERED_DISH_RE.test(segment))
    return { qty: 1, rest: segment };
  // Nor is "2 g and t" two grams.
  const ofName = segment.match(/^(\d+) (.+)/);
  if (ofName && exactKey(readable(ofName[2])))
    return { qty: Number(ofName[1]), counted: true, rest: ofName[2] };
  // "2x eggs", "2 x eggs", and "eggs x2", "eggs (x2)" as the diary writes it.
  const timesBefore = segment.match(/^(\d+(?:\.\d+)?)\s*[x×]\s+(.+)/i);
  // "2 x 30g cheese" is 60g.
  const each = timesBefore?.[2].match(LEADING_AMOUNT_RE);
  if (timesBefore && each) {
    const parsed = parseUnitMeasure(
      parseFloat(timesBefore[1]) * parseFloat(each[1]),
      each[2],
      each[3].trim()
    );
    if (parsed) return parsed;
  }
  if (timesBefore)
    return {
      qty: parseFloat(timesBefore[1]),
      counted: true,
      rest: timesBefore[2].trim(),
    };
  const timesAfter = segment.match(
    /^(\D.*?)\s*\(?\s*\b[x×]\s*(\d+(?:\.\d+)?)\)?$/i
  );
  if (timesAfter)
    return {
      qty: parseFloat(timesAfter[2]),
      counted: true,
      rest: timesAfter[1].trim(),
    };
  // A 12 inch pizza is one pizza, and a 6 pack of beer six beers.
  if (/^\d+(?:\.\d+)?\s*-?\s*(?:["”″]|inch(?:es)?\b)/i.test(segment))
    return { qty: 1, counted: true, rest: segment };
  const pack = segment.match(/^(?:an?\s+)?(\d+)[\s-]*packs?\s+(?:of\s+)?(.+)/i);
  if (pack) {
    const food = pack[2].trim();
    return {
      qty: Number(pack[1]),
      counted: true,
      // Six bags of crisps, not six crisps.
      rest: /\b(?:crisps|chips|walkers|doritos)$/i.test(food)
        ? `packets of ${food}`
        : food,
    };
  }
  // "a kilo of chicken", "an ounce of cheese", "a litre of milk".
  const article = segment.match(/^an?\s+(.+)/i);
  const oneUnit = article?.[1].match(WRITTEN_UNIT_RE);
  if (article && oneUnit && / of /i.test(article[1])) {
    const parsed = parseUnitMeasure(1, oneUnit[1], oneUnit[2].trim());
    if (parsed) return parsed;
  }
  // Fluid ounces: "12 fl oz milk" / "8fl oz coffee" (must precede oz mass match)
  const flOzMatch = segment.match(
    /^(\d+(?:\.\d+)?)\s*(fl\.?\s*oz|fluid\s+ounces?)\b\s+(?:of\s+)?(.+)/i
  );
  if (flOzMatch) {
    const parsed = parseUnitMeasure(
      parseFloat(flOzMatch[1]),
      flOzMatch[2],
      flOzMatch[3].trim(),
      String(parseFloat(flOzMatch[1]))
    );
    if (parsed) return parsed;
  }
  // Mass: "200g chicken" / "200 grams chicken" / "1.5kg rice" / "6oz chicken" / "0.5 lb beef"
  const massMatch = segment.match(LEADING_MASS_RE);
  if (massMatch) {
    const parsed = parseUnitMeasure(
      parseFloat(massMatch[1]),
      massMatch[2],
      massMatch[3].trim(),
      String(parseFloat(massMatch[1]))
    );
    if (parsed) return parsed;
  }
  // Volume: "150ml milk" / "150 millilitres milk" / "1l water" / "1 liter milk"
  const volMatch = segment.match(LEADING_VOL_RE);
  if (volMatch) {
    const parsed = parseUnitMeasure(
      parseFloat(volMatch[1]),
      volMatch[2],
      volMatch[3].trim(),
      String(parseFloat(volMatch[1]))
    );
    if (parsed) return parsed;
  }
  // Pints: "a pint of lager", "2 pints of milk", "half a pint of beer".
  // A British pint is 568 ml, and the drink scales against its row's ml
  // as "568ml lager" would; read as a count, a pint of beer logged one
  // 355 ml can and a pint of milk one 240 ml glass.
  const pintMatch = segment.match(
    /^(?:(\d+(?:\.\d+)?)\s*|(?:an?|one)\s+|(half)\s+(?:an?\s+)?)?pints?\s+(?:of\s+)?(.+)/i
  );
  if (pintMatch) {
    const pints = pintMatch[2]
      ? 0.5
      : pintMatch[1]
        ? parseFloat(pintMatch[1])
        : 1;
    const portionLabel =
      pints === 0.5
        ? "half a pint"
        : `${pints} ${pints === 1 ? "pint" : "pints"}`;
    return {
      qty: 1,
      ml: pints * PINT_ML,
      portionLabel,
      namePrefix: `${portionLabel} of`,
      rest: pintMatch[3].trim(),
    };
  }
  // "1/2 avocado", "half an avocado", "two eggs"; "two pints of lager";
  // "1/2 kg chicken", "half a lb beef", "1/2 oz almonds", "1/2 l milk".
  const written = fractionOrWordCount(segment);
  if (written) {
    const pints = written.rest.match(/^pints?\s+(?:of\s+)?(.+)/i);
    if (pints) {
      const portionLabel =
        written.qty === 0.5
          ? "half a pint"
          : `${Math.round(written.qty * 100) / 100} ${written.qty === 1 ? "pint" : "pints"}`;
      return {
        qty: 1,
        ml: written.qty * PINT_ML,
        portionLabel,
        namePrefix: `${portionLabel} of`,
        rest: pints[1].trim(),
      };
    }
    const writtenUnit = written.rest.match(WRITTEN_UNIT_RE);
    if (writtenUnit) {
      const parsed = parseUnitMeasure(
        written.qty,
        writtenUnit[1],
        writtenUnit[2].trim()
      );
      if (parsed) return parsed;
    }
    return { qty: written.qty, counted: true, rest: written.rest };
  }
  // A measure written after the food: "chicken breast 200g", "milk 300ml",
  // "chicken 6oz", "milk 12 fl oz", "1 chicken 200g". Checked before bare
  // leading numbers so "1 chicken 200g" scales by 200g instead of logging
  // 1 serving with "200g" stuck in the food name.
  const trailing = segment.match(TRAILING_UNIT_RE);
  if (trailing) {
    const num = parseFloat(trailing[2]);
    const leftRaw = trailing[1].trim();
    const leadingOne = leftRaw.match(/^(?:an?|1)\s+(.+)/i);
    const hasLeadingCount = /^\d+(?:\.\d+)?\s+/.test(leftRaw) && !leadingOne;
    if (!hasLeadingCount) {
      const rest = (leadingOne ? leadingOne[1] : leftRaw).trim();
      const parsed = parseUnitMeasure(num, trailing[3], rest, String(num));
      if (parsed) return parsed;
    }
  }
  // "2 eggs" or "2.5 servings"
  const match = segment.match(/^(\d+(?:\.\d+)?)\s+(.+)/);
  if (match) {
    return { qty: parseFloat(match[1]), counted: true, rest: match[2].trim() };
  }
  // "2chocolate" — number glued to text (no space)
  const gluedMatch = segment.match(/^(\d+(?:\.\d+)?)([a-zA-Z].*)$/);
  if (gluedMatch) {
    return {
      qty: parseFloat(gluedMatch[1]),
      counted: true,
      rest: gluedMatch[2].trim(),
    };
  }
  // "a slice of toast" → qty=1, rest="slice of toast"
  const aMatch = segment.match(/^an?\s+(.+)/i);
  if (aMatch) {
    return { qty: 1, counted: true, rest: aMatch[1].trim() };
  }
  // "eggs 2" is two eggs.
  const countAfter = segment.match(/^([a-z][a-z' -]*) ([1-9]|1[0-2])$/i);
  if (countAfter)
    return {
      qty: Number(countAfter[2]),
      counted: true,
      rest: countAfter[1].trim(),
    };
  return { qty: 1, rest: segment };
}

/**
 * Pull the grams count out of a FOOD_DB serving string. A serving
 * weighed out leads with its grams ("85g cooked", "170g"); a counted
 * one gives its weight in brackets ("1 large (50g)", "1 tbsp (14g)").
 * Returns null when the serving is ml-based (drinks) so callers fall
 * back to the volume helper.
 */
function parseServingGrams(serving: string): number | null {
  const m =
    serving.match(/^(\d+(?:\.\d+)?)g\b/) ??
    serving.match(/\((\d+(?:\.\d+)?)g\)/);
  return m ? parseFloat(m[1]) : null;
}

/** Volume counterpart for drinks: "240ml", "148ml glass", "1 can (355ml)". */
function parseServingMl(serving: string): number | null {
  const m =
    serving.match(/^(\d+(?:\.\d+)?)ml\b/) ??
    serving.match(/\((\d+(?:\.\d+)?)ml\)/);
  return m ? parseFloat(m[1]) : null;
}

const HOUSEHOLD_UNIT_ALIASES: Record<string, string> = {
  tablespoon: "tbsp",
  tbsp: "tbsp",
  teaspoon: "tsp",
  tsp: "tsp",
  cup: "cup",
};

/** Teaspoon equivalents for exact household volume conversions (1 tbsp = 3 tsp, 1 cup = 48 tsp). */
const SPOON_CUP_TSP: Record<string, number> = {
  tsp: 1,
  tbsp: 3,
  cup: 48,
};

/**
 * How many of the typed unit a serving holds, when it counts them:
 * "2 tbsp (32g)" holds 2 tbsp, "2 slices (16g)" 2 slices, "1 omelette
 * (2 eggs)" 2 eggs. A count typed against that unit ("2 tbsp peanut
 * butter", "1 tablespoon peanut butter", "3 tsp olive oil", "3 egg omelette")
 * counts units, not servings: multiplied as servings, 2 tbsp logged 4.
 */
function servingUnits(serving: string, rest: string): number | null {
  const rawUnit = depluralize(rest.toLowerCase().split(/\s+/)[0] ?? "");
  if (rawUnit.length < 2) return null;
  const typedUnit = HOUSEHOLD_UNIT_ALIASES[rawUnit] ?? rawUnit;
  for (const m of serving
    .toLowerCase()
    .matchAll(/(\d+(?:\.\d+)?)(?:\/(\d+))?\s+([a-z]+)/g)) {
    const rawServingUnit = depluralize(m[3]);
    const servingUnit =
      HOUSEHOLD_UNIT_ALIASES[rawServingUnit] ?? rawServingUnit;
    const count = Number(m[1]) / (m[2] ? Number(m[2]) : 1);
    if (servingUnit === typedUnit) return count;
    const servingTsp = SPOON_CUP_TSP[servingUnit];
    const typedTsp = SPOON_CUP_TSP[typedUnit];
    if (servingTsp && typedTsp) {
      return count * (servingTsp / typedTsp);
    }
  }
  return null;
}

/** How many servings of a row were typed, and whether that is a guess. */
interface Portion {
  times: number;
  /** A count was multiplied by a serving nothing says one of them is: "6
   *  chicken" is six 150 g portions only because the row is one. */
  guessed: boolean;
}

/** A gram of these is about a millilitre, so either measure will do. */
const GRAM_PER_ML_RE =
  /^(?:(?:double |single )?cream|creme fraiche|custard|gravy)$|\bsoup$/;

/** A helping, which holds many of the food: "4 ribs" are not four portions
 *  of ribs. One of anything else is one of the food. */
const A_HELPING_RE = /^1 (?:portion|serving|bowl|plate)\b/;

/** Scale only against a compatible reference. Mass and volume cannot be
 *  interchanged without food-specific conversion data. */
function foodPortion(
  key: string,
  amount: ReturnType<typeof extractQty>
): Portion | null {
  const { serving } = FOOD_DB[key];
  const { qty } = amount;
  const servingGrams = parseServingGrams(serving);
  const servingMl = parseServingMl(serving);
  const known = (times: number): Portion => ({ times, guessed: false });
  const text = readable(amount.rest);
  const typed = measureIn(text);
  // "Carrot sticks" with no count is carrot, as a bare "carrots" is.
  const measure = typed?.after && !amount.counted ? null : typed;
  if (amount.counted || measure) {
    const piece = amount.counted ? pieceGrams(key, text) : null;
    if (piece && servingGrams)
      return {
        times: (qty * piece) / servingGrams,
        guessed: qty > 0 && qty <= FEW && BY_THE_BAG.has(key),
      };
    const units = servingUnits(serving, text);
    if (units) return known(qty / units);
  }
  const either = GRAM_PER_ML_RE.test(key) ? (servingGrams ?? servingMl) : null;
  if (amount.grams !== undefined) {
    const whole = servingGrams ?? either;
    return whole ? known(amount.grams / whole) : null;
  }
  if (amount.ml !== undefined) {
    const whole = servingMl ?? either;
    return whole ? known(amount.ml / whole) : null;
  }
  if (!amount.counted && !measure) return known(qty);
  if (measure) {
    const holds = measureHolds(
      measure,
      (name) => name === key || FOOD_DB[name] === FOOD_DB[key]
    );
    const whole = servingGrams ?? servingMl;
    if (holds && whole) return known((qty * holds) / whole);
    const named = servingUnits(serving, measure.unit);
    if (named) return known(qty / named);
    const onePiece = PIECE_GRAMS[key];
    if (measure.unit === "piece" && onePiece && servingGrams)
      return known((qty * onePiece) / servingGrams);
    if (
      isOneServing(measure, key, servingMl !== null) ||
      new RegExp(`^1 [a-z ]*\\b${measure.unit}\\b`).test(serving) ||
      (measure.unit === "piece" &&
        (qty === 1 ||
          (serving.startsWith("1 ") && !A_HELPING_RE.test(serving))))
    )
      return known(qty);
    return { times: qty, guessed: true };
  }
  // "6 pieces" of sushi: a count of the food is a count of its pieces.
  const pieces = serving.match(/^(\d+) pieces/);
  if (pieces) return known(qty / Number(pieces[1]));
  // A row for one of something, or a drink, counts itself; so does a row
  // with no weight. A weighed portion does not, nor does a helping.
  const countsItself =
    !A_HELPING_RE.test(serving) &&
    (/^1 (?!tbsp)/.test(serving) ||
      servingMl !== null ||
      servingGrams === null);
  return {
    times: qty,
    guessed: qty !== 0 && qty !== 1 && !countsItself,
  };
}

/** The measure in a phrase, unless the phrase is a food's own name
 *  ("chocolate bar", "double cream"). */
function measureIn(text: string): Measure | null {
  return exactKey(text) ? null : takeMeasure(text);
}

/**
 * Edit distance for typos. Swapping two neighbouring letters ("chciken")
 * is one slip, as it is on a keyboard, not two (optimal string alignment).
 */
function editDistance(a: string, b: string): number {
  const m = a.length,
    n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    Array(n + 1).fill(0)
  );
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j - 1], dp[i - 1][j], dp[i][j - 1]);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

/**
 * How many slips a typed word may carry and still be read as a food in
 * the table. A correction that lands on a different food logs the wrong
 * thing with no warning, where a food the table does not know is flagged
 * as unknown, so short words get none: "jam" is one letter from "ham",
 * "cob" from "cod". Two slips in a five-letter word read "lager" and
 * "cider" as "liver", so four to seven letters get one ("chiken",
 * "rcie"), and only longer words get two ("brocolli").
 */
function typoAllowance(word: string): number {
  if (word.length <= 3) return 0;
  return word.length < 8 ? 1 : 2;
}

/**
 * Foods one slip from a different row, which the table does not have.
 * Typed, they mean themselves: a pasty is not pasta, port is not pork,
 * bitter is not butter. A food that has a row needs no entry here, since
 * an exact match comes first, and nor does a word whose first letter
 * differs (`findBestMatch` never changes it).
 */
const NOT_TYPOS = new Set([
  "pasty",
  "port",
  "bitter",
  "batter",
  "soba",
  "beet",
  "chops",
  "chop",
]);

/** The table names its dishes with "and" ("fish and chips"); people
 *  often type "&". */
function andForAmpersand(text: string): string {
  return text.replace(/\s+&\s+/g, " and ");
}

/** Typed words as the table spells them: lower case, a phone's curly
 *  apostrophes straight, accents and stray brackets gone. */
function readable(text: string): string {
  return andForAmpersand(text.toLowerCase())
    .replace(/[‘’]/g, "'")
    .normalize("NFD")
    .replace(/[\u0300-\u036f()"!?]/g, "")
    .replace(/\.(?=\s|$)/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Strip common plural suffixes: "bars" → "bar", "berries" → "berry",
 *  "potatoes" → "potato". "-es" is the plural only after s, x, z, ch, sh
 *  and o; elsewhere the e is the word's own ("pies" → "pie", "cakes" →
 *  "cake"), and dropping it made "2 mince pies" two portions of mince. */
function depluralize(word: string): string {
  if (word.endsWith("ies") && word.length > 4) return word.slice(0, -3) + "y";
  if (/(?:s|x|z|ch|sh|o)es$/.test(word) && word.length > 3)
    return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3)
    return word.slice(0, -1);
  return word;
}

/**
 * Plain bases a dish is built on: a food named with one is on it or in
 * it, and adds ("chicken salad", "cheese omelette", "tuna pasta"). Every
 * other dish is made with its filling, which its row already holds:
 * "chicken wrap" is a wrap, "beef burrito" a burrito.
 */
const DISH_BASES = new Set([
  "salad",
  "omelette",
  "omelet",
  "greek salad",
  "pasta salad",
  "toast",
  "bagel",
  "bread",
  "sourdough",
  "pasta",
  "noodles",
  "rice",
  "brown rice",
  "couscous",
  "potato",
  "jacket potato",
  "sweet potato",
  "mash",
  "mashed potato",
  "porridge",
  "oats",
  "oatmeal",
  "tortilla",
  "pita",
  "naan",
  "flatbread",
  "cracker",
  "crackers",
  "rice cake",
  "roll",
  "bap",
  "cob",
  "bun",
  "bread roll",
  "bread bun",
  "barm",
  "baguette",
  "ciabatta",
  "crumpets",
  "english muffin",
  "oatcakes",
  "cream crackers",
  "quinoa",
  "spaghetti",
  "macaroni",
  "penne",
  "pitta",
  "coke",
  "diet coke",
  "lemonade",
  "tonic water",
  "soda",
]);

/** Dishes made with their filling, so a filling named with one is in its
 *  row already. Any other food that leaves one out says so (`check`). */
const MADE_DISH_RE =
  /(?:sandwich|toastie|wrap|burrito|taco|quesadilla|kebab|pie|pasty|pizza|quiche|soup|stew|casserole|curry|korma|masala|biryani|burger|sausages?|crisps|cake|cakes|muffin|cookies?|biscuits?|cheesecake|bar|doughnut|donut|brownie|croissant|pancakes?|waffle|yogh?urt|ice cream|milkshake|smoothie|juice|jam|crumble|pudding|risotto|lasagn[ea]|sushi|dumplings?|ravioli|nachos|stir fry|ramen|pho|bake|sauce|granola|cereal|muesli|protein powder|shake|fried rice|jerky|popcorn|gravy|squash|jelly|trifle|scone|enchiladas|gel|cider|gin|vodka|stroganoff|moussaka|chow mein|pad thai|latte|cappuccino|flat white|mocha|hot chocolate)s?$/;

/** A kind of a food beside the food itself is one food, the kind: "naan
 *  bread", "cod fish", "cashew nuts". */
const KINDS: Record<string, string> = {
  bread:
    "sourdough|naan|pita|pitta|ciabatta|baguette|flatbread|brioche|chapatis|roti|malt loaf|garlic bread|toast",
  cheese:
    "cheddar|mozzarella|parmesan|halloumi|feta|brie|camembert|stilton|cottage cheese",
  nuts: "almonds|cashews|walnuts|peanuts|pistachios|hazelnuts|pecans",
  fish: "cod|haddock|salmon|tuna|mackerel|trout|plaice|sea bass|seabass",
  biscuits:
    "digestives|hobnobs|rich tea|custard creams|bourbons|ginger nuts|shortbread|oreos",
  cereal:
    "weetabix|corn flakes|cornflakes|cheerios|shreddies|frosties|coco pops|rice krispies|special k|bran flakes|muesli",
  beer: "guinness|stout|bitter|ale|ipa|lager",
  steak: "beef|gammon",
  "ground beef": "beef|mince",
  mince: "beef",
  potato: "sweet potato|jacket potato|new potatoes",
};

/** Words that say how a food was cooked, cut, bought or sized, and leave
 *  its figures about as they are. Anything else beside a food is a word the
 *  reader did not use, and is said (`check`). */
const PLAIN_WORDS = new Set(
  (
    "of the a an my some and with in on at from " +
    "grilled roast roasted baked boiled poached steamed microwaved toasted smoked cooked griddled barbecued bbq oven " +
    "small medium large big little regular standard average normal " +
    "red green yellow white black brown pink golden " +
    "greek italian indian chinese thai irish scottish welsh british english spanish american mexican " +
    "fresh frozen tinned canned homemade home made plain organic lean whole wholemeal wholegrain wholewheat granary seeded multigrain " +
    "sliced diced chopped grated shredded crushed peeled ripe leftover hot cold warm iced chilled " +
    "margherita curly microwave vanilla mint choc crispy smashed mashed overnight malt king tiger baby garden salted unsalted skinless boneless seedless crunchy smooth thick thin mature mild extra strong instant decaf " +
    "tesco asda aldi lidl sainsbury's sainsburys morrisons waitrose co-op heinz warburtons hovis kingsmill greggs kellogg's kelloggs cadbury cadbury's birds eye mcvitie's mcvities mccain mcdonald's mcdonalds costa starbucks nero pret innocent tropicana arla uncle ben's bens tilda " +
    "sirloin rump ribeye rib-eye fillet breast thigh leg joint side bits chunks cubes strips leaves florets spears pieces piece slice slices portion " +
    "glass cup mug bowl plate tin can"
  ).split(" ")
);

/** "12 inch", "12\"": how wide a pizza is, and no amount of it. */
const INCHES_RE = /\d+(?:\.\d+)?\s*-?\s*(?:["”″]|inch(?:es)?\b)/gi;
/** A number left beside a food, with its unit. Not a percentage: "0% fat". */
const LOOSE_AMOUNT_RE = new RegExp(
  `${AMOUNT}|\\b\\d+(?:\\.\\d+)?\\b(?!\\s*%)`,
  "g"
);
const WHOLE_BIRD_RE = /\bwhole (?:[a-z]+ )?(?:chicken|duck|turkey)$/;

/** Two or three words that together change nothing. */
const PLAIN_PHRASES_RE =
  /\b(?:gluten|dairy|lactose)[- ]free\b|\bmixed lea(?:f|ves)\b|\bwhole (?:wheat|grain)\b|\bfree[- ]range\b|\bfull[- ]fat\b|\bair[- ]fried\b|\bdry[- ]fried\b|\bin (?:spring |salt )?(?:water|brine)\b|\bon the (?:bone|side)\b|\bno added sugar\b|\b(?:no|without|hold the) (?:any )?(?:added )?(?:sugar|sugars|milk|butter|salt|ice|cream|sauce|dressing|mayo|mayonnaise|oil)\b/g;
/** Words that change the figures by an amount no row knows, and hold a
 *  food's name that is not the food: "sugar free jelly" is not sugar. */
const CHANGED_PHRASES_RE =
  /\b(?:sugar|fat)[- ]free\b|\b(?:low|lower|reduced|half|zero)[- ](?:fat|sugar|calorie|cal|carb)\b|\b\d+% fat\b|\b(?:no|without) [a-z]+\b/g;

const DIET_RE =
  /\b(?:diet|zero|max|light|lite|slimline|sugar[- ]free|no sugar|no added sugar|low cal(?:orie)?)\b/g;
const SOFT_DRINKS = new Set([
  "coke",
  "coca cola",
  "coca-cola",
  "cola",
  "pepsi",
  "lemonade",
  "7up",
  "7 up",
  "sprite",
  "fanta",
  "tango",
  "dr pepper",
  "irn bru",
  "irn-bru",
  "ginger beer",
  "ginger ale",
  "tonic water",
  "tonic",
  "soda",
  "energy drink",
  "red bull",
  "monster",
  "monster energy",
  "lucozade",
]);

/** The row for a food weighed before cooking, by the row for it cooked. */
const DRY_ROWS: Record<string, string> = {
  rice: "dry rice",
  "white rice": "dry rice",
  "basmati rice": "dry rice",
  "jasmine rice": "dry rice",
  "brown rice": "dry rice",
  pasta: "dry pasta",
  spaghetti: "dry pasta",
  penne: "dry pasta",
  fusilli: "dry pasta",
  macaroni: "dry pasta",
  tagliatelle: "dry pasta",
  linguine: "dry pasta",
  noodles: "dry noodles",
  "egg noodles": "dry noodles",
  "rice noodles": "dry noodles",
  couscous: "dry couscous",
  quinoa: "dry quinoa",
  bulgur: "dry bulgur wheat",
  "bulgur wheat": "dry bulgur wheat",
  lentils: "dry lentils",
};
const RAW_ROWS: Record<string, string> = {
  chicken: "raw chicken",
  "chicken breast": "raw chicken",
  mince: "raw mince",
  beef: "raw mince",
  "ground beef": "raw mince",
  salmon: "raw salmon",
  "salmon fillet": "raw salmon",
  steak: "raw steak",
};
const UNCOOKED_RE = /\b(?:dry|dried|uncooked|raw)\b/;

/** Spreads and sauces: added to what they are on, and never the dish
 *  ("tuna mayo" is tuna with mayonnaise). */
const CONDIMENTS = new Set([
  "mayo",
  "mayonnaise",
  "butter",
  "jam",
  "honey",
  "hummus",
  "houmous",
  "cream cheese",
  "ketchup",
  "tomato ketchup",
  "red sauce",
  "brown sauce",
  "hp sauce",
  "bbq sauce",
  "barbecue sauce",
  "salad cream",
  "chilli sauce",
  "soy sauce",
  "marmalade",
  "syrup",
  "golden syrup",
  "gravy",
  "mustard",
  "english mustard",
  "dijon mustard",
  "wholegrain mustard",
  "mint sauce",
  "tartare sauce",
  "horseradish",
  "horseradish sauce",
  "lemon",
  "lemon juice",
  "lime",
  "lime juice",
]);

/** Every way the table's names are written, by the row they mean: the names
 *  themselves, and each in the singular, so "a chicken nugget" and "3 fish
 *  finger" find theirs. */
const NAMES: Record<string, string> = {};
for (const key of Object.keys(FOOD_DB)) NAMES[key] = key;
for (const key of Object.keys(FOOD_DB)) {
  const one = key.split(" ").map(depluralize).join(" ");
  // "Sweets" and "mints" are foods; "sweet" and "mint" are how one tastes.
  if (one !== "sweet" && one !== "mint") NAMES[one] ??= key;
}

/** The row a phrase is the exact name of, plural or not. */
function exactKey(text: string): string | null {
  return (
    NAMES[text] ?? NAMES[text.split(" ").map(depluralize).join(" ")] ?? null
  );
}

const NAMES_LONGEST_FIRST = Object.keys(NAMES).sort(
  (a, b) => b.length - a.length
);
const NAME_RES = new Map<string, RegExp>();
function nameRe(name: string): RegExp {
  let re = NAME_RES.get(name);
  if (!re) {
    re = new RegExp(
      `\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w'])`,
      "g"
    );
    NAME_RES.set(name, re);
  }
  return re;
}

interface NamedFood {
  key: string;
  at: number;
  end: number;
}

/** The foods a phrase names, in the order named. A longer name takes its
 *  words first: "peanut butter sandwich" names peanut butter and a
 *  sandwich, not butter. */
function foodsNamed(text: string): NamedFood[] {
  const found: NamedFood[] = [];
  for (const name of NAMES_LONGEST_FIRST) {
    if (!text.includes(name)) continue;
    for (const m of text.matchAll(nameRe(name))) {
      const at = m.index;
      const end = at + name.length;
      if (found.some((f) => at < f.end && end > f.at)) continue;
      found.push({ key: NAMES[name], at, end });
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

/** The closest key within the typed word's allowance (see
 *  `typoAllowance`), or null. */
function closestTypo(candidates: string[]): string | null {
  let bestKey: string | null = null;
  let bestDist = Infinity;
  for (const candidate of candidates) {
    if (NOT_TYPOS.has(candidate)) continue;
    const allowance = typoAllowance(candidate);
    for (const name of NAMES_LONGEST_FIRST) {
      // Words further apart in length than the allowance cannot match.
      if (Math.abs(candidate.length - name.length) > allowance) continue;
      // Nearly every misspelling keeps its first letter, so a word that
      // differs there is another word: hake is a fish, not cake, and
      // toffee is not coffee.
      if (name[0] !== candidate[0]) continue;
      const dist = editDistance(candidate, name);
      if (dist <= allowance && dist < bestDist) {
        bestDist = dist;
        bestKey = NAMES[name];
      }
    }
  }
  return bestKey;
}

/** A phrase's food: the row it names (`head`), the rows added to it, and
 *  the words that are neither. */
interface Dish {
  head: string;
  added: string[];
  unread: string[];
  /** The words name two foods, or no amount of one, so the person is asked. */
  unsure?: boolean;
  /** The misspelt words it was read from. */
  misspelt?: string;
}

/** Two foods by one name. A chicken slice is a pasty from the bakery and a
 *  slice of cooked chicken; more than one ("3 chicken slices") is meat. */
const EITHER_FOOD: Record<string, string> = {
  "chicken slice": "chicken bake",
  "steak slice": "steak bake",
  "steak slices": "steak bake",
};

/** Bases with things put on them. With one of these typed first, what
 *  follows is on it: "jacket potato cheese" is a jacket potato. */
const TOPPED_BASES = new Set([
  "jacket potato",
  "baked potato",
  "jacket spud",
  "toast",
  "bagel",
  "crumpets",
  "porridge",
  "omelette",
  "omelet",
  "salad",
]);

const sameRow = (a: string, b: string) =>
  FOOD_DB[a] === FOOD_DB[b] ||
  canonicalKey(a) === canonicalKey(b) ||
  (FOOD_DB[a].calories === FOOD_DB[b].calories &&
    FOOD_DB[a].serving === FOOD_DB[b].serving);

/**
 * The food a phrase names. An exact row wins, then its singular. Failing
 * that, the dish is the last food named, as English names a dish: the
 * longest name used to win, and the rest vanished ("chicken wrap" logged
 * a chicken breast, "blueberry muffin" 1 kcal of blueberries). A plain
 * base adds the foods named with it (`DISH_BASES`), and a condiment is
 * added to whatever it is on (`CONDIMENTS`). Then typos.
 *
 * What is left over is not dropped quietly: "6 chicken bites" found the
 * chicken and logged six breasts, so a word the row does not account for
 * comes back in `unread`.
 */
function matchDish(typed: string): Dish | null {
  const text = readable(typed.replace(INCHES_RE, " "));
  const either = EITHER_FOOD[text];
  if (either) return { head: either, added: [], unread: [], unsure: true };
  const exact = exactKey(text);
  if (exact) return { head: exact, added: [], unread: [] };
  const measure = takeMeasure(text);
  const inMeasure = measure && exactKey(measure.food);
  if (inMeasure) return { head: inMeasure, added: [], unread: [] };

  const unread: string[] = [];
  const diet = text.match(DIET_RE);
  const uncooked = UNCOOKED_RE.test(text);
  const plain = (measure?.food ?? text)
    .replace(PLAIN_PHRASES_RE, " ")
    .replace(CHANGED_PHRASES_RE, (phrase) => {
      unread.push(phrase);
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();

  // The singular can name more of the phrase ("chicken salads" names a
  // salad), or less ("onion crisps" loses its crisps): the reading that
  // covers more of it stands.
  const singular = plain.split(" ").map(depluralize).join(" ");
  const covered = (foods: NamedFood[]) =>
    foods.reduce((n, food) => n + food.end - food.at, 0);
  let words = plain;
  let named = foodsNamed(plain);
  const namedSingular = singular === plain ? named : foodsNamed(singular);
  if (covered(namedSingular) > covered(named)) {
    words = singular;
    named = namedSingular;
  }

  if (named.length === 0) {
    const typo = closestTypo([plain, singular]);
    return typo ? { head: typo, added: [], unread, misspelt: plain } : null;
  }

  let left = words;
  for (const food of [...named].reverse())
    left = `${left.slice(0, food.at)} ${left.slice(food.end)}`;

  let foods = named.map((food) => food.key);
  // "Naan bread" is the naan, "cod fish" the cod.
  foods = foods.filter((key) => {
    const kinds = KINDS[key]?.split("|");
    return !kinds || !foods.some((other) => kinds.includes(other));
  });
  const dishes = foods.filter((key) => !CONDIMENTS.has(key));
  const topped =
    TOPPED_BASES.has(dishes[0]) &&
    dishes
      .slice(1)
      .every((key) => !DISH_BASES.has(key) && !MADE_DISH_RE.test(key));
  let head = topped ? dishes[0] : (dishes.length > 0 ? dishes : foods).at(-1)!;
  const rest = [...foods];
  rest.splice(rest.lastIndexOf(head), 1);

  if (diet && SOFT_DRINKS.has(head)) {
    head = "diet coke";
    unread.length = 0;
    left = left.replace(DIET_RE, " ");
  }
  if (uncooked) {
    const row =
      DRY_ROWS[head] ??
      (/\b(?:raw|uncooked)\b/.test(text) ? RAW_ROWS[head] : undefined);
    // Raw changes nothing for what is weighed raw: a carrot, an apple.
    if (row || !/cooked/.test(FOOD_DB[head].serving))
      left = left.replace(/\b(?:raw|uncooked)\b/g, " ");
    if (row) {
      head = row;
      left = left.replace(/\b(?:dry|dried)\b/g, " ");
    }
  }

  // What the row's own serving counts is the dish, not added to it:
  // an egg omelette is the omelette ("1 omelette (2 eggs)").
  const others = rest.filter(
    (key) =>
      servingUnits(FOOD_DB[head].serving, key) === null && !sameRow(key, head)
  );
  const added = DISH_BASES.has(head)
    ? others
    : others.filter((key) => CONDIMENTS.has(key));
  if (!DISH_BASES.has(head) && !MADE_DISH_RE.test(head))
    unread.unshift(...others.filter((key) => !CONDIMENTS.has(key)));
  // A whole chicken is not the one portion its row is.
  if (WHOLE_BIRD_RE.test(text) && /^(?:chicken|duck|turkey)$/.test(head))
    unread.push("whole");
  if (NUMBERED_DISH_RE.test(text)) left = left.replace(/^\s*\S+/, " ");
  // An amount nothing was scaled by: the butter's in "toast 10g butter".
  left = left.replace(LOOSE_AMOUNT_RE, (amount) => {
    unread.push(amount.trim());
    return " ";
  });
  for (const word of left.split(/[^a-z'-]+/)) {
    if (word.length < 2 || PLAIN_WORDS.has(word)) continue;
    if (PLAIN_WORDS.has(depluralize(word))) continue;
    if (measure && word === measure.unit) continue;
    if (servingUnits(FOOD_DB[head].serving, word) !== null) continue;
    unread.push(word);
  }
  return { head, added, unread };
}

/** The dish an amount is of. The pizza row is a slice, so "a pizza" and
 *  "large pepperoni pizza" logged 285 kcal. One counted, or named by its size
 *  or its kind, is a whole one unless slices were typed. "Pizza" alone could
 *  be either, so it stays a slice and is asked about. */
function dishOf(amount: ReturnType<typeof extractQty>): Dish | null {
  const dish = matchDish(amount.rest);
  if (dish?.head !== "pizza" && dish?.head !== "margherita") return dish;
  const text = readable(amount.rest);
  if (measureIn(text)) return { ...dish, head: "pizza" };
  if (amount.grams !== undefined || amount.ml !== undefined) return dish;
  if (!amount.counted && text.replace(NO_KIND_RE, "").trim() === "pizza")
    return { ...dish, unsure: true };
  return { ...dish, head: "whole pizza" };
}
const NO_KIND_RE =
  /\b(?:leftover|cold|hot|warm|home-?made|home made|my|the|some)\b/g;

/** The phrase with a misspelt food spelt as its row is, so the diary and the
 *  message after a log say what was counted: "graze" is one slip from grape. */
function spelt(phrase: string): string {
  const { misspelt, head } = matchDish(extractQty(phrase).rest) ?? {};
  if (!misspelt || !head) return phrase;
  const at = phrase.toLowerCase().lastIndexOf(misspelt);
  return at < 0
    ? phrase
    : `${phrase.slice(0, at)}${head}${phrase.slice(at + misspelt.length)}`;
}

/** The row a phrase names, ignoring what is added to it. */
function findBestMatch(text: string): string | null {
  return matchDish(text)?.head ?? null;
}

/** A dish's macros: its row, and one serving of each food added to it,
 *  against the row's serving. */
function dishItem(dish: Dish): Macros {
  const item = { ...FOOD_DB[dish.head] };
  for (const key of dish.added) {
    item.calories += FOOD_DB[key].calories;
    item.protein += FOOD_DB[key].protein;
    item.carbs += FOOD_DB[key].carbs;
    item.fat += FOOD_DB[key].fat;
  }
  return item;
}

/**
 * Merge parsed rows that resolved to the same canonical FOOD_DB key.
 * Sums macros; preserves the first row's display name so the user sees
 * what they actually typed first ("Eggs" wins over "Boiled egg").
 *
 * Rows with no _canonicalKey (unrecognized, or compound `with` rows)
 * never merge.
 *
 * Strips `_canonicalKey` from every output row — the field is internal
 * to the merge step and shouldn't leak into the public ParsedFood
 * payload (where it would break `toEqual` test assertions and
 * potentially leak into Firestore writes if a consumer ever spread
 * the row).
 */
function mergeByCanonicalKey(rows: ParsedFood[]): ParsedFood[] {
  const out: ParsedFood[] = [];
  const idxByKey = new Map<string, number>();
  const metaByIdx = new Map<number, { qty: number; baseName: string }>();

  for (const row of rows) {
    const { _canonicalKey, _qty, _baseName, ...clean } = row;
    if (!_canonicalKey) {
      out.push(clean);
      continue;
    }
    const rowQty = typeof _qty === "number" && Number.isFinite(_qty) ? _qty : 1;
    const rowBase = _baseName ?? clean.name;
    const existing = idxByKey.get(_canonicalKey);
    if (existing === undefined) {
      const idx = out.length;
      idxByKey.set(_canonicalKey, idx);
      metaByIdx.set(idx, { qty: rowQty, baseName: rowBase });
      out.push(clean);
      continue;
    }
    const merged = out[existing];
    const meta = metaByIdx.get(existing)!;
    const nextQty = meta.qty + rowQty;
    meta.qty = nextQty;
    const nextName = countedName(meta.baseName, nextQty);
    out[existing] = {
      ...merged,
      name: nextName.charAt(0).toUpperCase() + nextName.slice(1),
      calories: merged.calories + clean.calories,
      protein: merged.protein + clean.protein,
      carbs: merged.carbs + clean.carbs,
      fat: merged.fat + clean.fat,
    };
  }

  return out;
}

/**
 * Parse a natural-language food description into structured items.
 * Splits on commas and newlines. Handles "with" compounds (e.g. "toast with butter")
 * and multi-word fallback matching (e.g. "ham sandwich").
 */
/**
 * Conjunction splitting — "2 eggs and a slice of toast" is two foods.
 *
 * Before this, only commas and newlines separated foods and only ` with `
 * formed a compound, so an "and"-joined phrase reached `findBestMatch`
 * whole: the LONGEST key found anywhere in it won (toast over eggs) and
 * the rest of the sentence was discarded — "2 eggs and a slice of toast"
 * logged as two slices of toast, "chicken and rice" as chicken alone with
 * 0 g carbs. Reproduced through the composer.
 *
 * Rules, deliberately narrow:
 *   - Whole-phrase keys stay whole ("fish and chips" is one dish).
 *   - A part is a food when it resolves on its own (a single food, a
 *     `with` compound, or a compound-word match).
 *   - "and", "&" and "+" split whenever at least one part is a food. A part
 *     nobody recognises is then its own row, with no macros, which the
 *     composer names in its "Couldn't find macros for" warning. Keeping the
 *     phrase whole instead handed it to the longest key found anywhere in
 *     it, so "2 scrambled eggs on toast and a flat white" logged one row of
 *     that name with the eggs' 182 kcal: the toast and the coffee were in
 *     the name and in nothing else, and nothing said so (Food pass).
 *   - A phrase with no food in it at all stays whole, so the existing path
 *     decides.
 *   - A quantity belongs to the part it was written in: "2 eggs and toast"
 *     is two eggs and one toast.
 *   - "on" joins two foods as "and" does, but only when both sides are
 *     foods: "beans on toast" is beans and toast, where the longest name
 *     alone logged a slice of toast, and "chicken on the bone" is chicken.
 *   - "&" reads as "and", so "fish & chips" and "cheese & onion crisps"
 *     find their rows (see `andForAmpersand`).
 *   - A made dish with two fillings is one dish: "ham and pineapple pizza"
 *     is a pizza, not ham and then a pizza.
 */
const CONJUNCTION_SPLIT_RE = /\s+(?:and|&|\+|on)\s+/i;
const AND_SPLIT_RE = /\s+(?:and|&|\+)\s+/i;
const ON_SPLIT_RE = /\s+on\s+/i;
const CONJUNCTION_KEYS = Object.keys(FOOD_DB).filter((k) =>
  /\s(?:and|&|on)\s/.test(k)
);

function partResolves(part: string): boolean {
  const { rest } = extractQty(part);
  if (!rest) return false;
  return rest.split(/\s+with\s+/i).some((w) => findBestMatch(w) !== null);
}

/** Foods that fill a dish rather than sit beside it. */
const FILLINGS = new Set(
  (
    "ham|cheese|cheddar|mozzarella|brie|bacon|egg|eggs|tuna|chicken|turkey|" +
    "beef|sausage|salmon|prawns|onion|tomato|pineapple|mushroom|mushrooms|" +
    "pepper|spinach|lettuce|cucumber|avocado|mayo|mayonnaise|hummus|jam|" +
    "peanut butter|banana|strawberry|raspberry|apple|blueberry|cherry|" +
    "pepperoni|chorizo|leeks|coleslaw|steak|lamb|pork|stuffing"
  ).split("|")
);

function isTwoFillings(first: string, last: string): boolean {
  if (/^(?:\d|an?\s)/i.test(last)) return false;
  const text = readable(last);
  const dish = matchDish(text);
  if (!dish || !MADE_DISH_RE.test(dish.head)) return false;
  // "Ham and pie" are two foods: the pie names no filling of its own.
  if (!text.includes(" ")) return false;
  const filling = exactKey(readable(extractQty(first).rest));
  return filling !== null && FILLINGS.has(filling);
}

function splitConjunctions(segment: string): string[] {
  if (!CONJUNCTION_SPLIT_RE.test(segment)) return [segment];
  const { qty, counted, rest } = extractQty(segment);
  const lower = readable(rest);
  // "4 sausages and mash" is four sausages and one mash, where "2 fish and
  // chips" is two suppers.
  const countsTheFirst =
    counted && qty > 1 && /^(?:sausages|bangers) and /.test(lower);
  if (!countsTheFirst) {
    if (exactKey(lower)) return [segment];
    for (const key of CONJUNCTION_KEYS)
      if (new RegExp(nameRe(key).source).test(lower)) return [segment];
  }
  const sides = segment.split(AND_SPLIT_RE);
  if (sides.length === 2 && isTwoFillings(sides[0], sides[1])) return [segment];
  const splitOn = (part: string): string[] => {
    const sides = part
      .split(ON_SPLIT_RE)
      .map((s) => s.trim())
      .filter(Boolean);
    return sides.length > 1 && sides.every(partResolves) ? sides : [part];
  };
  const parts = segment
    .split(AND_SPLIT_RE)
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap(splitOn);
  if (parts.length < 2 || !parts.some(partResolves)) return [segment];
  return parts;
}

/** "3 eggs 1 toast", typed without a comma, are two foods: read as one, the
 *  toast was multiplied by the eggs. So are "200g chicken 150g rice" and
 *  "chicken 200g rice 150g". */
function splitAtCounts(segment: string): string[] {
  if (exactKey(readable(extractQty(segment).rest))) return [segment];
  for (const gap of segment.matchAll(NEXT_AMOUNT_RE)) {
    const at = gap.index + 1;
    const first = segment.slice(0, at);
    const last = segment.slice(at + 1);
    if (/(?:\b(?:with|and|on|of|x)|[&+])$/i.test(first)) continue;
    const amount = last.match(LEADING_AMOUNT_RE);
    // Before a second amount, or beside one, the first is of the food before.
    if (amount && (/^\d/.test(amount[3]) || TRAILING_UNIT_RE.test(amount[3]))) {
      const end = at + 1 + last.length - amount[3].length;
      const before = segment.slice(0, end).trim();
      const after = segment.slice(end);
      if (partResolves(before) && partResolves(after))
        return [before, ...splitAtCounts(after)];
      continue;
    }
    if (!partResolves(first) || !partResolves(last)) continue;
    if (amount ? isBeside(first, last) : extractQty(last).counted)
      return [first, ...splitAtCounts(last)];
  }
  return [segment];
}
const NEXT_AMOUNT_RE = new RegExp(
  `[a-z](?= (?:\\d+(?:\\.\\d+)? [a-z\\d]|${AMOUNT}\\s+[a-z\\d]))`,
  "gi"
);

/** Whether a measured food is one more, and not the amount of the food before
 *  it: "2 slices toast 10g butter", where "porridge 40g oats" and "chicken
 *  200g rice" could be either. */
function isBeside(first: string, last: string): boolean {
  const key = findBestMatch(extractQty(last).rest);
  if (key !== null && CONDIMENTS.has(key)) return true;
  const before = extractQty(first);
  return (
    before.counted === true ||
    before.grams !== undefined ||
    before.ml !== undefined
  );
}

/**
 * Milk in a cup of tea or coffee is a splash, not the glass its row
 * describes: "tea with milk" added 240 ml of milk to the cup, 152 kcal
 * for a cup of tea, on a drink logged several times a day. A mug takes
 * about 30 ml.
 */
const SPLASH_ML = 30;
const CUP_DRINKS = ["tea", "coffee", "espresso", "americano"];

/** How much of an added food's serving goes into the food it was added
 *  to ("tea with milk" → a splash of the milk). */
function addedShare(baseKey: string | null, key: string): number {
  // By the row, so that an Earl Grey is a tea.
  if (!CUP_DRINKS.some((cup) => baseKey && FOOD_DB[cup] === FOOD_DB[baseKey]))
    return 1;
  if (key !== "milk" && !key.endsWith(" milk")) return 1;
  const ml = parseServingMl(FOOD_DB[key].serving);
  return ml ? SPLASH_ML / ml : 1;
}

/** How a meal is introduced, which is not part of any food: "I had 2 eggs
 *  for breakfast", "about 200g of rice". */
const OPENING_RE =
  /^(?:(?:i\s+|i[’']ve\s+|we\s+)?(?:just\s+|also\s+)?(?:had|ate|eaten|drank)\s+|(?:for\s+)?(?:breakfast|lunch|dinner|tea|a snack)\s*(?:was|:|-)\s*|for\s+(?:breakfast|lunch|dinner)\s+|about\s+|around\s+|roughly\s+|approx(?:imately|\.)?\s+|some\s+)+/i;
const CLOSING_RE =
  /\s+(?:for\s+(?:my\s+)?(?:breakfast|lunch|dinner|tea|supper|a snack)|with ice|today|this morning|last night|please)[.!]*$/i;

/** What a row was read as, for the person to check: "900g of chicken",
 *  "2 × pizza (1 slice)". */
function readAs(dish: Dish, times: number): string {
  const { serving } = FOOD_DB[dish.head];
  const food = [dish.head, ...dish.added].join(" with ");
  const grams = parseServingGrams(serving);
  const ml = parseServingMl(serving);
  if (dish.added.length === 0 && (grams || ml))
    return `${Math.round(times * (grams ?? ml)!)}${grams ? "g" : "ml"} of ${food}`;
  const count = Math.round(times * 100) / 100;
  return count === 1 ? `${food}, ${serving}` : `${count} × ${food}, ${serving}`;
}

/** The words nothing was made of, with the measure when it was a guess: a
 *  "punnet" of strawberries. */
function unreadWords(
  dish: Dish,
  portion: Portion,
  amount: ReturnType<typeof extractQty>
): string[] {
  const measure = portion.guessed ? measureIn(readable(amount.rest)) : null;
  return measure ? [measure.unit, ...dish.unread] : dish.unread;
}

function unresolvedFood(
  text: string,
  quantityIssue?: ParsedFood["quantityIssue"]
): ParsedFood {
  const { qty, grams, ml, portionLabel, namePrefix, rest } = extractQty(text);
  const displayName =
    grams !== undefined || ml !== undefined
      ? `${namePrefix ?? portionLabel} ${rest}`
      : countedName(rest, qty);
  if (!quantityIssue) logger.warn("[nlFoodParser] Unrecognized food:", rest);
  return {
    name: displayName.charAt(0).toUpperCase() + displayName.slice(1),
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    ...(quantityIssue ? { quantityIssue } : { unrecognized: true }),
    ...(portionLabel ? { portionLabel } : {}),
  };
}

function unresolvedQuantity(text: string, key: string): ParsedFood {
  const referencePortion = FOOD_DB[key].serving;
  return unresolvedFood(text, {
    referencePortion,
    expectedUnit: parseServingGrams(referencePortion)
      ? "g"
      : parseServingMl(referencePortion)
        ? "ml"
        : null,
  });
}

export function parseFoodText(input: string): ParsedFood[] {
  if (!input.trim()) return [];

  // An amount in brackets is one: "chicken (200g)".
  const normalizedInput = withoutNumberCommas(input).replace(
    /\s*\(\s*(\d[^()]*)\)/g,
    " $1"
  );

  // Split on commas, newlines, then on conjunctions (see above).
  const segments = normalizedInput
    .split(/[,\n]+/)
    .map((s) => s.trim().replace(OPENING_RE, "").replace(CLOSING_RE, "").trim())
    .filter(Boolean)
    .flatMap(splitAtCounts)
    .flatMap(splitConjunctions)
    .map((segment) =>
      segment
        .split(/(\s+with\s+)/i)
        .map(spelt)
        .join("")
    );

  const results: ParsedFood[] = [];

  for (const segment of segments) {
    const { qty, grams, ml, portionLabel, namePrefix, counted, rest } =
      extractQty(segment);

    const hasUnitPrefix = grams !== undefined || ml !== undefined;

    // A leading measure belongs to the base; the addition keeps its own
    // portion (or normal serving), just as in "200g chicken, rice".
    // A name with "with" in it is one food: "quarter pounder with cheese".
    const withParts = exactKey(readable(rest))
      ? [rest]
      : rest.split(/\s+with\s+/i);

    if (withParts.length > 1) {
      let totalCal = 0,
        totalP = 0,
        totalC = 0,
        totalF = 0;
      let anyMatch = false;
      let hasExplicitSide = false;
      const baseKey = findBestMatch(withParts[0]);
      const typedParts = segment.split(/\s+with\s+/i);
      const matchedParts: { index: number; text: string }[] = [];
      const unresolved: ParsedFood[] = [];
      // "6 nuggets", "2 weetabix": the count is of pieces of one serving.
      const basePieces =
        baseKey !== null &&
        counted === true &&
        pieceGrams(baseKey, readable(withParts[0])) !== null;
      const readings: string[] = [];
      const unread: string[] = [];
      let guessed = false;

      for (const [i, part] of withParts.entries()) {
        const extracted = extractQty(part);
        // The leading count was removed before splitting "with". Keep
        // that context so a counted base uses its piece weight; the count
        // itself still applies once through `qty` below. Bare foods and
        // containers keep their normal serving because pieceGrams checks
        // that the remaining wording names only the food itself.
        // A measure typed after the base ("chicken 200g with rice") is in
        // the part, not the segment, so the part's own measure stands then.
        const amount =
          i === 0
            ? {
                ...extracted,
                counted,
                grams: grams ?? extracted.grams,
                ml: ml ?? extracted.ml,
              }
            : extracted;
        const dish = dishOf(amount);
        if (dish) {
          const key = dish.head;
          // A measure cannot be shared out between a base and what is on it.
          const measured =
            amount.grams !== undefined || amount.ml !== undefined;
          const portion =
            measured && dish.added.length > 0 ? null : foodPortion(key, amount);
          if (portion === null) {
            unresolved.push(
              unresolvedQuantity(i === 0 ? typedParts[0] : part, key)
            );
            continue;
          }
          matchedParts.push({ index: i, text: part });
          const item = dishItem(dish);
          const assumedShare = i === 0 ? 1 : addedShare(baseKey, key);
          const articlePortion = /^an?\s+/i.test(part);
          const impliedSplash =
            assumedShare !== 1 &&
            amount.grams === undefined &&
            amount.ml === undefined &&
            (!amount.counted ||
              articlePortion ||
              /\bsplash(?:es)?\b/i.test(amount.rest));
          const explicitPortion =
            amount.grams !== undefined ||
            amount.ml !== undefined ||
            (amount.counted && !(impliedSplash && articlePortion));
          // An explicit measure wins over an implied splash. An article
          // ("a splash of milk") retains the existing cup-sized assumption.
          const portionShare = impliedSplash
            ? assumedShare * amount.qty
            : portion.times;
          // The leading quantity repeats the base and what goes on each of
          // it: butter on 2 toast, milk in 2 teas, a filling in 2 bagels.
          // Something beside it is one portion: "6 nuggets with chips"
          // logged six portions of chips. A side's own count, grams or ml
          // is an absolute amount, applied once even when the leading
          // quantity is zero.
          const onEach =
            assumedShare !== 1 ||
            CONDIMENTS.has(key) ||
            (baseKey !== null && DISH_BASES.has(baseKey));
          const once =
            i > 0 && (explicitPortion || (qty > 1 && (basePieces || !onEach)));
          if (once) hasExplicitSide = true;
          const share = portionShare * (once ? 1 : qty);
          // The base was measured without the leading count, which decides
          // whether a count of it is a guess.
          const typed =
            (i === 0 && foodPortion(key, { ...amount, qty })) || portion;
          readings.push(readAs(dish, share));
          unread.push(
            ...unreadWords(dish, typed, amount).filter(
              (word) => !/^splash(?:es)?$/.test(word)
            )
          );
          guessed ||= (typed.guessed && !impliedSplash) || dish.unsure === true;
          totalCal += item.calories * share;
          totalP += item.protein * share;
          totalC += item.carbs * share;
          totalF += item.fat * share;
          anyMatch = true;
        } else {
          // Keep the missing ingredient (including its typed portion).
          // A caller must not mistake a known subtotal for the whole meal.
          unresolved.push(unresolvedFood(i === 0 ? typedParts[0] : part));
        }
      }

      if (anyMatch) {
        const knownRest =
          unresolved.length > 0
            ? matchedParts.map((part) => part.text).join(" with ")
            : rest;
        const hasKnownBase = matchedParts[0].index === 0;
        // A whole-meal xN suffix would imply that explicit sides repeat too.
        let displayName = countedName(knownRest, qty);
        if (hasExplicitSide) {
          displayName =
            unresolved.length > 0
              ? matchedParts
                  .map((part) => (part.index === 0 ? typedParts[0] : part.text))
                  .join(" with ")
              : segment;
        }
        if (hasUnitPrefix && hasKnownBase) {
          displayName = `${namePrefix ?? portionLabel} ${knownRest}`;
        }
        // Compound `with` rows are a separate semantic from single-food rows;
        // intentionally NOT setting _canonicalKey so they never merge with
        // simple foods (the macros are sums, not 1:1 to a single FOOD_DB entry).
        results.push({
          name: displayName.charAt(0).toUpperCase() + displayName.slice(1),
          calories: Math.round(totalCal),
          protein: Math.round(totalP),
          carbs: Math.round(totalC),
          fat: Math.round(totalF),
          ...(guessed || unread.length > 0
            ? { check: { readAs: readings.join(", "), unread } }
            : {}),
        });
        results.push(...unresolved);
        continue;
      }
      if (unresolved.length > 0) {
        results.push(...unresolved);
        continue;
      }
    }

    const dish = dishOf({ qty, counted, rest });
    if (dish) {
      const key = dish.head;
      const item = dishItem(dish);
      const combined = dish.added.length > 0;
      // A measure cannot be shared out between a base and what is on it.
      const portion =
        hasUnitPrefix && combined
          ? null
          : foodPortion(key, { qty, grams, ml, counted, rest });
      if (portion === null) {
        results.push(unresolvedQuantity(segment, key));
        continue;
      }
      const multiplier = portion.times;
      const unread = unreadWords(dish, portion, { qty, counted, rest });
      const check =
        portion.guessed || dish.unsure || unread.length > 0
          ? { readAs: readAs(dish, multiplier), unread }
          : null;
      // Name preserves the user's wording: typed portion ("200g chicken")
      // rounds out the prefix already, so we just title-case the rest
      // and the portionLabel carries the unit.
      const displayName = hasUnitPrefix
        ? `${namePrefix ?? portionLabel} ${rest}`
        : countedName(rest, qty);
      results.push({
        name: displayName.charAt(0).toUpperCase() + displayName.slice(1),
        calories: Math.round(item.calories * multiplier),
        protein: Math.round(item.protein * multiplier),
        carbs: Math.round(item.carbs * multiplier),
        fat: Math.round(item.fat * multiplier),
        // Only compatible quantities reach this point. Persist the typed
        // portion alongside the macros calculated for that same amount.
        ...(portionLabel ? { portionLabel } : {}),
        ...(check ? { check } : {}),
        // Skip canonical-key dedup when an explicit portion was
        // typed — merging "200g chicken" with "100g chicken" loses
        // the per-row portion semantics. Each portioned row stays
        // independent in the diary. A dish with foods added to it is
        // a sum, not its row, so it never merges with that row either,
        // and a guess stays the row the person is asked about.
        ...(hasUnitPrefix || combined || check
          ? {}
          : {
              _canonicalKey: canonicalKey(key),
              _qty: qty,
              _baseName: rest,
            }),
      });
      continue;
    }

    results.push(unresolvedFood(segment));
  }

  return mergeByCanonicalKey(results);
}

export interface FoodSuggestion {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  serving: string;
}

/**
 * Return autocomplete suggestions from the food DB based on partial input.
 * Handles leading numbers (e.g. "2choc" → searches "choc"), fuzzy typos,
 * and ranks results by relevance.
 */
export function getFoodSuggestions(input: string, limit = 8): FoodSuggestion[] {
  const raw = input.trim().toLowerCase();
  if (!raw || raw.length < 2) return [];

  // Strip leading quantity so "2choc" searches for "choc"
  const query = readable(foodSearchWords(raw));
  if (!query || query.length < 2) return [];

  const depluralQuery = query.split(/\s+/).map(depluralize).join(" ");
  const seen = new Set<string>();
  const results: { key: string; score: number }[] = [];

  // De-duplicate keys that map to the same macros (e.g. "egg" and "eggs")
  const uniqueKeys = Object.keys(FOOD_DB);

  for (const key of uniqueKeys) {
    // Exact prefix match (highest priority)
    if (key.startsWith(query) || key.startsWith(depluralQuery)) {
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ key, score: 0 });
      }
      continue;
    }

    // Contains the query as a substring
    if (key.includes(query) || key.includes(depluralQuery)) {
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ key, score: 1 });
      }
      continue;
    }

    // Any word in the key starts with query
    const keyWords = key.split(/\s+/);
    if (
      keyWords.some((w) => w.startsWith(query) || w.startsWith(depluralQuery))
    ) {
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ key, score: 2 });
      }
      continue;
    }

    // Fuzzy match: only for single-word queries against single-word keys
    if (!query.includes(" ") && !key.includes(" ") && query.length >= 3) {
      const dist = editDistance(query, key);
      const maxDist = query.length <= 4 ? 1 : 2;
      if (dist <= maxDist) {
        if (!seen.has(key)) {
          seen.add(key);
          results.push({ key, score: 3 + dist });
        }
      }
    }
  }

  // Sort by score (lower is better), then alphabetically, then deduplicate
  // spelling/plural aliases (e.g. "egg"/"eggs", "yogurt"/"yoghurt") so the
  // top-ranked entry wins one slot. A plain food comes before a dish or a
  // pack of the same word, or "milk" offers a Milky Way before almond milk;
  // a guess at a misspelling still comes last.
  const isDish = (key: string) =>
    key !== query &&
    (key in EVERYDAY_OTHER_NAMES ||
      FOOD_DB[key] === EVERYDAY_FOODS.rows[key]) &&
    (query in FOOD_DB || key.includes(" "));
  const rank = ({ key, score }: { key: string; score: number }) =>
    score >= 3 || isDish(key) ? score + 3 : score;
  results.sort((a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key));
  const seenCanonical = new Set<string>();
  // Names of one everyday food share its row ("nuggets", "chicken nuggets").
  const seenRows = new Set<Macros>();
  const deduped: { key: string; score: number }[] = [];
  for (const item of results) {
    const canon = canonicalKey(item.key);
    if (seenCanonical.has(canon) || seenRows.has(FOOD_DB[item.key])) continue;
    seenCanonical.add(canon);
    seenRows.add(FOOD_DB[item.key]);
    deduped.push(item);
    if (deduped.length >= limit) break;
  }

  return deduped.map(({ key }) => {
    const m = FOOD_DB[key];
    return {
      name: key.charAt(0).toUpperCase() + key.slice(1),
      calories: m.calories,
      protein: m.protein,
      carbs: m.carbs,
      fat: m.fat,
      serving: m.serving,
    };
  });
}
