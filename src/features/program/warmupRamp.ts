/**
 * Warm-up ramp (training-book backlog #12 — P5, spec N7, pattern N11).
 *
 * Tropos prescribes zero lifting warm-up. Runs get a warmup/cooldown, and
 * `WorkoutSession` has a `"warmup"` SetType — but only as a tag a user can
 * apply to a set they already logged. Every author in the review warms into
 * top sets, and every reference lifting app (Hevy, Strong, Fitbod) computes
 * the ramp for you.
 *
 * Two specifics make this shippable rather than bloating every session:
 *
 * - **N7's scoping rule**: ramp before the FIRST heavy exercise per body
 *   part, not before every exercise. That's the detail the other sources
 *   lacked. So bench gets a ramp and the incline press after it doesn't.
 * - **N11's shape**: warm-up sets are ordinary prescription rows with a
 *   flag, not a parallel structure. `SetType` already exists, so the display
 *   side is largely there.
 *
 * The ramp is deliberately shorter than N7's five steps (bar×15, 50%×8,
 * 60%×4, 70%×3, 75%×2). That spec is written for a lifter under a heavy bar;
 * three rows is the useful version for a general audience, and the count
 * self-scales — a 30 kg bench gets one bar set, a 140 kg squat gets three.
 * Presentation policy: QUIETLY VISIBLE — pre-filled rows labelled "Warm-up",
 * which reduce novice anxiety rather than adding a concept to learn.
 *
 * Warm-up rows are NOT logged work. They carry the `warmup` type so the
 * session's volume, PR and calorie paths already exclude them, and
 * `WorkoutSession` strips them from the payload it sends to the completion
 * command — otherwise the server, which sees only `{weight, reps, completed}`,
 * would count them as real sets and inflate tonnage, set count and calories
 * straight into the performance baselines.
 */

import type { ProgramExercise } from "./programTypes";
import { primaryCanonicalForExercise } from "./volumeModel";
import { getExerciseById } from "@/lib/exercises";
import type { LiftUnit } from "@/lib/liftLoad";
import { kgToLb, lbToKg } from "@/lib/weightUnits";

export interface WarmupSet {
  weight: number;
  reps: number;
}

/* The empty bar (BAR_KG, BAR_LB, barWeight) is the kit's, in `loadSteps`,
   and re-exported here for the readers that import it from this module.
   Kept there so the load floors (`lowerWithinKit`) don't pull this module,
   and the volume model under it, into the load grid's chunk. */
import {
  BAR_KG,
  BAR_LB,
  barWeight,
  gridForEquipment,
  targetLoadKg,
} from "./loadSteps";
export { BAR_KG, BAR_LB, barWeight };

/** Load at or above which the bar itself is worth a dedicated first set. */
const BAR_SET_MIN_WORKING_KG = 50;

/** Percentage steps of the working weight, heaviest last. */
const RAMP_STEPS: ReadonlyArray<{ pct: number; reps: number }> = [
  { pct: 0.5, reps: 5 },
  { pct: 0.7, reps: 3 },
];

/**
 * Lift4 (5): working sets of 6 reps or fewer get one more step, 85% × 2, so
 * the first heavy set is not the first heavy weight of the day.
 */
const NEAR_WORKING_STEP = { pct: 0.85, reps: 2 };
const NEAR_WORKING_MAX_REPS = 6;

const roundToIncrement = (kg: number, increment: number) =>
  Math.round(kg / increment) * increment;

/** A warm-up's weight on the kit's plates: 2.5 kg, or 5 lb. The lb side
 *  nudges a half up, so 70% of 225 lb (157.5, or 157.4999… once through
 *  kg) is 160, as it would be written down. */
const roundToKit = (kg: number, unit: LiftUnit) =>
  unit === "lbs"
    ? lbToKg(Math.round(kgToLb(kg) / 5 + 1e-9) * 5)
    : roundToIncrement(kg, 2.5);

/**
 * Dumbbells and kettlebells come in set weights, so a warm-up the steps
 * above give them moves to the rack's or the bells' nearest, the lighter on
 * a tie (Lift4 (6)): a 5 kg curl had a 2.5 kg warm-up the rack doesn't
 * hold, and an lb lifter's bells warmed up on 5 lb steps no bell comes in
 * (engine audit, 30 November 2026, S7). Only the rows the steps give move,
 * so a ramp never gains one: a light dumbbell's two steps that met at
 * 2.5 kg meet at 2, and no lift gains a warm-up the session's time would
 * have to find (decisions.md, "Warm-ups on a light dumbbell isolation").
 */
