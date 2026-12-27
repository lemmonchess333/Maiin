/**
 * Plate calculator maths (#985 — the last missing in-session logging
 * primitive vs Hevy/Strong). Standard Olympic bar + metric plate set;
 * greedy decomposition is exact for this denomination set because every
 * plate is a multiple of the smallest (1.25): whatever remains after the
 * larger plates is still a multiple of 1.25 and gets finished by 1.25s,
 * so greedy can't strand remainder a different combo would have covered.
 * (It is NOT the "each plate ≥ 2× the next" coin property — 25 vs 20
 * breaks that — so if the plate set ever changes, keep the smallest
 * plate a common divisor of all the others or exactness is lost.)
 *
 * The numbers are in whichever unit the bar and plates are given in: kg for
 * the metric set, lb for an lb kit (Lift18), where 2.5 lb divides every
 * plate in the same way.
 */
import type { LiftUnit } from "./liftLoad";
import { kgToLb } from "./weightUnits";

export const DEFAULT_BAR_KG = 20;
/** Women's / technique bar in metric kits. */
export const LIGHT_BAR_KG = 15;
/** Per-side plate denominations, descending (standard metric gym set). */
export const DEFAULT_PLATES_KG = [25, 20, 15, 10, 5, 2.5, 1.25];
/** Metric set with fractional small plates (0.625 kg/side → 1.25 kg barbell step).
 *  Every larger plate is an exact integer multiple of 0.625, preserving greedy exactness. */
export const MICRO_PLATES_KG = [...DEFAULT_PLATES_KG, 0.625];

export interface PlateCount {
  plate: number;
  count: number;
}

export interface PlateBreakdown {
  bar: number;
  /** e.g. [{ plate: 20, count: 1 }, { plate: 2.5, count: 1 }] per side. */
  perSide: PlateCount[];
  /** Weight that couldn't be plated with the denomination set (0 = exact). */
  remainder: number;
  /** The exactly-loadable weight (targetKg − remainder). */
  loadable: number;
}

/**
 * Decompose a target barbell weight into per-side plates. Returns null
 * when the target doesn't reach the bar (nothing to plate — the UI shows
 * "just the bar" copy for exact-bar weights via an empty perSide).
 */
export function platesPerSide(
  targetKg: number,
  bar: number = DEFAULT_BAR_KG,
  plates: number[] = DEFAULT_PLATES_KG
): PlateBreakdown | null {
  if (!Number.isFinite(targetKg) || targetKg < bar) return null;

  let perSideRemaining = (targetKg - bar) / 2;
  const perSide: PlateCount[] = [];
  for (const plate of [...plates].sort((a, b) => b - a)) {
    if (plate <= 0) continue;
    const count = Math.floor((perSideRemaining + 1e-9) / plate);
    if (count > 0) {
      perSide.push({ plate: plate, count });
      perSideRemaining -= count * plate;
    }
  }
  const remainder = Math.round(perSideRemaining * 2 * 100) / 100;
  return {
    bar,
    perSide,
    remainder,
    loadable: Math.round((targetKg - remainder) * 100) / 100,
  };
}

/** An lb gym's bar and plates (Lift18). */
export const LB_BAR = 45;
/** Women's / technique bar in lb kits. */
export const LIGHT_BAR_LB = 35;
export const LB_PLATES = [45, 35, 25, 10, 5, 2.5];
/** Imperial set with fractional small plates (1.25 lb/side → 2.5 lb barbell step). */
export const MICRO_PLATES_LB = [...LB_PLATES, 1.25];

export interface PlatesInKitOptions {
  /** Include fractional microplates matching `programState.settings.smallPlates`. */
  smallPlates?: boolean;
  /** Override bar weight in the lifter's unit (e.g. 15 kg or 35 lb). */
  barWeight?: number;
}

/** Canonical per-side plate denominations for the active unit and kit. */
export function plateKitDenominations(
  unit: LiftUnit,
  smallPlates = false
): readonly number[] {
  if (unit === "lbs") return smallPlates ? MICRO_PLATES_LB : LB_PLATES;
  return smallPlates ? MICRO_PLATES_KG : DEFAULT_PLATES_KG;
}

/** Upper bound on physical plates per sleeve side (12 x 25 kg = 620 kg bar). */
const MAX_PLATES_PER_SIDE = 12;

/** Add one plate per side, keeping heaviest plates closest to the collar. */
export function addPlatePerSide(
  perSide: readonly PlateCount[],
  plate: number
): PlateCount[] {
  if (!Number.isFinite(plate) || plate <= 0) return [...perSide];
  const totalCount = perSide.reduce((sum, entry) => sum + entry.count, 0);
  if (totalCount >= MAX_PLATES_PER_SIDE) return [...perSide];

  let found = false;
  const next = perSide.map((entry) => {
    if (entry.plate === plate) {
      found = true;
      return { plate: entry.plate, count: entry.count + 1 };
    }
    return { ...entry };
  });
  if (!found) {
    next.push({ plate, count: 1 });
    next.sort((a, b) => b.plate - a.plate);
  }
  return next;
}

/** Remove one plate per side of the given denomination. */
export function removePlatePerSide(
  perSide: readonly PlateCount[],
  plate: number
): PlateCount[] {
  const next: PlateCount[] = [];
  for (const entry of perSide) {
    if (entry.plate === plate) {
      if (entry.count > 1) {
        next.push({ plate: entry.plate, count: entry.count - 1 });
      }
    } else {
      next.push({ ...entry });
    }
  }
  return next;
}

