import { getExerciseById, isBodyweightExerciseId } from "@/lib/exercises";
import {
  liftUnitLabel,
  loadIn,
  loadToKg,
  wholeLoadIn,
  type LiftUnit,
} from "@/lib/liftLoad";
import { kgToLb, lbToKg } from "@/lib/weightUnits";

/**
 * How a loaded lift's weight moves (Lift4 (6)): by the equipment it is lifted
 * on, so every weight the plan names is one the person can pick up.
 *
 *   barbell     2.5 kg, a 1.25 kg plate a side; 1.25 kg with small plates
 *   dumbbells   the next pair on a gym's usual rack: kilo steps to 10 kg,
 *               then 2.5 kg
 *   machine or
 *   cable stack 2.5 kg, the finest common stack step
 *   kettlebell  the next bell: 2 kg steps to 32 kg, then 4 kg
 *   belt        a bodyweight lift's added load (Pgm8 L6), one plate at a
 *               time: 2.5 kg; 1.25 kg with small plates
 *
 * In lb (Lift18), a lifter's loads round to lb kit, still stored as kg:
 *
 *   barbell     5 lb, a 2.5 lb plate a side; 2.5 lb with small plates
 *   dumbbells   3, 5, 8, 10, 12, 15 lb, then every 5 lb
 *   machine or
 *   cable stack 5 lb
 *   kettlebell  the kg bells, which are sold in kg even where lb is the unit
 *   belt        5 lb; 2.5 lb with small plates
 *
 * A lift the catalogue doesn't know steps as a stack does. A step of more
 * than about 15% of the weight is never taken on its own
 * (`automaticStepUp`): a 2.5 kg jump is 1.5% of a squat but 25% of a 10 kg
 * dumbbell, so a light lift's target climbs in reps instead
 * (`stretchedRepCeiling`), and the plan follows the heavier weight once the
 * person picks it up. A plate on a belt is always taken: the weight a
 * bodyweight lift moves is the person as well as the belt
 * (`applyProgression`).
 */
export interface LoadGrid {
  /** The next weight up from this one, on or off the grid. */
  above(weight: number): number;
  /** The next weight down, or 0 below the lightest. */
  below(weight: number): number;
  /** The weight on the grid nearest this one, the lighter on a tie. */
  nearest(weight: number): number;
}

/** An empty barbell. Also the floor — there is nothing to ramp up from below it. */
export const BAR_KG = 20;
/** An empty barbell where the plates are in lb (Lift18). */
export const BAR_LB = 45;

/** The bar in the lifter's kit, in kg: 20 kg, or 45 lb. */
export function barWeight(unit: LiftUnit): number {
  return unit === "lbs" ? lbToKg(BAR_LB) : BAR_KG;
}

/** The largest step the plan takes on its own, as a share of the weight. */
export const AUTOMATIC_STEP_SHARE = 0.15;

/** A barbell's step, and with "I have small plates" (Lift4 (6)). */
export const BARBELL_STEP_KG = 2.5;
export const SMALL_PLATES_STEP_KG = 1.25;

/** Misses in a row that lower a lift, and how much lighter they make it
 *  (Lift4 (7)). */
export const MISSES_BEFORE_LOWERING = 2;
export const LOWERED_SHARE = 0.1;
const EPSILON = 1e-6;
const round = (value: number) => Math.round(value * 1000) / 1000;

function uniform(step: number): LoadGrid {
  return {
    above: (weight) => round((Math.floor(weight / step + EPSILON) + 1) * step),
    below: (weight) =>
      Math.max(0, round((Math.ceil(weight / step - EPSILON) - 1) * step)),
    nearest: (weight) => round(Math.ceil(weight / step - 0.5 - EPSILON) * step),
  };
}

