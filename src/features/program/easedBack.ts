/**
 * A lift brought down to climb back: "Ease back in" after a break
 * (`easeBackIn`), and the leg lifts after a marathon or longer
 * (`legBackIn`). Its own file because the week after a race (`afterRace.ts`)
 * and the engine, which reads that week, both need it.
 */
import type { LiftUnit } from "@/lib/liftLoad";
import { loadsTheLegs } from "./easierToday";
import { EASE_BACK_SHARE } from "./liftLayoff";
import {
  climbsInReps,
  lighterBy,
  loadGridFor,
  lowerWithinKit,
} from "./loadSteps";
import { loweringOf, type ProgramExercise } from "./programTypes";
import { HOLD_STEP_SECONDS, MIN_HOLD_SECONDS } from "./repUnits";

/** A lift `share` lighter on its own steps, with the weight it came down
 *  from to climb back to (`lowered`). What `easeBackIn` does to each lift. */
export function easedBack(
  ex: ProgramExercise,
  share: number,
  smallPlates: boolean,
  unit: LiftUnit
): ProgramExercise {
  if (climbsInReps(ex.exerciseId, ex.weight)) {
    const timed = ex.repUnit === "seconds";
    const step = timed ? HOLD_STEP_SECONDS : 1;
    const floor = Math.min(timed ? MIN_HOLD_SECONDS : 4, ex.reps);
    const cut = Math.max(step, Math.round((ex.reps * share) / step) * step);
    return { ...ex, reps: Math.max(floor, ex.reps - cut) };
  }
  if (!(ex.weight > 0)) return ex;
  // A loaded lift with nothing lighter to go to keeps its weight, and a
  // barbell lift goes no lower than the bar; a bodyweight lift's load comes
  // down to none, the body alone (Pgm8 L6). All three are `lowerWithinKit`.
  const grid = loadGridFor(ex.exerciseId, smallPlates, unit);
  const lower = (from: number) =>
    lowerWithinKit(ex.exerciseId, from, lighterBy(grid, from, share), unit);
  const climbing = loweringOf(ex);
  const { stretched: _line, ...lift } = ex;
  // Race week's legs are lighter for the week already, with the weight
  // they go back to stashed: that weight comes down instead.
  const stash = ex.preDeloadWeight;
  if (typeof stash === "number" && stash > ex.weight) {
    const back = lower(stash);
    if (back === null) return ex;
    return {
      ...lift,
      preDeloadWeight: Math.max(back, ex.weight),
      lowered: {
        exerciseId: ex.exerciseId,
        from: Math.max(stash, climbing?.unit === "kg" ? climbing.from : stash),
        unit: "kg",
        target: ex.reps,
        shown: true,
      },
    };
  }
  const weight = lower(ex.weight);
  if (weight === null) return ex;
  return {
    ...lift,
    weight,
    lowered: {
      exerciseId: ex.exerciseId,
      from: Math.max(
        ex.weight,
        climbing?.unit === "kg" ? climbing.from : ex.weight
      ),
      unit: "kg",
      target: ex.reps,
      shown: true,
    },
  };
}

/**
 * A loaded leg lift where the second week after a marathon or longer starts
 * it: as much lighter as "Ease back in" makes one after a break
 * (`EASE_BACK_SHARE`). A lift already climbing back is taken from where it
 * is climbing to, so it is never a step off a step, and one lower than that
 * stays where it is. The days of the first week past the legs' days start
 * at the same weight (`withLegsAStepBack`).
 */
export function legBackIn(
  ex: ProgramExercise,
  smallPlates: boolean,
  unit: LiftUnit
): ProgramExercise {
  if (!loadsTheLegs(ex) || !(ex.weight > 0)) return ex;
  const climbing = loweringOf(ex);
  const { lowered: _climb, ...full } = ex;
  const eased = easedBack(
    climbing?.unit === "kg" ? { ...full, weight: climbing.from } : ex,
    EASE_BACK_SHARE,
    smallPlates,
    unit
  );
  return climbing && eased.weight >= ex.weight ? ex : eased;
}
