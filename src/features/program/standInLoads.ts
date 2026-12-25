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
import { planWeightOf, restingFrom, type Loads } from "./fullLoad";
import { lighterBy, loadGridFor, lowerWithinKit } from "./loadSteps";
import {
  loweringOf,
  type LoweredBy,
  type ProgramExercise,
} from "./programTypes";

/** How a stand-in's own climb back stands after its last session: where the
 *  next one starts, and whether the last one missed its reps. */
export interface StandInClimb {
  weight: number;
  missed: boolean;
}

/** What a slot is climbing back to for a lift standing in: since a rest, or
 *  while the stand-in is on its way back itself. A slot down for misses
 *  says nothing of another lift. */
const climbOf = (
  ex: Pick<ProgramExercise, "exerciseId" | "weight" | "lowered">,
  climb: StandInClimb | undefined
): LoweredBy | undefined => {
  const lowering = loweringOf(ex);
  return (
    restingFrom(ex) ??
    (climb && lowering?.unit === "kg" && lowering.from > ex.weight
      ? { ...lowering, rested: "race" }
      : undefined)
  );
};

/**
 * The stand-in's weights: `full` is its own for the plan's (`planWeightOf`),
 * and it is as much lighter now as the lift it takes the place of was. A leg
 * lift is never heavier than the weeks after a marathon start it
 * (`legBackIn`), or the two rounded apart and the next week's came down.
 *
 * In a slot climbing back, a stand-in that has started its own climb goes on
 * with it (`climb`): the slot's lift only moves when it is lifted itself, so
 * one swapped every session held the stand-in where it began.
 */
export function standInLoads(
  ex: Pick<ProgramExercise, "exerciseId"> & Loads,
  to: Pick<ProgramExercise, "exerciseId" | "reps" | "movementCategory">,
  full: number,
  smallPlates: boolean,
  unit: LiftUnit,
  climb?: StandInClimb
): Loads {
  const resting = climbOf(ex, climb);
  const own = Math.max(planWeightOf(ex), resting?.from ?? 0);
  if (!(full > 0) || !(own > ex.weight))
    return { weight: climb?.missed ? Math.min(full, climb.weight) : full };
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
  const share = lighter(ex.weight);
  const down = (ex.preDeloadWeight ?? 0) > ex.weight;
  const weight =
    !climb || !resting || down
      ? share
      : Math.min(
          full,
          climb.missed ? climb.weight : Math.max(share, climb.weight)
        );
  const stash = down ? lighter(ex.preDeloadWeight ?? 0) : weight;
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
