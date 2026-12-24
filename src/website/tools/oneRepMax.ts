/**
 * The one-rep max calculator's sums: the app's own range
 * (`estimate1RMRange`), which widens as the reps go up and stops at 15. It
 * works in whichever unit the weight is given in.
 */
import { E1RM_MAX_REPS, estimate1RMRange } from "@/lib/analytics";
import type { LiftUnit } from "@/lib/liftLoad";
import { asTyped, readNumber } from "@/website/tools/numbers";
import type { ToolAddress } from "@/website/tools/useToolState";

/** The slider goes past where the estimate stops, to show that it does. */
export const MOST_REPS = 20;
export { E1RM_MAX_REPS };

export interface MaxInputs {
  weight: string;
  unit: LiftUnit;
  reps: number;
}

export const MAX_ADDRESS: ToolAddress<MaxInputs> = {
  example: { weight: "80", unit: "kg", reps: 5 },
  read(params) {
    const { example } = MAX_ADDRESS;
    const lb = params.get("lb");
    const reps = readNumber(params.get("reps") ?? "");
    return {
      weight: lb || params.get("kg") || example.weight,
      unit: lb ? "lbs" : "kg",
      reps:
        reps !== null && Number.isInteger(reps) && reps >= 1
          ? Math.min(MOST_REPS, reps)
          : example.reps,
    };
  },
  write({ weight, unit, reps }) {
    const n = readNumber(weight);
    return `${unit === "lbs" ? "lb" : "kg"}=${n === null ? "" : asTyped(n)}&reps=${String(reps)}`;
  },
};

/** The heaviest a visitor can type: past any lift on record. */
export const heaviest = (unit: LiftUnit) => (unit === "lbs" ? 1200 : 550);

/** The weight typed, or null for one nobody lifted. */
export function liftedWeight(text: string, unit: LiftUnit): number | null {
  const n = readNumber(text);
  return n !== null && n > 0 && n <= heaviest(unit) ? n : null;
}

export interface MaxRange {
  low: number;
  high: number;
  /** The middle of the range. */
  point: number;
  /** 5, as in "5% either way". */
  percent: number;
}

/** The range, or null past 15 reps. One rep is the max itself, as lifted. */
export function maxRange(weight: number, reps: number): MaxRange | null {
  if (reps === 1)
    return { low: weight, high: weight, point: weight, percent: 0 };
  const range = estimate1RMRange(weight, reps);
  return (
    range && {
      low: range.low,
      high: range.high,
      point: range.point,
      percent: Math.round(range.spread * 100),
    }
  );
}
