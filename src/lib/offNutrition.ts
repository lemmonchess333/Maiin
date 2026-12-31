/**
 * Open Food Facts → one per-portion nutrition row.
 *
 * The ONE converter for OFF data. OFF publishes nutrients per 100 g
 * (`*_100g`) and, sometimes, a serving size string. Two call sites read
 * it — the barcode lookup (FoodAnalyzer) and the search results (Food)
 * — and previously only the barcode path converted: search stored
 * the per-100 g values as-is, labelled them "per {serving_size}", and
 * flagged the row HIGH confidence precisely when a serving size existed,
 * so a 30 g bar was logged at its 100 g numbers under a "per 30 g" label
 * with the confirm-serving banner suppressed.
 *
 * Contract: the numbers returned are per `servingSize`. When OFF states a
 * gram serving they are scaled to it (`unitConfidence: "high"`); when it
 * does not (absent, or an ml serving `parseServingGrams` cannot read) they
 * are per 100 g and `servingSize` says "100g" (`unitConfidence: "low"`,
 * which the ServingSizeDrawer turns into its confirm-serving banner).
 * Calories scale the per-100 g energy when present, else come from the
 * per-portion macros via Atwater so calories and macros always agree, else
 * from the energy in kJ, where that is all the entry holds. The bare
 * `energy-kcal` field is often per SERVING and is never read.
 *
 * A missing figure is not a zero: many entries are a name and a barcode with
 * no nutrition typed in. `offHasNutrition` says which, and both callers ask
 * it before they offer the food to be logged.
 */
import { parseServingGrams, round1, safeNum } from "@/lib/foodParseHelpers";
import type { AthleteMicroKey } from "@/lib/microTargets";

/**
 * The credit Open Food Facts' database licence (ODbL) asks for wherever its
 * data is shown: the barcode result (FoodAnalyzer), the search results
 * that come from it (FoodSuggestionsDropdown) and the portion sheet they
 * open (ServingSizeDrawer).
 */
export const OFF_CREDIT = "Food data from Open Food Facts";

const KJ_PER_KCAL = 4.184;

/** The subset of an OFF product this app reads. */
export interface OffProductLike {
  product_name?: string;
  brands?: string;
  serving_size?: string;
  nutriments?: Record<string, unknown>;
}

export interface OffPortion {
  name: string;
  brand: string;
  /** What the numbers are PER — OFF's serving when it states a gram
   *  serving, otherwise "100g". */
  servingSize: string;
  /** Grams in that serving; null when the numbers are per 100 g. */
  servingGrams: number | null;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  sugar?: number;
  sodium?: number;
  micros?: Partial<Record<AthleteMicroKey, number>>;
  unitConfidence: "high" | "low";
}

/**
 * OFF stores `*_100g` mineral & vitamin values in GRAMS per 100 g (e.g.
 * `sodium_100g: 0.4` = 400 mg, `vitamin-d_100g: 0.000005` = 5 mcg), except
 * when `*_unit` explicitly overrides it or values are already scaled.
 * Convert an OFF `*_100g` value to target unit ("g" | "mg" | "mcg").
 */
function offMicroPer100g(
  nutr: Record<string, unknown>,
  baseKey: string,
  targetUnit: "g" | "mg" | "mcg"
): number {
  const raw = safeNum(nutr[`${baseKey}_100g`]);
  if (raw <= 0) return 0;
  // OFF standardises *_100g to grams, but crowd-sourced rows occasionally
  // store *_100g already in the label's mg/mcg unit while declaring *_unit.
  // Detect impossible gram magnitudes when *_unit matches targetUnit so a
  // label like vitamin-d_100g: 5 with vitamin-d_unit: "µg" doesn't become
  // 5,000,000 mcg.
  const rawUnit = String(nutr[`${baseKey}_unit`] ?? "")
    .trim()
    .toLowerCase();
  if (targetUnit === "mcg") {
    if (
      (rawUnit === "µg" || rawUnit === "ug" || rawUnit === "mcg") &&
      raw >= 0.01
    ) {
      return raw;
    }
    return raw * 1_000_000;
  }
  if (targetUnit === "mg") {
    const gramCap =
      baseKey === "sodium" ||
      baseKey === "salt" ||
      baseKey === "potassium" ||
      baseKey === "calcium"
        ? 10
        : 0.5;
    if (rawUnit === "mg" && raw > gramCap) {
      return raw;
    }
    return raw * 1000;
  }
  return raw;
}

/** Whether an entry states this figure at all. Zero is a figure: a diet
 *  drink's label says 0. */
function stated(nutr: Record<string, unknown>, key: string): boolean {
  const raw = nutr[key];
  if (raw === null || raw === undefined || raw === "") return false;
  return Number.isFinite(Number(raw));
}