/** A rack of set weights, extended past its heaviest by its last gap. */
function ladder(rungs: readonly number[]): LoadGrid {
  const last = rungs[rungs.length - 1];
  const gap = last - rungs[rungs.length - 2];
  const at = (i: number) =>
    i < rungs.length
      ? rungs[Math.max(0, i)]
      : round(last + (i - rungs.length + 1) * gap);
  // The index of the lightest weight heavier than this one, and of the
  // lightest at or above it.
  const firstAbove = (weight: number) =>
    weight >= last - EPSILON
      ? rungs.length + Math.floor((weight - last) / gap + EPSILON)
      : rungs.findIndex((rung) => rung > weight + EPSILON);
  const firstFrom = (weight: number) =>
    weight > last + EPSILON
      ? rungs.length - 1 + Math.ceil((weight - last) / gap - EPSILON)
      : rungs.findIndex((rung) => rung >= weight - EPSILON);
  return {
    above: (weight) => at(firstAbove(weight)),
    below: (weight) => {
      const i = firstFrom(weight) - 1;
      return i < 0 ? 0 : at(i);
    },
    nearest: (weight) => {
      const i = firstAbove(weight);
      const upper = at(i);
      const lower = i === 0 ? upper : at(i - 1);
      return weight - lower <= upper - weight + EPSILON ? lower : upper;
    },
  };
}

const range = (from: number, to: number, step: number) =>
  Array.from(
    { length: Math.round((to - from) / step) + 1 },
    (_, i) => from + i * step
  );

/** A grid of lb weights, taking and giving kg: what a load in lb rounds to,
 *  stored as the exact kg of that many lb, so 135 lb stays 135 lb. */
function inLb(grid: LoadGrid): LoadGrid {
  return {
    above: (kg) => lbToKg(grid.above(kgToLb(kg))),
    below: (kg) => lbToKg(grid.below(kgToLb(kg))),
    nearest: (kg) => lbToKg(grid.nearest(kgToLb(kg))),
  };
}

/** A barbell's step in lb, and with small plates (Lift18). */
export const BARBELL_STEP_LB = 5;
export const SMALL_PLATES_STEP_LB = 2.5;

interface Kit {
  plates: LoadGrid;
  smallPlates: LoadGrid;
  dumbbells: LoadGrid;
  kettlebells: LoadGrid;
  stack: LoadGrid;
}

const KETTLEBELLS = ladder([...range(4, 32, 2), ...range(36, 48, 4)]);

const KIT: Record<LiftUnit, Kit> = {
  kg: {
    plates: uniform(BARBELL_STEP_KG),
    smallPlates: uniform(SMALL_PLATES_STEP_KG),
    dumbbells: ladder([...range(1, 10, 1), ...range(12.5, 50, 2.5)]),
    kettlebells: KETTLEBELLS,
    stack: uniform(2.5),
  },
  lbs: {
    plates: inLb(uniform(BARBELL_STEP_LB)),
    smallPlates: inLb(uniform(SMALL_PLATES_STEP_LB)),
    dumbbells: inLb(ladder([3, 5, 8, 10, 12, 15, ...range(20, 120, 5)])),
    kettlebells: KETTLEBELLS,
    stack: inLb(uniform(5)),
  },
};

/** The grid of a lift whose equipment the catalogue names, or null. A
 *  bodyweight lift has none of its own: its load goes on a belt
 *  (`loadGridFor`). `unit` is the lifter's kit (Lift18), from the plan's
 *  `settings.loadUnit`. */
const isKettlebell = (exerciseId: string | undefined) =>
  !!exerciseId && getExerciseById(exerciseId)?.equipment === "Kettlebell";

/**
 * A load as the lifter reads it on the lift's own kit (Lift18). Kettlebells
 * keep their kg sizes, and an lb lifter reads a bell in whole lb, as they
 * are labelled where lb is the unit: the 16 kg bell is 35 lb, not 35.3.
 * Every other load reads as `loadIn` gives it, so a load off the lb kit
 * still shows its tenth.
 */
export function kitLoadIn(
  kg: number,
  unit: LiftUnit,
  exerciseId: string | undefined
): number {
  return unit === "lbs" && isKettlebell(exerciseId)
    ? wholeLoadIn(kg, unit)
    : loadIn(kg, unit);
}

/** `kitLoadIn` with its unit: "35 lb", "132.3 lb", "60 kg". */
export function formatKitLoad(
  kg: number,
  unit: LiftUnit,
  exerciseId: string | undefined
): string {
  return `${kitLoadIn(kg, unit, exerciseId)} ${liftUnitLabel(unit)}`;
}