/** Total barbell load (`bar + 2 * sum(perSide)`) in the bar's unit. */
export function barbellTotalFromPlates(
  bar: number,
  perSide: readonly PlateCount[]
): number {
  const sideSum = perSide.reduce(
    (sum, entry) => sum + entry.plate * entry.count,
    0
  );
  return Math.round((bar + sideSum * 2) * 100) / 100;
}

/**
 * A target stored in kg, broken into the lifter's own bar and plates: the
 * metric set for kg, and the lb set for lb, every number in the breakdown
 * in that unit.
 */
export function platesInKit(
  targetKg: number,
  unit: LiftUnit,
  options?: PlatesInKitOptions
): PlateBreakdown | null {
  const smallPlates = options?.smallPlates === true;
  if (unit === "kg") {
    const bar =
      typeof options?.barWeight === "number" &&
      Number.isFinite(options.barWeight) &&
      options.barWeight > 0
        ? options.barWeight
        : DEFAULT_BAR_KG;
    return platesPerSide(
      targetKg,
      bar,
      smallPlates ? MICRO_PLATES_KG : DEFAULT_PLATES_KG
    );
  }
  const bar =
    typeof options?.barWeight === "number" &&
    Number.isFinite(options.barWeight) &&
    options.barWeight > 0
      ? options.barWeight
      : LB_BAR;
  const target = Math.round(kgToLb(targetKg) * 100) / 100;
  return platesPerSide(target, bar, smallPlates ? MICRO_PLATES_LB : LB_PLATES);
}

export interface NearestPlateBreakdown extends PlateBreakdown {
  /** Signed distance from target to `loadable` in the bar's unit (0 when exact). */
  delta: number;
  /** True when rounding up to the next plate step is strictly closer than flooring. */
  roundedUp: boolean;
}

/**
 * Like `platesInKit`, but when a target falls between two loadable plate
 * steps, chooses whichever loadable weight (floor or ceiling) is strictly
 * closer — breaking ties toward the lighter weight so `61 kg → 60 kg` stays
 * conservative while `62 kg → 62.5 kg` and `139 lb → 140 lb` avoid dropping
 * nearly a full plate step.
 */
export function nearestPlatesInKit(
  targetKg: number,
  unit: LiftUnit,
  options?: PlatesInKitOptions
): NearestPlateBreakdown | null {
  const floor = platesInKit(targetKg, unit, options);
  if (!floor) return null;
  if (floor.remainder === 0) {
    return { ...floor, delta: 0, roundedUp: false };
  }
  const smallPlates = options?.smallPlates === true;
  const plates = plateKitDenominations(unit, smallPlates);
  const smallestPlate = plates[plates.length - 1];
  const step = smallestPlate * 2;
  const targetInUnit =
    unit === "lbs" ? Math.round(kgToLb(targetKg) * 100) / 100 : targetKg;
  const floorDelta = Math.round((targetInUnit - floor.loadable) * 100) / 100;
  const ceilTarget = Math.round((floor.loadable + step) * 100) / 100;
  const ceilDelta = Math.round((ceilTarget - targetInUnit) * 100) / 100;

  if (ceilDelta + 1e-6 < floorDelta) {
    const ceil = platesPerSide(ceilTarget, floor.bar, [...plates]);
    if (ceil) {
      return {
        ...ceil,
        remainder: ceilDelta,
        delta: ceilDelta,
        roundedUp: true,
      };
    }
  }
  return { ...floor, delta: floorDelta, roundedUp: false };
}

/** What to put on and take off one side to get from one load to another. */
export interface PlateChange {
  add: PlateCount[];
  remove: PlateCount[];
}

/** The plates that differ between two sides, heaviest first. Both have to
 *  be on one bar, in one unit: the caller knows that, the plates do not. */
export function plateChange(
  from: readonly PlateCount[],
  to: readonly PlateCount[]
): PlateChange {
  const counts = new Map<number, number>();
  for (const { plate, count } of to)
    counts.set(plate, (counts.get(plate) ?? 0) + count);
  for (const { plate, count } of from)
    counts.set(plate, (counts.get(plate) ?? 0) - count);
  const change: PlateChange = { add: [], remove: [] };
  for (const [plate, count] of [...counts].sort(([a], [b]) => b - a)) {
    if (count > 0) change.add.push({ plate, count });
    if (count < 0) change.remove.push({ plate, count: -count });
  }
  return change;
}

/** "2 × 20 and 2.5": the plates, as the chips on the bar say them. */
function platesSaid(plates: readonly PlateCount[]): string {
  const each = plates.map(({ plate, count }) =>
    count > 1 ? `${count} × ${plate}` : String(plate)
  );
  return each.length > 1
    ? `${each.slice(0, -1).join(", ")} and ${each.at(-1)}`
    : (each[0] ?? "");
}

/** The change in words: "Add 2.5 kg each side", "Swap 5 for 10 kg each side". */
export function plateChangeText(
  { add, remove }: PlateChange,
  label: string
): string {
  if (add.length === 0 && remove.length === 0) return "Same plates";
  if (remove.length === 0) return `Add ${platesSaid(add)} ${label} each side`;
  if (add.length === 0)
    return `Take ${platesSaid(remove)} ${label} off each side`;
  return `Swap ${platesSaid(remove)} for ${platesSaid(add)} ${label} each side`;
}
