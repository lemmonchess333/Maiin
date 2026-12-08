/**
 * Athlete micronutrient & electrolyte helpers.
 *
 * Combines explicit label values (from Open Food Facts barcodes/search,
 * custom foods, or stored meal items) with conservative USDA reference
 * estimates for common whole foods when label values were not stored.
 *
 * Kept in its own leaf module so it stays inside the lazy-loaded
 * HeroDrillDownSheet chunk rather than bloating Food's initial load.
 */
import { ATHLETE_MICRO_KEYS, type AthleteMicroKey } from "./microTargets";
import { isActiveMealDoc } from "./mealTotals";

export type AthleteMicroValues = Partial<Record<AthleteMicroKey, number>>;

export type AthleteMicroTotals = Record<AthleteMicroKey, number>;

export interface AthleteMicroSummary {
  totals: AthleteMicroTotals;
  /** Number of logged items/meals with explicit label-grade micronutrient data. */
  labelledCount: number;
  /** Number of logged items/meals supplemented from USDA common-food profiles. */
  estimatedCount: number;
  /** True when at least one micronutrient has a positive value for the day. */
  hasAnyData: boolean;
}

export interface MicroMealLike {
  foodName?: string;
  totalCalories?: number;
  totalMicros?: AthleteMicroValues;
  deletedAt?: unknown;
  items?: ReadonlyArray<{
    name?: string;
    calories?: number;
    micros?: AthleteMicroValues;
  }>;
}

/**
 * USDA-grounded micronutrient density per reference kcal for common athlete
 * staples. Scaled smoothly by the logged item's calories (clamped to 0.25×–4×
 * of the reference serving so tiny snacks or huge plates stay realistic).
 */
interface FoodMicroProfile {
  /** Substrings matched case-insensitively against the item/meal name. */
  match: readonly string[];
  /** Reference calories for the figures below (used to scale by logged kcal). */
  refKcal: number;
  micros: AthleteMicroValues;
}