const ontoTheRack = (kg: number, unit: LiftUnit, equipment: string) =>
  equipment === "Dumbbells" || equipment === "Kettlebell"
    ? (gridForEquipment(equipment, false, unit)?.nearest(kg) ?? kg)
    : kg;

/**
 * The ramp for one lift, from its working weight, and its working reps when
 * they are known. Empty when there is nothing sensible to ramp: bodyweight
 * and uncalibrated lifts (weight 0), and anything at or below the bar.
 */
export function warmupRamp(
  workingWeight: number,
  equipment = "Barbell",
  workingReps?: number,
  /** The lifter's kit (Lift18): a 45 lb bar and 5 lb steps in lb. */
  unit: LiftUnit = "kg"
): WarmupSet[] {
  if (!Number.isFinite(workingWeight) || workingWeight <= 0) return [];
  if (equipment === "Bodyweight") return [];

  const isBarbell = equipment === "Barbell";
  const bar = barWeight(unit);
  if (isBarbell && workingWeight <= bar) return [];

  const out: WarmupSet[] = [];
  const barMinWorkingKg =
    unit === "lbs" ? lbToKg(110) - 1e-6 : BAR_SET_MIN_WORKING_KG;
  if (isBarbell && workingWeight >= barMinWorkingKg) {
    out.push({ weight: bar, reps: 10 });
  }
  const heavy =
    workingReps !== undefined &&
    workingReps > 0 &&
    workingReps <= NEAR_WORKING_MAX_REPS;
  for (const { pct, reps } of heavy
    ? [...RAMP_STEPS, NEAR_WORKING_STEP]
    : RAMP_STEPS) {
    // Barbell work stays on the plate grid (2.5 kg, or 5 lb). Dumbbells,
    // machines and cables use the same conservative grid, but crucially have
    // no imaginary bar floor.
    const step = roundToKit(workingWeight * pct, unit);
    const aboveFloor = isBarbell ? step > bar : step > 0;
    const weight = ontoTheRack(step, unit, equipment);
    if (
      aboveFloor &&
      step < workingWeight &&
      weight > 0 &&
      weight < workingWeight &&
      !out.some((set) => set.weight === weight)
    ) {
      out.push({ weight, reps });
    }
  }
  // A light barbell lift can end up with nothing above the bar; give it the
  // empty bar. Non-barbell movements keep their percentage ramp instead.
  if (out.length === 0 && isBarbell) {
    out.push({ weight: bar, reps: 10 });
  }
  return out;
}

export interface InitialSessionSet {
  reps: number;
  weight: number;
  completed: boolean;
  type: "warmup" | "working";
}

/**
 * One canonical constructor for a fresh session. Resume-reset and first mount
 * must produce the same rows; keeping this here also makes the boundary
 * testable without rendering the full workout screen.
 */
export function buildInitialSetLogs(
  exercises: ProgramExercise[],
  /** The lifter's kit, which warm-ups and prescribed lb working loads round to (Lift18). */
  unit: LiftUnit = "kg",
  smallPlates = false
): InitialSessionSet[][] {
  const ramps = warmupTargets(exercises, unit, smallPlates);
  return exercises.map((ex, i) => {
    const workingWeight = targetLoadKg(
      ex.weight,
      unit,
      ex.exerciseId,
      smallPlates
    );
    return [
      ...(ramps[i]
        ? warmupRamp(
            workingWeight,
            getExerciseById(ex.exerciseId)?.equipment,
            ex.repUnit === "seconds" ? undefined : ex.reps,
            unit
          ).map((set) => ({
            ...set,
            completed: false,
            type: "warmup" as const,
          }))
        : []),
      ...Array.from({ length: ex.sets }, () => ({
        reps: ex.reps,
        weight: workingWeight,
        completed: false,
        type: "working" as const,
      })),
    ];
  });
}