function hasAllMacros(nutr: Record<string, unknown>): boolean {
  return ["proteins_100g", "carbohydrates_100g", "fat_100g"].every((key) =>
    stated(nutr, key)
  );
}

/** Calories per 100 g from the energy in kJ, which `energy_100g` is
 *  whatever unit was typed in. */
function offKcalFromKj(nutr: Record<string, unknown>): number {
  const kj = safeNum(nutr["energy-kj_100g"]) || safeNum(nutr["energy_100g"]);
  return kj > 0 ? kj / KJ_PER_KCAL : 0;
}

/**
 * Whether an entry holds enough to give calories: its energy, or all three
 * of protein, carbs and fat. Without either, every figure would read 0, and
 * a snack logged from its barcode counted for nothing that day.
 */
export function offHasNutrition(p: OffProductLike): boolean {
  const nutr = p.nutriments;
  if (!nutr) return false;
  return (
    ["energy-kcal_100g", "energy-kj_100g", "energy_100g"].some((key) =>
      stated(nutr, key)
    ) || hasAllMacros(nutr)
  );
}

export function offProductToPortion(
  p: OffProductLike,
  fallbackName = "Unknown",
  // Editable portions must scale the original label, before display rounding.
  precision: "display" | "label" = "display"
): OffPortion {
  const macro = (x: number) => (precision === "label" ? x : round1(x));
  const whole = (x: number) => (precision === "label" ? x : Math.round(x));
  const name = (p.product_name || "").trim() || fallbackName;
  const brand = (p.brands || "").trim();
  const nutr = p.nutriments || {};
  const pro100 = safeNum(nutr["proteins_100g"]);
  const carb100 = safeNum(nutr["carbohydrates_100g"]);
  const fat100 = safeNum(nutr["fat_100g"]);

  const statedServing = (p.serving_size || "").trim();
  const servingGrams = parseServingGrams(statedServing);
  const factor = (servingGrams ?? 100) / 100;

  const protein = macro(pro100 * factor);
  const carbs = macro(carb100 * factor);
  const fat = macro(fat100 * factor);
  const kcal100 = safeNum(nutr["energy-kcal_100g"]);
  const fromMacros = 4 * protein + 4 * carbs + 9 * fat;
  const fromKj = offKcalFromKj(nutr) * factor;
  // The kilojoules know of a macro the entry leaves out; its sum does not.
  const calories = whole(
    kcal100 > 0
      ? kcal100 * factor
      : hasAllMacros(nutr)
        ? fromMacros || fromKj
        : fromKj || fromMacros
  );

  const fiber100 = safeNum(nutr["fiber_100g"]);
  const sugar100 = safeNum(nutr["sugars_100g"]);
  const sodium100Mg =
    offMicroPer100g(nutr, "sodium", "mg") ||
    offMicroPer100g(nutr, "salt", "mg") / 2.5;

  const micros: Partial<Record<AthleteMicroKey, number>> = {};
  const addMicro = (
    key: AthleteMicroKey,
    offKey: string,
    unit: "g" | "mg" | "mcg"
  ) => {
    const per100 = offMicroPer100g(nutr, offKey, unit);
    if (per100 > 0) {
      const scaled = macro(per100 * factor);
      if (scaled > 0) micros[key] = scaled;
    }
  };
  addMicro("saturatedFat", "saturated-fat", "g");
  addMicro("potassium", "potassium", "mg");
  addMicro("calcium", "calcium", "mg");
  addMicro("iron", "iron", "mg");
  addMicro("magnesium", "magnesium", "mg");
  addMicro("vitaminC", "vitamin-c", "mg");
  addMicro("vitaminD", "vitamin-d", "mcg");
  addMicro("caffeine", "caffeine", "mg");

  const hasMicros = Object.keys(micros).length > 0;
  const fiber = fiber100 > 0 ? macro(fiber100 * factor) : undefined;
  const sugar = sugar100 > 0 ? macro(sugar100 * factor) : undefined;
  const sodium = sodium100Mg > 0 ? whole(sodium100Mg * factor) : undefined;

  return {
    name,
    brand,
    servingSize: servingGrams ? statedServing : "100g",
    servingGrams,
    calories,
    protein,
    carbs,
    fat,
    ...(fiber !== undefined && fiber > 0 ? { fiber } : {}),
    ...(sugar !== undefined && sugar > 0 ? { sugar } : {}),
    ...(sodium !== undefined && sodium > 0 ? { sodium } : {}),
    ...(hasMicros ? { micros } : {}),
    unitConfidence: servingGrams ? "high" : "low",
  };
}
