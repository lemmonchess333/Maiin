/**
 * Recipe maths for My foods: a recipe is a list of ingredients cooked into
 * a pot, then eaten a portion at a time. A portion is either a share of
 * the servings the pot makes, or a weight off the cooked pot when its
 * cooked weight was recorded (the honest measure for a stew or a chilli,
 * where "a serving" is whatever went in the bowl).
 */

export interface RecipeIngredient {
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  servingSize?: string;
}

export interface RecipeData {
  /** How many servings the whole pot makes. Always at least 1. */
  servings: number;
  /** The whole cooked pot's weight in grams, when it was weighed. */
  cookedWeightGrams?: number;
  ingredients: RecipeIngredient[];
}

export interface RecipeMacros {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber: number;
}

export type RecipePortion =
  | { kind: "servings"; count: number }
  | { kind: "grams"; grams: number };

export interface ScaledPortion extends RecipeMacros {
  servingSize: string;
}

export const MAX_RECIPE_INGREDIENTS = 40;
export const MAX_RECIPE_SERVINGS = 100;

function safeNum(v: unknown): number {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Whole kcal; macros to one decimal place. */
function tidy(m: RecipeMacros): RecipeMacros {
  const oneDp = (n: number) => Math.round(n * 10) / 10;
  return {
    calories: Math.round(m.calories),
    protein: oneDp(m.protein),
    carbs: oneDp(m.carbs),
    fat: oneDp(m.fat),
    fiber: oneDp(m.fiber),
  };
}

/** The whole pot's figures: every ingredient added up. */
export function sumRecipeMacros(
  ingredients: readonly RecipeIngredient[]
): RecipeMacros {
  const total: RecipeMacros = {
    calories: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    fiber: 0,
  };
  for (const ing of ingredients) {
    total.calories += safeNum(ing.calories);
    total.protein += safeNum(ing.protein);
    total.carbs += safeNum(ing.carbs);
    total.fat += safeNum(ing.fat);
    total.fiber += safeNum(ing.fiber);
  }
  return tidy(total);
}

function formatCount(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/**
 * One portion's figures. Grams are used only when the pot's cooked weight
 * is known; otherwise a gram portion falls back to one serving, since a
 * weight off an unweighed pot cannot be turned into figures honestly.
 */
export function scaleRecipePortion(
  recipe: RecipeData,
  portion: RecipePortion
): ScaledPortion {
  const total = sumRecipeMacros(recipe.ingredients);
  const servings = Math.max(1, safeNum(recipe.servings) || 1);
  const cooked = safeNum(recipe.cookedWeightGrams);

  let factor: number;
  let servingSize: string;
  if (portion.kind === "grams" && cooked > 0) {
    const grams = safeNum(portion.grams);
    factor = grams / cooked;
    servingSize = `${formatCount(grams)} g`;
  } else {
    const count =
      portion.kind === "servings" ? safeNum(portion.count) : 1;
    factor = count / servings;
    servingSize = `${formatCount(count)} ${count === 1 ? "serving" : "servings"}`;
  }

  const scaled = tidy({
    calories: total.calories * factor,
    protein: total.protein * factor,
    carbs: total.carbs * factor,
    fat: total.fat * factor,
    fiber: total.fiber * factor,
  });
  return { ...scaled, servingSize };
}

function parseIngredient(raw: unknown): RecipeIngredient | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === "string" ? r.name.trim() : "";
  if (!name) return null;
  return {
    name,
    calories: safeNum(r.calories),
    protein: safeNum(r.protein),
    carbs: safeNum(r.carbs),
    fat: safeNum(r.fat),
    ...(r.fiber != null ? { fiber: safeNum(r.fiber) } : {}),
    ...(typeof r.servingSize === "string" && r.servingSize.trim()
      ? { servingSize: r.servingSize.trim() }
      : {}),
  };
}

/** Defensive read of a stored recipe. Anything unusable reads as absent. */
export function parseRecipeData(raw: unknown): RecipeData | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (!Array.isArray(r.ingredients)) return undefined;
  const ingredients = r.ingredients
    .slice(0, MAX_RECIPE_INGREDIENTS)
    .map(parseIngredient)
    .filter((i): i is RecipeIngredient => i !== null);
  if (ingredients.length === 0) return undefined;
  const servings = Math.min(
    MAX_RECIPE_SERVINGS,
    Math.max(1, Math.round(safeNum(r.servings) * 100) / 100 || 1)
  );
  const cooked = safeNum(r.cookedWeightGrams);
  return {
    servings,
    ...(cooked > 0 ? { cookedWeightGrams: Math.round(cooked) } : {}),
    ingredients,
  };
}

/** How a food entered the pantry: learned automatically ("pantry"),
 *  typed in on purpose ("custom"), or built from ingredients ("recipe"). */
export type FoodKind = "pantry" | "custom" | "recipe";

/** Saved by hand, so pantry housekeeping never evicts it and later logs
 *  never overwrite its figures. */
export function isKeptFood(f: {
  kind?: FoodKind;
  pinned?: boolean;
}): boolean {
  return f.pinned === true || f.kind === "custom" || f.kind === "recipe";
}

/** Concise one-line summary for a recipe: servings plus cooked pot weight
 *  when weighed, otherwise ingredient count. */
export function formatRecipeSummary(recipe: RecipeData): string {
  const servings = Math.max(1, safeNum(recipe.servings) || 1);
  const count = formatCount(servings);
  const servingsLabel = `${count} ${servings === 1 ? "serving" : "servings"}`;
  const cooked = safeNum(recipe.cookedWeightGrams);
  if (cooked > 0) {
    return `${servingsLabel} · ${Math.round(cooked)} g pot`;
  }
  const n = recipe.ingredients.length;
  return `${servingsLabel} · ${n} ${n === 1 ? "ingredient" : "ingredients"}`;
}

/** Scales a single ingredient by a positive multiplier (e.g. 0.5× or 2×)
 *  from its base serving so stepping quantities in the builder does not
 *  accumulate rounding drift. */
export function scaleRecipeIngredient(
  ing: RecipeIngredient,
  multiplier: number
): RecipeIngredient {
  if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier === 1) {
    return { ...ing };
  }
  const scaled = tidy({
    calories: safeNum(ing.calories) * multiplier,
    protein: safeNum(ing.protein) * multiplier,
    carbs: safeNum(ing.carbs) * multiplier,
    fat: safeNum(ing.fat) * multiplier,
    fiber: safeNum(ing.fiber) * multiplier,
  });
  const baseServing = ing.servingSize?.trim();
  let servingSize: string;
  if (baseServing) {
    const existingPrefix = baseServing.match(/^(\d+(?:\.\d+)?)\s*(?:×|x)\s*(.+)$/);
    if (existingPrefix) {
      const prior = Number(existingPrefix[1]);
      const combined =
        Number.isFinite(prior) && prior > 0 ? prior * multiplier : multiplier;
      servingSize =
        combined === 1
          ? existingPrefix[2].trim()
          : `${formatCount(combined)} × ${existingPrefix[2].trim()}`;
    } else {
      servingSize = `${formatCount(multiplier)} × ${baseServing}`;
    }
  } else {
    servingSize = `${formatCount(multiplier)} ${multiplier === 1 ? "serving" : "servings"}`;
  }
  return {
    name: ing.name,
    calories: scaled.calories,
    protein: scaled.protein,
    carbs: scaled.carbs,
    fat: scaled.fat,
    ...(ing.fiber != null ? { fiber: scaled.fiber } : {}),
    servingSize,
  };
}