/**
 * The set logs as the completion command should see them — warm-ups removed.
 *
 * Extracted so this boundary is testable: `WorkoutSession` itself has no test
 * coverage, and this is the one place where getting it wrong is silent and
 * consequential. The command payload carries only `{weight, reps, completed}`,
 * and the server builds the saved workout from `logs.filter(l => l.completed)`
 * — so a completed warm-up row that reached it would be indistinguishable
 * from a working set and would inflate tonnage, set count and calories, which
 * feed the performance baselines the adjustment rule (#9) then reads.
 *
 * Filtering happens WITHIN each exercise's array, so the outer index still
 * lines up with `day.exercises` — the server maps them positionally.
 */
export function toCompletionSetLogs<
  T extends {
    weight: number;
    reps: number;
    completed: boolean;
    type: string;
    rpe?: number;
  },
>(
  setLogs: T[][]
): Array<
  Array<{
    weight: number;
    reps: number;
    completed: boolean;
    type: string;
    rpe?: number;
  }>
> {
  return setLogs.map((exSets) =>
    exSets
      .filter((s) => s.type !== "warmup")
      // D2: `type` and `rpe` now survive the boundary. They used to be
      // dropped precisely here — the app captured RPE on Helms's exact scale,
      // wrote it to the draft, and then this projection deleted it one
      // function before the Firestore write. Nothing about it is
      // backfillable, so this single line is the whole reason the evidence
      // clock can start. The warm-up filter above is unchanged and must stay:
      // a completed warm-up reaching the saved workout would inflate tonnage,
      // set count and calories, which feed the performance baselines.
      .map((s) => ({
        weight: s.weight,
        reps: s.reps,
        completed: s.completed,
        type: s.type,
        ...(typeof s.rpe === "number" ? { rpe: s.rpe } : {}),
      }))
  );
}

/**
 * N7's scoping rule, per day: the first LOADED exercise for each body part
 * gets a ramp; later exercises for the same body part are already warm.
 *
 * Body part is the canonical muscle the volume model attributes the lift to,
 * so the two copies speak the same language — the alternative (movement
 * category) would warm up a horizontal AND a vertical press for the same
 * shoulders. Unattributable lifts (cardio/whole-body) never ramp.
 */
export function warmupTargets(
  exercises: ReadonlyArray<WarmupInput>,
  /** The lifter's kit (Lift18): an lb lifter's 45 lb bar ramps nothing. */
  unit: LiftUnit = "kg",
  smallPlates = false
): boolean[] {
  const seen = new Set<string>();
  return exercises.map((ex) => {
    if (ex.repUnit === "seconds") return false;
    const workingWeight = targetLoadKg(
      ex.weight ?? 0,
      unit,
      ex.exerciseId,
      smallPlates
    );
    if (
      warmupRamp(
        workingWeight,
        getExerciseById(ex.exerciseId ?? "")?.equipment,
        undefined,
        unit
      ).length === 0
    ) {
      return false;
    }
    const muscle = primaryCanonicalForExercise({
      exerciseId: ex.exerciseId ?? "",
      movementCategory: ex.movementCategory,
    });
    if (!muscle || seen.has(muscle)) return false;
    seen.add(muscle);
    return true;
  });
}

/** What the ramp reads of an exercise. */
type WarmupInput = Partial<
  Pick<
    ProgramExercise,
    "exerciseId" | "weight" | "reps" | "repUnit" | "movementCategory"
  >
>;

/**
 * How many warm-up sets each exercise gets in a session: the rows
 * `buildInitialSetLogs` puts before its working sets, which the session's
 * time estimate has to count.
 */
export function warmupSetCounts(
  exercises: ReadonlyArray<WarmupInput>,
  /** The lifter's kit (Lift18), as the session builds the ramp: priced on
   *  a 20 kg bar, an lb lifter's lifts counted warm-ups their 45 lb bar's
   *  session never gives (engine audit S11). */
  unit: LiftUnit = "kg",
  smallPlates = false
): number[] {
  const ramps = warmupTargets(exercises, unit, smallPlates);
  return exercises.map((ex, i) =>
    ramps[i]
      ? warmupRamp(
          targetLoadKg(ex.weight ?? 0, unit, ex.exerciseId, smallPlates),
          getExerciseById(ex.exerciseId ?? "")?.equipment,
          ex.repUnit === "seconds" ? undefined : ex.reps,
          unit
        ).length
      : 0
  );
}