const COMMON_FOOD_MICROS: readonly FoodMicroProfile[] = [
  {
    match: ["salmon", "trout", "mackerel", "sardine"],
    refKcal: 280,
    micros: {
      potassium: 560,
      calcium: 20,
      iron: 1.1,
      magnesium: 45,
      vitaminD: 12,
      saturatedFat: 3.1,
    },
  },
  {
    match: ["tuna", "cod", "haddock", "sea bass", "white fish", "prawns", "shrimp"],
    refKcal: 160,
    micros: {
      potassium: 390,
      calcium: 25,
      iron: 1.4,
      magnesium: 42,
      vitaminD: 3,
      saturatedFat: 0.4,
    },
  },
  {
    match: ["chicken", "turkey"],
    refKcal: 240,
    micros: {
      potassium: 380,
      calcium: 18,
      iron: 1.5,
      magnesium: 40,
      saturatedFat: 1.6,
    },
  },
  {
    match: ["beef", "steak", "mince", "burger", "lamb", "pork"],
    refKcal: 300,
    micros: {
      potassium: 420,
      calcium: 22,
      iron: 3.4,
      magnesium: 30,
      saturatedFat: 6.2,
    },
  },
  {
    match: ["egg", "omelette", "omelet", "frittata"],
    refKcal: 155,
    micros: {
      potassium: 138,
      calcium: 56,
      iron: 1.8,
      magnesium: 12,
      vitaminD: 2.2,
      saturatedFat: 3.2,
    },
  },
  {
    match: ["greek yogurt", "greek yoghurt", "skyr", "yogurt", "yoghurt", "kefir"],
    refKcal: 130,
    micros: {
      potassium: 240,
      calcium: 210,
      magnesium: 20,
      vitaminD: 0.5,
      saturatedFat: 2.2,
    },
  },
  {
    match: ["cottage cheese", "cheddar", "mozzarella", "feta", "parmesan", "cheese"],
    refKcal: 150,
    micros: {
      potassium: 110,
      calcium: 230,
      iron: 0.3,
      magnesium: 14,
      vitaminD: 0.3,
      saturatedFat: 5.5,
    },
  },
  {
    match: ["milk", "latte", "flat white", "cappuccino"],
    refKcal: 120,
    micros: {
      potassium: 320,
      calcium: 280,
      magnesium: 26,
      vitaminD: 2.5,
      saturatedFat: 2.4,
      caffeine: 75,
    },
  },
  {
    match: ["whey", "protein shake", "protein powder", "casein"],
    refKcal: 120,
    micros: {
      potassium: 160,
      calcium: 140,
      iron: 0.6,
      magnesium: 22,
      saturatedFat: 0.8,
    },
  },
  {
    match: ["oat", "porridge", "granola", "muesli"],
    refKcal: 230,
    micros: {
      potassium: 220,
      calcium: 42,
      iron: 2.6,
      magnesium: 85,
      saturatedFat: 0.8,
    },
  },
  {
    match: ["rice", "risotto", "sushi"],
    refKcal: 240,
    micros: {
      potassium: 95,
      calcium: 18,
      iron: 1.2,
      magnesium: 36,
      saturatedFat: 0.2,
    },
  },
  {
    match: ["sweet potato"],
    refKcal: 180,
    micros: {
      potassium: 670,
      calcium: 60,
      iron: 1.3,
      magnesium: 50,
      vitaminC: 28,
      saturatedFat: 0.1,
    },
  },
  {
    match: ["potato", "chips", "fries", "mash"],
    refKcal: 200,
    micros: {
      potassium: 760,
      calcium: 26,
      iron: 1.5,
      magnesium: 48,
      vitaminC: 22,
      saturatedFat: 0.4,
    },
  },
  {
    match: ["banana"],
    refKcal: 105,
    micros: {
      potassium: 422,
      calcium: 6,
      iron: 0.3,
      magnesium: 32,
      vitaminC: 10,
      saturatedFat: 0.1,
    },
  },
  {
    match: ["orange", "clementine", "tangerine", "grapefruit", "kiwi"],
    refKcal: 65,
    micros: {
      potassium: 240,
      calcium: 52,
      iron: 0.2,
      magnesium: 14,
      vitaminC: 70,
    },
  },
  {
    match: ["strawberr", "blueberr", "raspberr", "berr", "mango", "pineapple"],
    refKcal: 60,
    micros: {
      potassium: 170,
      calcium: 18,
      iron: 0.5,
      magnesium: 14,
      vitaminC: 48,
    },
  },
  {
    match: ["apple", "pear", "grapes", "peach"],
    refKcal: 95,
    micros: {
      potassium: 195,
      calcium: 11,
      iron: 0.2,
      magnesium: 9,
      vitaminC: 8,
    },
  },
  {
    match: ["spinach", "kale", "chard", "rocket", "greens"],
    refKcal: 30,
    micros: {
      potassium: 460,
      calcium: 115,
      iron: 2.7,
      magnesium: 75,
      vitaminC: 34,
    },
  },
  {
    match: ["broccoli", "bell pepper", "pepper", "brussels", "cauliflower"],
    refKcal: 45,
    micros: {
      potassium: 340,
      calcium: 48,
      iron: 0.9,
      magnesium: 24,
      vitaminC: 82,
    },
  },
  {
    match: ["avocado", "guacamole"],
    refKcal: 240,
    micros: {
      potassium: 725,
      calcium: 18,
      iron: 0.8,
      magnesium: 44,
      vitaminC: 15,
      saturatedFat: 3.2,
    },
  },
  {
    match: ["almond", "peanut", "walnut", "cashew", "pecan", "pistachio", "nuts", "chia", "flax", "pumpkin seed"],
    refKcal: 180,
    micros: {
      potassium: 215,
      calcium: 65,
      iron: 1.4,
      magnesium: 78,
      saturatedFat: 2.1,
    },
  },
  {
    match: ["lentil", "chickpea", "hummus", "black bean", "kidney bean", "beans", "edamame", "tofu", "tempeh"],
    refKcal: 220,
    micros: {
      potassium: 540,
      calcium: 130,
      iron: 4.1,
      magnesium: 72,
      vitaminC: 4,
      saturatedFat: 0.7,
    },
  },
  {
    match: ["bread", "toast", "bagel", "sourdough", "wrap", "tortilla", "pasta", "noodle"],
    refKcal: 220,
    micros: {
      potassium: 115,
      calcium: 60,
      iron: 2.1,
      magnesium: 28,
      saturatedFat: 0.5,
    },
  },
  {
    match: ["espresso", "americano", "black coffee", "cold brew", "coffee"],
    refKcal: 10,
    micros: {
      potassium: 115,
      magnesium: 7,
      caffeine: 95,
    },
  },
  {
    match: ["matcha", "green tea", "black tea", "chai", "tea"],
    refKcal: 5,
    micros: {
      potassium: 60,
      caffeine: 45,
    },
  },
  {
    match: ["energy drink", "pre-workout", "preworkout", "pre workout", "red bull", "monster"],
    refKcal: 20,
    micros: {
      caffeine: 160,
    },
  },
  {
    match: ["dark chocolate", "cocoa", "cacao"],
    refKcal: 170,
    micros: {
      potassium: 200,
      calcium: 22,
      iron: 3.3,
      magnesium: 64,
      saturatedFat: 7,
      caffeine: 24,
    },
  },
];

