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
  /** Word-boundary patterns matched case-insensitively against the item/meal name. */
  match: readonly RegExp[];
  /** Optional exclusion pattern (avoids regex lookbehind for iOS <16.4 WKWebView). */
  exclude?: RegExp;
  /** Reference calories for the figures below (used to scale by logged kcal). */
  refKcal: number;
  /** True for caffeinated drinks whose caffeine comes from count, not syrup/milk calories. */
  countScaledCaffeine?: boolean;
  micros: AthleteMicroValues;
}

const DECAF_OR_HERBAL_RE =
  /\b(decaf|decaffeinated|caffeine[- ]?free|herbal|chamomile|peppermint|rooibos|mint\s+tea|ginger\s+tea|fruit\s+tea|hibiscus)\b/i;

type MicroRow = readonly [
  match: RegExp | readonly RegExp[],
  refKcal: number,
  // [potassium, calcium, iron, magnesium, vitaminC, vitaminD, saturatedFat, caffeine]
  vals: readonly [
    number?,
    number?,
    number?,
    number?,
    number?,
    number?,
    number?,
    number?,
  ],
  countScaledCaffeine?: boolean,
  exclude?: RegExp,
];

const MICRO_ROWS: readonly MicroRow[] = [
  [
    /\b(salmon|trout|mackerel|sardines?)\b/i,
    280,
    [560, 20, 1.1, 45, 0, 12, 3.1],
  ],
  [
    /\b(tuna|cod|haddock|sea\s+bass|white\s+fish|prawns?|shrimp)\b/i,
    160,
    [390, 25, 1.4, 42, 0, 3, 0.4],
  ],
  [/\b(chicken|turkey)\b/i, 240, [380, 18, 1.5, 40, 0, 0, 1.6]],
  [
    /\b(beef|steak|mince|burgers?|lamb|pork)\b/i,
    300,
    [420, 22, 3.4, 30, 0, 0, 6.2],
  ],
  [
    /\b(eggs?|omelettes?|omelets?|frittatas?)\b/i,
    155,
    [138, 56, 1.8, 12, 0, 2.2, 3.2],
  ],
  [
    /\b(greek\s+yogh?urt|skyr|yogh?urt|kefir)\b/i,
    130,
    [240, 210, 0, 20, 0, 0.5, 2.2],
  ],
  [
    /\b(cottage\s+cheese|cheddar|mozzarella|feta|parmesan|cheese)\b/i,
    150,
    [110, 230, 0.3, 14, 0, 0.3, 5.5],
  ],
  // Espresso milk drinks carry caffeine; plain/plant milks sit below with 0 caffeine.
  [
    /\b(lattes?|flat\s+whites?|cappuccinos?|cortados?|mochas?|macchiatos?)\b/i,
    120,
    [320, 280, 0, 26, 0, 2.5, 2.4, 75],
    true,
  ],
  // Plant milks have much lower saturated fat than dairy milk (except coconut milk).
  [/\bcoconut\s+milk\b/i, 150, [200, 25, 1.2, 30, 0, 0, 12]],
  [
    /\b(oat\s+milk|almond\s+milk|soya?\s+milk)\b/i,
    100,
    [160, 240, 0.4, 18, 0, 1.5, 0.3],
  ],
  [
    /\b(whole\s+milk|semi[- ]skimmed\s+milk|skimmed?\s+milk|milk)\b/i,
    120,
    [320, 280, 0, 26, 0, 2.5, 2.4],
    false,
    // Bars, not glasses.
    /\b(dairy\s+milk|milk\s+chocolate)\b/i,
  ],
  [
    /\b(whey|protein\s+shakes?|protein\s+powder|casein)\b/i,
    120,
    [160, 140, 0.6, 22, 0, 0, 0.8],
  ],
  [
    /\b(oats?|oatmeal|porridge|granola|muesli)\b/i,
    230,
    [220, 42, 2.6, 85, 0, 0, 0.8],
  ],
  [/\b(rice|risotto|sushi)\b/i, 240, [95, 18, 1.2, 36, 0, 0, 0.2]],
  [/\bsweet\s+potato(?:es)?\b/i, 180, [670, 60, 1.3, 50, 28, 0, 0.1]],
  // Avoid regex lookbehind (unsupported in iOS <16.4 WKWebView): exclude non-potato
  // "chips" explicitly while keeping potato chips / fries / mash matched.
  [
    [/\b(potatoes?|potato|fries|mash)\b/i, /\bchips\b/i],
    200,
    [760, 26, 1.5, 48, 22, 0, 0.4],
    false,
    /\b(?:chocolate|choc|tortilla|corn|pita|banana|apple|kale)\s+chips\b/i,
  ],
  [/\bbananas?\b/i, 105, [422, 6, 0.3, 32, 10, 0, 0.1]],
  [
    /\b(oranges?|clementines?|tangerines?|grapefruits?|kiwis?)\b/i,
    65,
    [240, 52, 0.2, 14, 70],
  ],
  [
    /\b(strawberr(?:y|ies)|blueberr(?:y|ies)|raspberr(?:y|ies)|blackberr(?:y|ies)|berr(?:y|ies)|mangoe?s?|pineapples?)\b/i,
    60,
    [170, 18, 0.5, 14, 48],
  ],
  [/\b(apples?|pears?|grapes?|peach(?:es)?)\b/i, 95, [195, 11, 0.2, 9, 8]],
  [/\b(spinach|kale|chard|rocket|greens)\b/i, 30, [460, 115, 2.7, 75, 34]],
  [
    /\b(broccoli|(?:bell|red|yellow|green|sweet)\s+peppers?|brussels|cauliflower)\b/i,
    45,
    [340, 48, 0.9, 24, 82],
  ],
  [/\b(avocados?|guacamole)\b/i, 240, [725, 18, 0.8, 44, 15, 0, 3.2]],
  [
    /\b(almonds?|peanuts?|walnuts?|cashews?|pecans?|pistachios?|nuts|chia|flax|pumpkin\s+seeds?)\b/i,
    180,
    [215, 65, 1.4, 78, 0, 0, 2.1],
  ],
  [
    /\b(lentils?|chickpeas?|hummus|houmous|black\s+beans?|kidney\s+beans?|beans|edamame|tofu|tempeh)\b/i,
    220,
    [540, 130, 4.1, 72, 4, 0, 0.7],
  ],
  [
    /\b(bread|toast|bagels?|sourdough|wraps?|tortillas?|pasta|noodles?)\b/i,
    220,
    [115, 60, 2.1, 28, 0, 0, 0.5],
  ],
  [
    /\b(espressos?|americanos?|black\s+coffee|cold\s+brew|coffees?)\b/i,
    10,
    [115, 0, 0, 7, 0, 0, 0, 95],
    true,
  ],
  [
    /\b(matcha|green\s+tea|black\s+tea|chai|teas?)\b/i,
    5,
    [60, 0, 0, 0, 0, 0, 0, 45],
    true,
    /\b(rich\s+tea|tea\s+cakes?)\b/i,
  ],
  [
    /\b(energy\s+drinks?|pre[- ]?workout|red\s+bull|monster)\b/i,
    20,
    [0, 0, 0, 0, 0, 0, 0, 160],
    true,
    /\bmonster\s+munch\b/i,
  ],
  [/\b(dark\s+chocolate|cocoa|cacao)\b/i, 170, [200, 22, 3.3, 64, 0, 0, 7, 24]],
];