/**
 * A prescribed target weight snapped to a loadable step on the lifter's kit.
 * Switching a saved kg plan to lb mid-block would otherwise ask a lifter to
 * load "176.4 lb" (80 kg). In kg mode (and for kettlebells, which keep their
 * kg bell sizes and already print in whole lb via `kitLoadIn`), the stored
 * weight is returned unchanged; in lb mode, the nearest step on the
 * equipment's lb grid is returned (stored as exact kg so `loadIn` renders a
 * clean loadable number like 175 lb or 177.5 lb).
 *
 * Historical logged sets continue to use `kitLoadIn` so previously recorded
 * weights remain exact.
 */
export function targetLoadKg(
  kg: number,
  unit: LiftUnit,
  exerciseId: string | undefined,
  smallPlates = false
): number {
  if (unit !== "lbs" || !(kg > 0) || isKettlebell(exerciseId)) return kg;
  const grid = loadGridFor(exerciseId, smallPlates, "lbs");
  const snapped = grid.nearest(kg);
  if (snapped <= EPSILON && !isBodyweightExerciseId(exerciseId)) {
    return grid.above(0);
  }
  return snapped;
}

/** A prescribed target weight as the lifter reads it on their kit ("175", "35", "80"). */
export function targetLoadIn(
  kg: number,
  unit: LiftUnit,
  exerciseId: string | undefined,
  smallPlates = false
): number {
  return kitLoadIn(
    targetLoadKg(kg, unit, exerciseId, smallPlates),
    unit,
    exerciseId
  );
}

/** `targetLoadIn` with its unit: "175 lb", "35 lb", "80 kg". */
export function formatTargetLoad(
  kg: number,
  unit: LiftUnit,
  exerciseId: string | undefined,
  smallPlates = false
): string {
  return `${targetLoadIn(kg, unit, exerciseId, smallPlates)} ${liftUnitLabel(unit)}`;
}

/**
 * A load typed in the lifter's unit, as the kg it is stored as. On a
 * kettlebell in lb, a whole number that names a bell is that bell: 35 is
 * the 16 kg bell, so a bell typed as it reads stays the bell, and the plan
 * steps to the next one rather than from 15.9 kg to 16. Any other number is
 * the exact kg it converts to.
 */
export function kitLoadToKg(
  value: number,
  unit: LiftUnit,
  exerciseId: string | undefined
): number {
  const kg = loadToKg(value, unit);
  if (unit !== "lbs" || !isKettlebell(exerciseId)) return kg;
  const bell = KETTLEBELLS.nearest(kg);
  return Math.abs(kgToLb(bell) - value) < 0.5 ? bell : kg;
}

export function equipmentGridFor(
  exerciseId: string | undefined,
  smallPlates: boolean,
  unit: LiftUnit = "kg"
): LoadGrid | null {
  return gridForEquipment(
    exerciseId ? getExerciseById(exerciseId)?.equipment : undefined,
    smallPlates,
    unit
  );
}

/** The grid of a piece of kit by the catalogue's name for it ("Barbell",
 *  "Dumbbells", …), or null for one with no weights of its own. */
export function gridForEquipment(
  equipment: string | undefined,
  smallPlates: boolean,
  unit: LiftUnit = "kg"
): LoadGrid | null {
  const kit = KIT[unit];
  switch (equipment) {
    case "Barbell":
      return smallPlates ? kit.smallPlates : kit.plates;
    case "Dumbbells":
      return kit.dumbbells;
    case "Kettlebell":
      return kit.kettlebells;
    case "Machine":
    case "Cable Machine":
      return kit.stack;
    default:
      return null;
  }
}

/**
 * The grid a lift's weight moves on. A bodyweight lift's weight is the load
 * added to it (Pgm8 L6), as plates hung from a belt one at a time: a 2.5 kg
 * plate, or 1.25 kg with small plates, which mean a 1.25 kg step wherever
 * plates go.
 */
export function loadGridFor(
  exerciseId: string | undefined,
  smallPlates: boolean,
  unit: LiftUnit = "kg"
): LoadGrid {
  const grid = equipmentGridFor(exerciseId, smallPlates, unit);
  if (grid) return grid;
  const kit = KIT[unit];
  if (isBodyweightExerciseId(exerciseId))
    return smallPlates ? kit.smallPlates : kit.plates;
  return kit.stack;
}

/**
 * Whether a lift at this load climbs in reps alone: a bodyweight lift with
 * no load added (D-LIFT-11, Lift4 (6)). With load added it
 * climbs and steps as any loaded lift does (Pgm8 L6).
 */
