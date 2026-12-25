/**
 * The weights of a lift a person puts in another's place: Train's Replace and
 * Swap for today. In a lighter week, or in the weeks after a marathon, a slot
 * holds two weights: the one it is lifted at now and the plan's own, which it
 * goes back to or climbs back to. The stand-in takes both, each moved to its
 * own movement. Worked out from the lighter weight alone, a front squat put
 * in the week after a marathon lost half its load for good. The swap a sore
 * area or new kit makes is `replaceExercise` in `matchTemplate.ts`.
 */
import type { LiftUnit } from "@/lib/liftLoad";
import { loadsTheLegs } from "./easierToday";
import { EASE_BACK_SHARE } from "./liftLayoff";
import { lighterBy, loadGridFor, lowerWithinKit } from "./loadSteps";
import { loweringOf, type ProgramExercise } from "./programTypes";

type Loads = Pick<ProgramExercise, "weight" | "preDeloadWeight" | "lowered">;

/** A lift's lowering while a rest keeps it down, not one for misses: that
 *  one says what the person can lift. */
const restingFrom = (ex: Pick<ProgramExercise, "exerciseId" | "lowered">) => {
  const lowering = loweringOf(ex);
  return lowering?.unit === "kg" && lowering.rested ? lowering : undefined;
};

/** The plan's own weight for a lift, behind a lighter one: what a lift put
 *  in its place is worked out from. */
export function planWeightOf(
  ex: Pick<ProgramExercise, "exerciseId"> & Loads
): number {
  return Math.max(
    ex.weight ?? 0,
    ex.preDeloadWeight ?? 0,
    restingFrom(ex)?.from ?? 0
  );
}

/**
 * The stand-in's weights: `full` is its own for the plan's (`planWeightOf`),
 * and it is as much lighter now as the lift it takes the place of was. A leg
 * lift is never heavier than the weeks after a marathon start it
 * (`legBackIn`), or the two rounded apart and the next week's came down.
 */
export function standInLoads(
  ex: Pick<ProgramExercise, "exerciseId"> & Loads,
  to: Pick<ProgramExercise, "exerciseId" | "reps" | "movementCategory">,
  full: number,
  smallPlates: boolean,
  unit: LiftUnit
): Loads {
  const own = planWeightOf(ex);
  if (!(full > 0) || !(own > ex.weight)) return { weight: full };
  const grid = loadGridFor(to.exerciseId, smallPlates, unit);
  const lighter = (from: number) => {
    if (from >= own) return full;
    const share = grid.nearest((full * from) / own);
    return (
      lowerWithinKit(
        to.exerciseId,
        full,
        loadsTheLegs(to)
          ? Math.min(share, lighterBy(grid, full, EASE_BACK_SHARE))
          : share,
        unit
      ) ?? full
    );
  };
  const weight = lighter(ex.weight);
  const stash = lighter(Math.max(ex.weight, ex.preDeloadWeight ?? 0));
  const resting = restingFrom(ex);
  return {
    weight,
    ...(stash > weight ? { preDeloadWeight: stash } : {}),
    ...(resting && full > stash
      ? {
          lowered: {
            ...resting,
            exerciseId: to.exerciseId,
            from: full,
            target: to.reps,
          },
        }
      : {}),
  };
}

/** The stand-in's weights as Train's Replace sends them: the server gives
 *  the lift the plan's own as the slot had it, stashed or climbed back to
 *  (`replaceExercise` in `functions/lib/programCommands.js`). */
export function replacementLoads(loads: Loads): {
  replacementWeight: number;
  replacementPlanWeight?: number;
} {
  const plan = loads.lowered?.from ?? loads.preDeloadWeight;
  return {
    replacementWeight: loads.weight,
    ...(plan !== undefined ? { replacementPlanWeight: plan } : {}),
  };
}
