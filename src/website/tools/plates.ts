/**
 * The plate calculator's sums: the app's plate maths (`plateMath.ts`) and
 * its warm-up ramp.
 */
import type { LiftUnit } from "@/lib/liftLoad";
import {
  DEFAULT_BAR_KG,
  LB_BAR,
  LIGHT_BAR_KG,
  LIGHT_BAR_LB,
  barbellTotalFromPlates,
  nearestPlatesInKit,
  plateKitDenominations,
  platesInKit,
  type PlateCount,
} from "@/lib/plateMath";
import { kgToLb, lbToKg } from "@/lib/weightUnits";
import { asTyped, readNumber } from "@/website/tools/numbers";
import type { ToolAddress } from "@/website/tools/useToolState";

export interface PlateInputs {
  weight: string;
  unit: LiftUnit;
  /** The lighter bar: 15 kg, or 35 lb. */
  lightBar: boolean;
  smallPlates: boolean;
  /** Reps in the working sets: six or fewer earn one more warm-up. */
  reps: number;
  /** Plates put on by hand, one side, or null for the ones worked out. */
  own: readonly PlateCount[] | null;
}

export const PLATE_ADDRESS: ToolAddress<PlateInputs> = {
  example: {
    weight: "82.5",
    unit: "kg",
    lightBar: false,
    smallPlates: false,
    reps: 5,
    own: null,
  },
  read(params) {
    const { example } = PLATE_ADDRESS;
    const lb = params.get("lb");
    const unit = lb ? "lbs" : "kg";
    const reps = readNumber(params.get("reps") ?? "");
    return {
      weight: lb || params.get("kg") || example.weight,
      unit,
      lightBar: params.get("bar") === String(barsFor(unit)[1]),
      smallPlates: params.get("small") === "yes",
      reps:
        reps !== null && Number.isInteger(reps) && reps >= 1 && reps <= 20
          ? reps
          : example.reps,
      own: null,
    };
  },
  write({ weight, unit, lightBar, smallPlates, reps }) {
    const n = readNumber(weight);
    return [
      `${unit === "lbs" ? "lb" : "kg"}=${n === null ? "" : asTyped(n)}`,
      `reps=${String(reps)}`,
      lightBar && `bar=${String(barsFor(unit)[1])}`,
      smallPlates && "small=yes",
    ]
      .filter(Boolean)
      .join("&");
  },
};

/** The two bars of a gym in that unit, the usual one first. */
export const barsFor = (unit: LiftUnit): readonly [number, number] =>
  unit === "lbs" ? [LB_BAR, LIGHT_BAR_LB] : [DEFAULT_BAR_KG, LIGHT_BAR_KG];
export const barOf = (s: Pick<PlateInputs, "unit" | "lightBar">): number =>
  barsFor(s.unit)[s.lightBar ? 1 : 0];

export const heaviestBar = (unit: LiftUnit) => (unit === "lbs" ? 1100 : 500);
/** The plates in the rack, heaviest first, and the bar's smallest step. */
export const rackOf = (s: Pick<PlateInputs, "unit" | "smallPlates">) =>
  plateKitDenominations(s.unit, s.smallPlates);
export const stepOf = (s: Pick<PlateInputs, "unit" | "smallPlates">) =>
  (rackOf(s).at(-1) ?? 1.25) * 2;

const toKg = (n: number, unit: LiftUnit) => (unit === "lbs" ? lbToKg(n) : n);
const oneByOne = (perSide: readonly PlateCount[]) =>
  perSide.flatMap(({ plate, count }) =>
    Array.from({ length: count }, () => plate)
  );

export interface WarmupStep {
  weight: number;
  reps: number;
  perSide: number[];
}

export interface PlateAnswer {
  /** What is on the bar, in the visitor's unit. */
  total: number;
  counts: readonly PlateCount[];
  /** Every plate on one side, the one nearest the middle first. */
  perSide: number[];
  /** What was typed, where these plates cannot make it. */
  wanted: number | null;
  warmups: WarmupStep[];
}

export function plateAnswer(
  s: PlateInputs
): PlateAnswer | { problem: "number" | "light" | "heavy" } {
  const bar = barOf(s);
  const typed = readNumber(s.weight);
  if (s.own) {
    const total = barbellTotalFromPlates(bar, s.own);
    return {
      total,
      counts: s.own,
      perSide: oneByOne(s.own),
      wanted: null,
      warmups: warmupsFor(total, s),
    };
  }
  if (typed === null) return { problem: "number" };
  if (typed < bar) return { problem: "light" };
  if (typed > heaviestBar(s.unit)) return { problem: "heavy" };
  const nearest = nearestPlatesInKit(toKg(typed, s.unit), s.unit, {
    smallPlates: s.smallPlates,
    barWeight: bar,
  });
  if (!nearest) return { problem: "light" };
  return {
    total: nearest.loadable,
    counts: nearest.perSide,
    perSide: oneByOne(nearest.perSide),
    wanted: nearest.delta === 0 ? null : typed,
    warmups: warmupsFor(nearest.loadable, s),
  };
}

function warmupsFor(total: number, s: PlateInputs): WarmupStep[] {
  return barbellRamp(total, s.reps, s.unit).map(({ weight, reps }) => ({
    weight,
    reps,
    perSide: oneByOne(
      platesInKit(toKg(weight, s.unit), s.unit, {
        smallPlates: s.smallPlates,
        barWeight: barOf(s),
      })?.perSide ?? []
    ),
  }));
}

/**
 * The warm-up sets the app puts before a barbell lift, in the lifter's
 * unit. It is `warmupRamp`'s barbell half, written again because that
 * module brings the whole exercise catalogue to the page (24 kB of script
 * for twenty lines); `plateSums.test.ts` holds the two to one answer at
 * every weight on the bar.
 */
export function barbellRamp(
  working: number,
  workingReps: number,
  unit: LiftUnit
): { weight: number; reps: number }[] {
  const [bar] = barsFor(unit);
  if (!(working > bar)) return [];
  const step = unit === "lbs" ? 5 : 2.5;
  const out =
    working >= (unit === "lbs" ? 110 : 50) ? [{ weight: bar, reps: 10 }] : [];
  const steps = [
    { share: 0.5, reps: 5 },
    { share: 0.7, reps: 3 },
    ...(workingReps <= 6 ? [{ share: 0.85, reps: 2 }] : []),
  ];
  for (const { share, reps } of steps) {
    const nudge = unit === "lbs" ? 1e-9 : 0;
    const weight = Math.round((working * share) / step + nudge) * step;
    if (
      weight > bar &&
      weight < working &&
      !out.some((set) => set.weight === weight)
    )
      out.push({ weight, reps });
  }
  return out.length > 0 ? out : [{ weight: bar, reps: 10 }];
}

/** The same bar in the other unit, on that unit's plates. */
export function inUnit(s: PlateInputs, unit: LiftUnit): Partial<PlateInputs> {
  if (unit === s.unit) return {};
  const answer = plateAnswer(s);
  if ("problem" in answer)
    return { unit, own: null, weight: String(barsFor(unit)[0]) };
  const other =
    unit === "lbs" ? kgToLb(answer.total) : lbToKg(answer.total);
  const step = stepOf({ ...s, unit });
  const bar = barOf({ ...s, unit });
  return {
    unit,
    own: null,
    weight: asTyped(
      Math.max(bar, bar + Math.round((other - bar) / step) * step)
    ),
  };
}