export function climbsInReps(
  exerciseId: string | undefined,
  load: number
): boolean {
  return isBodyweightExerciseId(exerciseId) && !(load > 0);
}

/** The next weight up, when it is no more than about 15% heavier. */
export function automaticStepUp(grid: LoadGrid, weight: number): number | null {
  const next = grid.above(weight);
  return next - weight <= weight * AUTOMATIC_STEP_SHARE + EPSILON ? next : null;
}

/**
 * Mean reps to failure at a share of 1RM, heaviest first: Nuzzo et al.
 * 2024 (Sports Med 54:303–321), the main table, which covers every lift
 * but the bench press and leg press (lifting-evidence §2.15, "Verified
 * parameters"). The table stops at 95%, where its curve gives 3.3 reps, not
 * 1; the first row, 1 rep at 100%, is the bridge to a true single, and it
 * is our assumption, not the paper's.
 */
const REPS_TO_FAILURE: readonly (readonly [share: number, reps: number])[] = [
  [1, 1],
  [0.95, 3.3],
  [0.9, 4.9],
  [0.85, 7.2],
  [0.8, 9.8],
  [0.75, 12.4],
  [0.7, 14.8],
  [0.65, 17.1],
  [0.6, 19.5],
];

/** The table as points with log reps, which run straight between them. */
const EFFORT_CURVE = REPS_TO_FAILURE.map(([share, reps]) => ({
  share,
  logReps: Math.log(reps),
}));

/** The curve's segment this value falls in, by the coordinate given; the
 *  last segment, 65–60%, carries on past the lightest load. */
function effortSegment(
  fallsIn: (end: (typeof EFFORT_CURVE)[number]) => boolean
) {
  let i = 0;
  while (i < EFFORT_CURVE.length - 2 && fallsIn(EFFORT_CURVE[i + 1])) i++;
  return [EFFORT_CURVE[i], EFFORT_CURVE[i + 1]] as const;
}

/** The share of 1RM at which this many reps go to failure. */
function shareAtReps(reps: number): number {
  const logReps = Math.log(Math.max(1, reps));
  const [a, b] = effortSegment((end) => end.logReps < logReps);
  return (
    a.share +
    ((logReps - a.logReps) / (b.logReps - a.logReps)) * (b.share - a.share)
  );
}

/** The reps to failure at this share of 1RM. */
function repsAtShare(share: number): number {
  const [a, b] = effortSegment((end) => end.share > share);
  return Math.exp(
    a.logReps +
      ((share - a.share) / (b.share - a.share)) * (b.logReps - a.logReps)
  );
}

/**
 * How far a target climbs past its range when the next weight is too big a
 * step to take on its own: up to the reps at which this weight is the same
 * effort as the next weight for the range's bottom, by Nuzzo 2024's mean
 * reps to failure (`REPS_TO_FAILURE`, read between its points on log reps,
 * as lifting-evidence §2.15 does). 12.5 kg dumbbells for 12 is about 75.7%
 * of 1RM, so 10 kg is about 60.6%: 19 reps. There it waits for the person
 * to pick the heavier weight up, which the plan then follows.
 *
 * Epley's estimate, used here before (Pgm7 A3), ran up to 5 reps high in
 * this zone (22 for the same pair), past the 10 reps Reynolds 2006 found
 * such formulas good for. Whole reps, rounded down, and never under the
 * bottom.
 */
export function stretchedRepCeiling(
  weight: number,
  next: number,
  bottomReps: number
): number {
  const share = shareAtReps(bottomReps) * (weight / next);
  return Math.max(bottomReps, Math.floor(repsAtShare(share) + EPSILON));
}

/** A share lighter on the grid, by at least one step. */
export function lighterBy(
  grid: LoadGrid,
  weight: number,
  share: number
): number {
  return Math.min(grid.nearest(weight * (1 - share)), grid.below(weight));
}

/** 10% lighter on the grid, by at least one step. */
export function loweredLoad(grid: LoadGrid, weight: number): number {
  return lighterBy(grid, weight, LOWERED_SHARE);
}

export const isBarbell = (exerciseId: string | undefined) =>
  !!exerciseId && getExerciseById(exerciseId)?.equipment === "Barbell";

