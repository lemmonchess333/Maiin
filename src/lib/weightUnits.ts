/**
 * Kilogram ↔ pound conversion, in one place. Body weight is STORED in kg
 * (users/{uid}.weightKg, the bodyweight log) and displayed in the user's
 * unit; the 2.20462 literal lives here and nowhere else.
 */
export const LB_PER_KG = 2.20462;

export function kgToLb(kg: number): number {
  return kg * LB_PER_KG;
}

export function lbToKg(lb: number): number {
  return lb / LB_PER_KG;
}

export type BodyWeightUnit = "kg" | "lbs" | "st";

export function resolveBodyWeightUnit(
  unit: string | undefined | null
): BodyWeightUnit {
  if (unit === "lbs" || unit === "st") return unit;
  return "kg";
}

export function weightUnitLabel(unit: BodyWeightUnit): "kg" | "lb" | "st" {
  return unit === "lbs" ? "lb" : unit;
}

/** Weekly rate display unit: UK stone users still track weekly pace in lb/wk. */
export function bodyWeightRateUnit(unit: BodyWeightUnit): "kg" | "lb" {
  return unit === "kg" ? "kg" : "lb";
}

/** A weekly pace a person picks, as setup and Settings both say it: "0.5 kg",
 *  or pounds to the half ("1 lb", not "1.10 lb"). */
export function weeklyPaceText(kgPerWeek: number, unit: "kg" | "lb"): string {
  return unit === "lb"
    ? `${Math.round(kgToLb(kgPerWeek) * 2) / 2} lb`
    : `${kgPerWeek} kg`;
}

export function kgToStone(kg: number): number {
  return kgToLb(kg) / 14;
}

/** A stored kg weight rendered to one decimal in the display unit. */
export function formatWeightInUnit(kg: number, unit: "kg" | "lbs"): string {
  return (unit === "lbs" ? kgToLb(kg) : kg).toFixed(1);
}

/** Stone presentation retains tenths of a pound, including carry at 14 lb. */
export function kgToStonePounds(kg: number): { stone: number; pounds: number } {
  const tenths = Math.round(kgToLb(kg) * 10);
  const stone = Math.floor(tenths / 140);
  return { stone, pounds: (tenths - stone * 140) / 10 };
}
export function stonePoundsToKg(stone: number, pounds: number): number {
  return lbToKg(stone * 14 + pounds);
}
export function formatStonePounds(kg: number): string {
  const { stone, pounds } = kgToStonePounds(kg);
  return `${stone} st ${Number(pounds.toFixed(1))} lb`;
}

/** Format a weight value with its unit in kg, lb, or stone & pounds. */
export function formatBodyWeight(
  kg: number,
  unit: BodyWeightUnit,
  options?: { stripTrailingZero?: boolean }
): string {
  if (unit === "st") return formatStonePounds(kg);
  const raw = formatWeightInUnit(kg, unit);
  const num = options?.stripTrailingZero ? raw.replace(/\.0$/, "") : raw;
  return `${num} ${weightUnitLabel(unit)}`;
}

/** Value string for surfaces that render a trailing unit separately for kg/lb,
 *  and full "X st Y lb" when in stone. */
export function formatBodyWeightValue(
  kg: number,
  unit: BodyWeightUnit
): string {
  if (unit === "st") return formatStonePounds(kg);
  return formatWeightInUnit(kg, unit);
}

/** Unsigned magnitude of a body-weight difference with its unit.
 *  Stone users read sub-stone deltas in pounds ("2.4 lb") and ≥14 lb deltas
 *  in stone & pounds ("1 st 2.4 lb"). */
export function formatBodyWeightDelta(
  deltaKg: number,
  unit: BodyWeightUnit,
  decimals = 1
): string {
  const absKg = Math.abs(deltaKg);
  if (unit === "kg") return `${absKg.toFixed(decimals)} kg`;
  const absLb = kgToLb(absKg);
  if (unit === "st" && absLb >= 14) return formatStonePounds(absKg);
  return `${absLb.toFixed(decimals)} lb`;
}