const MICRO_TUPLE_KEYS: readonly AthleteMicroKey[] = [
  "potassium",
  "calcium",
  "iron",
  "magnesium",
  "vitaminC",
  "vitaminD",
  "saturatedFat",
  "caffeine",
];

const COMMON_FOOD_MICROS: readonly FoodMicroProfile[] = MICRO_ROWS.map(
  ([match, refKcal, vals, countScaledCaffeine, exclude]) => {
    const micros: AthleteMicroValues = {};
    vals.forEach((v, i) => {
      if (v && v > 0) micros[MICRO_TUPLE_KEYS[i]] = v;
    });
    return {
      match: Array.isArray(match) ? match : [match],
      ...(exclude ? { exclude } : {}),
      refKcal,
      ...(countScaledCaffeine ? { countScaledCaffeine } : {}),
      micros,
    };
  }
);

function positiveNum(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Normalise a raw Firestore/JSON micros bag to only valid positive athlete micro values.
 * Returns undefined when empty so sparse docs stay clean.
 */
export function parseAthleteMicros(
  raw: unknown
): AthleteMicroValues | undefined {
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

/** Alias kept for ergonomic imports alongside `scaleAthleteMicros`. */
export const scaleMicros = scaleAthleteMicros;

/** Extract explicit numeric drink count ("2 coffees", "Coffee (x2)") for
 *  caffeine scaling without letting milk/syrup calories inflate caffeine. */
function drinkCountMultiplier(text: string): number {
  const suffix = text.match(/\(x(\d+(?:\.\d+)?)\)\s*$/i);
  if (suffix) {
    const n = Number(suffix[1]);
    if (Number.isFinite(n) && n > 0) return Math.min(6, n);
  }
  const leading = text.match(
    /^(\d+(?:\.\d+)?)\s*(?:[x×]\s*)?(?:cups?\s+(?:of\s+)?|mugs?\s+(?:of\s+)?|cans?\s+(?:of\s+)?|glasses?\s+(?:of\s+)?|bottles?\s+(?:of\s+)?)?(?=[a-z])/i
  );
  if (leading) {
    const n = Number(leading[1]);
    // Ignore gram/ml weights like "250ml coffee" (handled separately)
    const after = text.slice(leading[0].length);
    if (Number.isFinite(n) && n > 0 && !/^(?:g|kg|ml|l|oz|lb)\b/i.test(after)) {
      return Math.min(6, n);
    }
  }
  return 1;
}

function estimateSingleSegmentMicros(
  segment: string,
  calories: number | undefined
): AthleteMicroValues | undefined {
  const lowered = segment.trim().toLowerCase();
  if (!lowered) return undefined;
  const isDecaf = DECAF_OR_HERBAL_RE.test(lowered);

  for (const profile of COMMON_FOOD_MICROS) {
    if (profile.exclude?.test(lowered)) continue;
    if (profile.match.some((re) => re.test(lowered))) {
      const kcal =
        typeof calories === "number" && Number.isFinite(calories)
          ? calories
          : 0;
      const drinkCount = profile.countScaledCaffeine
        ? drinkCountMultiplier(lowered)
        : 1;
      const kcalFactor =
        profile.refKcal <= 25 || kcal <= 0
          ? drinkCount
          : Math.min(4, Math.max(0.25, kcal / profile.refKcal));
      const base = scaleAthleteMicros(profile.micros, kcalFactor);
      if (!base) return undefined;
      if (profile.micros.caffeine !== undefined) {
        if (isDecaf) {
          delete base.caffeine;
        } else if (profile.countScaledCaffeine) {
          base.caffeine =
            Math.round(profile.micros.caffeine * drinkCount * 10) / 10;
        }
      }
      return ATHLETE_MICRO_KEYS.some((k) => (base[k] ?? 0) > 0)
        ? base
        : undefined;
    }
  }
  return undefined;
}

/**
 * Estimate athlete micronutrients for a single food name (or compound meal
 * name like "Salmon, rice and broccoli") + logged calories using the USDA
 * common-food table. Returns undefined when no staple matches.
 */
export function estimateFoodMicros(
  name: string | undefined,
  calories: number | undefined
): AthleteMicroValues | undefined {
  const raw = (name ?? "").trim();
  if (!raw) return undefined;

  const segments = raw
    .split(/\s*(?:,|\+|\band\b|\bwith\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length <= 1) {
    return estimateSingleSegmentMicros(raw, calories);
  }

  // First see if the whole phrase matches one multi-word profile (e.g. "greek yogurt").
  const matchedSegments = segments.filter((seg) =>
    COMMON_FOOD_MICROS.some(
      (p) => !p.exclude?.test(seg) && p.match.some((re) => re.test(seg))
    )
  );
  if (matchedSegments.length <= 1) {
    return estimateSingleSegmentMicros(raw, calories);
  }

  const perSegKcal =
    typeof calories === "number" && Number.isFinite(calories) && calories > 0
      ? calories / matchedSegments.length
      : undefined;
  const combined: AthleteMicroValues = {};
  let any = false;
  for (const seg of matchedSegments) {
    const est = estimateSingleSegmentMicros(seg, perSegKcal);
    if (!est) continue;
    for (const key of ATHLETE_MICRO_KEYS) {
      const val = positiveNum(est[key]);
      if (val !== undefined) {
        combined[key] = Math.round(((combined[key] ?? 0) + val) * 10) / 10;
        any = true;
      }
    }
  }
  return any ? combined : undefined;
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

function addMicros(
  target: AthleteMicroTotals,
  source: AthleteMicroValues
): void {
  for (const key of ATHLETE_MICRO_KEYS) {
    const val = positiveNum(source[key]);
    if (val !== undefined) {
      target[key] += val;
    }
  }
}

function isSaturatedFatOnly(micros: AthleteMicroValues): boolean {
  const keys = Object.keys(micros);
  return keys.length === 1 && keys[0] === "saturatedFat";
}

function addMissingMicros(
  target: AthleteMicroTotals,
  estimated: AthleteMicroValues,
  explicit: AthleteMicroValues
): boolean {
  let added = false;
  for (const key of ATHLETE_MICRO_KEYS) {
    if (explicit[key] !== undefined) continue;
    const val = positiveNum(estimated[key]);
    if (val !== undefined) {
      target[key] += val;
      added = true;
    }
  }
  return added;
}

/**
 * Aggregate a day's athlete micronutrients from logged meals.
 *
 * Precedence per meal:
 *   1. Explicit `meal.totalMicros` (from barcode/search/custom labels).
 *      When a UK/EU label carries ONLY `saturatedFat` (no minerals/vitamins),
 *      missing keys are supplemented from whole-food estimates while keeping
 *      the labelled saturated fat value intact.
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
      if (isSaturatedFatOnly(explicitTotal)) {
        const items = meal.items ?? [];
        let supplemented = false;
        if (items.length > 0) {
          for (const item of items) {
            const est = estimateFoodMicros(item.name, item.calories);
            if (est && addMissingMicros(totals, est, explicitTotal)) {
              supplemented = true;
            }
          }
        }
        if (!supplemented) {
          const est = estimateFoodMicros(meal.foodName, meal.totalCalories);
          if (est && addMissingMicros(totals, est, explicitTotal)) {
            supplemented = true;
          }
        }
        if (supplemented) estimatedCount += 1;
      }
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
          if (isSaturatedFatOnly(explicitItem)) {
            const est = estimateFoodMicros(item.name, item.calories);
            if (est && addMissingMicros(totals, est, explicitItem)) {
              estimatedCount += 1;
            }
          }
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