/**
 * Where a lowering may take a lift: two misses, Ease back in, or race
 * week's lighter legs. A barbell lift goes no lower than the empty bar
 * (Pgm8 L15, as Easier today holds it), unless its weight is already under
 * it, and any other loaded lift no lower than the lightest weight its kit
 * has, never to nothing. A bodyweight lift's added load can come down to
 * none, the body alone (Pgm8 L6). The lighter weight, at the floor where
 * the lowering would pass it; null when there is nowhere lighter to go, and
 * the lift keeps its weight.
 */
export function lowerWithinKit(
  exerciseId: string | undefined,
  from: number,
  to: number,
  unit: LiftUnit = "kg"
): number | null {
  if (isBodyweightExerciseId(exerciseId))
    return to < from - EPSILON ? Math.max(0, to) : null;
  const floor = isBarbell(exerciseId) ? Math.min(from, barWeight(unit)) : 0;
  const lowered = Math.max(to, floor);
  return lowered > EPSILON && lowered < from - EPSILON ? lowered : null;
}

/**
 * A weight moved lighter, put on the lift's own kit (Lift4 (6), Lift18):
 * the kit's nearest to `to`, never heavier than `from`, never to nothing
 * but on a bodyweight lift's belt, and a barbell never under the empty bar
 * unless `from` already was (Pgm8 L15). For a load moved to more reps
 * (`scaleLoadForReps`) or to another lift: a single 2.5 kg or 5 lb step
 * put a lateral raise at 7.5 kg where the rack has 7 and 8, an lb lifter's
 * cable row on kg steps, and a barbell under the bar (engine audit, 30
 * November 2026, S6 to S8). The server's copy is
 * `functions/lib/loadKit.js`.
 */
export function lighterOnTheKit(
  exerciseId: string | undefined,
  from: number,
  to: number,
  unit: LiftUnit = "kg",
  smallPlates = false
): number {
  const grid = loadGridFor(exerciseId, smallPlates, unit);
  let weight = grid.nearest(to);
  if (weight <= EPSILON && !isBodyweightExerciseId(exerciseId))
    weight = grid.above(0);
  if (weight > from + EPSILON) weight = from;
  return isBarbell(exerciseId)
    ? Math.max(weight, Math.min(from, barWeight(unit)))
    : weight;
}

/**
 * A weight put on the lift's own kit without moving it up: the heaviest the
 * kit has at or under it, a barbell never under the empty bar unless it
 * already was (Pgm8 L15), and a belt's load down to none if it must. For a
 * kit that has lost a step, as when small plates are put away mid-plan and
 * a 61.25 kg bench has to come down to 60 (engine audit, 30 November 2026,
 * S13). The server's copy is `functions/lib/loadKit.js`.
 */
export function onTheKitOrLighter(
  exerciseId: string | undefined,
  weight: number,
  unit: LiftUnit = "kg",
  smallPlates = false
): number {
  const grid = loadGridFor(exerciseId, smallPlates, unit);
  const nearest = grid.nearest(weight);
  // Math.max(0, …) also turns a grid's -0 into 0.
  const onKit = Math.max(
    0,
    nearest <= weight + EPSILON ? nearest : grid.below(weight)
  );
  return isBarbell(exerciseId)
    ? Math.max(onKit, Math.min(weight, barWeight(unit)))
    : onKit;
}

/**
 * Whether a lift's weight goes on plates, a barbell's or a belt's (Pgm8
 * L6): the lifts whose step "I have small plates" changes (`loadGridFor`).
 */
export function loadsOnPlates(exerciseId: string | undefined): boolean {
  return (
    isBarbell(exerciseId) ||
    (!equipmentGridFor(exerciseId, false) && isBodyweightExerciseId(exerciseId))
  );
}

/**
 * A weight set fresh on a barbell lift, by a swap's ratio or an injury's
 * lighter start: never under the empty bar (Pgm8 L15), as a seed never is.
 * 0, a lift not yet weighed, stays 0.
 */
export function noLighterThanTheBar(
  exerciseId: string | undefined,
  weight: number,
  unit: LiftUnit = "kg"
): number {
  return weight > 0 && isBarbell(exerciseId)
    ? Math.max(weight, barWeight(unit))
    : weight;
}