function positiveNum(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Normalise a raw Firestore/JSON micros bag to only valid positive athlete micro values.
 * Returns undefined when empty so sparse docs stay clean.
 */
export function parseAthleteMicros(raw: unknown): AthleteMicroValues | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const out: AthleteMicroValues = {};
  let any = false;
  for (const key of ATHLETE_MICRO_KEYS) {
    const val = positiveNum(record[key]);
    if (val !== undefined) {
      out[key] = val;
      any = true;
    }
  }
  return any ? out : undefined;
}

/**
 * Scale an AthleteMicroValues bag by a portion multiplier (e.g., 1.5 servings).
 */
export function scaleAthleteMicros(
  micros: AthleteMicroValues | undefined,
  multiplier: number
): AthleteMicroValues | undefined {
  if (!micros || !Number.isFinite(multiplier) || multiplier <= 0) {
    return undefined;
  }
  const out: AthleteMicroValues = {};
  let any = false;
  for (const key of ATHLETE_MICRO_KEYS) {
    const val = positiveNum(micros[key]);
    if (val !== undefined) {
      out[key] = Math.round(val * multiplier * 10) / 10;
      any = true;
    }
  }
  return any ? out : undefined;
}

/**
 * Estimate athlete micronutrients for a single food name + logged calories
 * using the USDA common-food table. Returns undefined when no staple matches.
 */
export function estimateFoodMicros(
  name: string | undefined,
  calories: number | undefined
): AthleteMicroValues | undefined {
  const lowered = (name ?? "").trim().toLowerCase();
  if (!lowered) return undefined;

  for (const profile of COMMON_FOOD_MICROS) {
    if (profile.match.some((needle) => lowered.includes(needle))) {
      // Zero-cal drinks (coffee, tea, sugar-free energy drinks) use 1× serving
      // rather than scaling to zero.
      const kcal = typeof calories === "number" && Number.isFinite(calories) ? calories : 0;
      const factor =
        profile.refKcal <= 25 || kcal <= 0
          ? 1
          : Math.min(4, Math.max(0.25, kcal / profile.refKcal));
      return scaleAthleteMicros(profile.micros, factor);
    }
  }
  return undefined;
}

export function emptyAthleteMicroTotals(): AthleteMicroTotals {
  return {
    potassium: 0,
    calcium: 0,
    iron: 0,
    magnesium: 0,
    vitaminC: 0,
    vitaminD: 0,
    saturatedFat: 0,
    caffeine: 0,
  };
}

function addMicros(target: AthleteMicroTotals, source: AthleteMicroValues): void {
  for (const key of ATHLETE_MICRO_KEYS) {
    const val = positiveNum(source[key]);
    if (val !== undefined) {
      target[key] += val;
    }
  }
}

/**
 * Aggregate a day's athlete micronutrients from logged meals.
 *
 * Precedence per meal:
 *   1. Explicit `meal.totalMicros` (from barcode/search/custom labels).
 *   2. Explicit per-item `item.micros` (summing items; items without explicit
 *      micros fall back individually to `estimateFoodMicros`).
 *   3. Meal-level fallback via `estimateFoodMicros(meal.foodName, meal.totalCalories)`.
 */
export function summarizeDayAthleteMicros(
  meals: ReadonlyArray<MicroMealLike>
): AthleteMicroSummary {
  const totals = emptyAthleteMicroTotals();
  let labelledCount = 0;
  let estimatedCount = 0;

  for (const meal of meals) {
    if (!isActiveMealDoc(meal)) continue;

    const explicitTotal = parseAthleteMicros(meal.totalMicros);
    if (explicitTotal) {
      addMicros(totals, explicitTotal);
      labelledCount += 1;
      continue;
    }

    const items = meal.items ?? [];
    if (items.length > 0) {
      let itemHit = false;
      for (const item of items) {
        const explicitItem = parseAthleteMicros(item.micros);
        if (explicitItem) {
          addMicros(totals, explicitItem);
          labelledCount += 1;
          itemHit = true;
        } else {
          const est = estimateFoodMicros(item.name, item.calories);
          if (est) {
            addMicros(totals, est);
            estimatedCount += 1;
            itemHit = true;
          }
        }
      }
      if (itemHit) continue;
    }

    const mealEstimate = estimateFoodMicros(meal.foodName, meal.totalCalories);
    if (mealEstimate) {
      addMicros(totals, mealEstimate);
      estimatedCount += 1;
    }
  }

  const hasAnyData = ATHLETE_MICRO_KEYS.some((key) => totals[key] > 0);
  return { totals, labelledCount, estimatedCount, hasAnyData };
}
