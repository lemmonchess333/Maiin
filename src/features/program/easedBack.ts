/**
 * A lift brought down to climb back: "Ease back in" after a break
 * (`easeBackIn`), and the leg lifts after a marathon or longer
 * (`legBackIn`). Its own file because the week after a race (`afterRace.ts`)
 * and the engine, which reads that week, both need it.
 */
import { isBodyweightExerciseId } from "@/lib/exercises";
import type { LiftUnit } from "@/lib/liftLoad";
import { loadsTheLegs } from "./easierToday";
import { EASE_BACK_SHARE } from "./liftLayoff";
import {
  AUTOMATIC_STEP_SHARE,
  climbsInReps,
  lighterBy,
  loadGridFor,
  lowerWithinKit,
} from "./loadSteps";
import { restingFrom, restingSince } from "./fullLoad";
import {
  loweringOf,
  weightAtRace,
  type LoweredBy,
  type ProgramExercise,
} from "./programTypes";
import { HOLD_STEP_SECONDS, MIN_HOLD_SECONDS } from "./repUnits";

/**
 * A lift `share` lighter on its own steps, with the weight to climb back to
 * (`lowered`). What `easeBackIn` does to each lift.
 *
 * The step is off the weight the lift was at, not the one it was climbing
 * to: a squat two misses had taken from 105 kg to 95 came back at 95 after a
 * marathon, no lighter than before it. A lift a race already brought down
 * and not lifted since (`rested`) is `share` under where it climbs to and no
 * lower, and so is one eased after a break when a race follows, so it is
 * never a step off a step. One still climbing back from a race when the next
 * comes takes the same step from its own weight, not from part of the way up.
 *
 * A lift already on its way back when a race brings it down, from two misses or
 * a break, keeps the weight the race found it at too (`atRace`): that is the
 * weight the race's light weeks cost it. With only the older one, a deadlift
 * two misses had at 88.75 kg was past it two sessions after a marathon, on
 * its way to 98.75 by halves (25 December 2026).
 */
export function easedBack(
  ex: ProgramExercise,
  share: number,
  smallPlates: boolean,
  unit: LiftUnit,
  why: "race" | "break"
): ProgramExercise {
  // A lighter week's lift comes down from the weight it goes back to.
  const own = Math.max(ex.weight, ex.preDeloadWeight ?? 0);
  const lowering = loweringOf(ex);
  const climbing = lowering?.unit === "kg" ? lowering : undefined;
  const resting = restingSince(ex);
  // One still on its way back from the last race when another follows is a
  // share under its own weight too, and never above what it is lifted at.
  const already =
    resting?.rested === "race" ||
    (why === "race" && restingFrom(ex)?.rested === "race") ||
    (resting?.rested === "break" && why === "race");
  if (!already && climbsInReps(ex.exerciseId, own)) {
    const timed = ex.repUnit === "seconds";
    const step = timed ? HOLD_STEP_SECONDS : 1;
    const floor = Math.min(timed ? MIN_HOLD_SECONDS : 4, ex.reps);
    const cut = Math.max(step, Math.round((ex.reps * share) / step) * step);
    return { ...ex, reps: Math.max(floor, ex.reps - cut) };
  }
  if (!already && !(own > 0)) return ex;
  // A loaded lift with nothing lighter to go to keeps its weight, and a
  // barbell lift goes no lower than the bar; a bodyweight lift's load comes
  // down to none, the body alone (Pgm8 L6). All three are `lowerWithinKit`.
  const grid = loadGridFor(ex.exerciseId, smallPlates, unit);
  const lower = (from: number) =>
    lowerWithinKit(ex.exerciseId, from, lighterBy(grid, from, share), unit);
  // What the last race found it at, for one still on its way back from it.
  const raced =
    climbing?.rested === "race"
      ? Math.max(own, weightAtRace(climbing))
      : undefined;
  const full = already ? (raced ?? climbing!.from) : own;
  const to = already ? Math.min(own, lower(full) ?? full) : lower(own);
  if (to === null || (already && to >= own)) return ex;
  const { stretched: _line, preDeloadWeight: _stash, ...lift } = ex;
  const from = Math.max(own, climbing?.from ?? own);
  const rested = already ? climbing!.rested : why;
  return {
    ...lift,
    weight: Math.min(ex.weight, to),
    ...(ex.weight < to ? { preDeloadWeight: to } : {}),
    lowered: {
      exerciseId: ex.exerciseId,
      from,
      unit: "kg",
      target: ex.reps,
      shown: true,
      rested,
      ...(rested === "race" && full < from ? { atRace: full } : {}),
    },
  };
}

/**
 * A loaded leg lift where the weeks after a marathon or longer start it: as
 * much lighter as "Ease back in" makes one after a break (`EASE_BACK_SHARE`),
 * from the weight it was at before the race. One rule for the second week
 * (`legsBackIn`) and for the days of the first past the legs' own
 * (`withLegsAStepBack`).
 */
export function legBackIn(
  ex: ProgramExercise,
  smallPlates: boolean,
  unit: LiftUnit
): ProgramExercise {
  return loadsTheLegs(ex) && ex.weight > 0
    ? easedBack(ex, EASE_BACK_SHARE, smallPlates, unit, "race")
    : ex;
}

/**
 * The next weight on a lowered lift's way back, after a session lifted at
 * `at`. A break's and two misses' go a step a session. A race's closes half
 * of what is left where the session made every rep, by at least a step: a
 * week of light legs is not weeks off, and a step a session, on a lift done
 * once a week, had a marathon runner's squat back in six weeks and their
 * deadlift in nearly eight (25 December 2026). Halving is a Tropos heuristic.
 * It goes as far as the weight the race found the lift at (`atRace`): what two
 * misses or a break had taken off before the race still goes a step a session.
 *
 * No race's own step back needs more than the largest step the plan takes on
 * its own (`AUTOMATIC_STEP_SHARE`), so a bigger gap is one the person made by
 * lifting much less than the plan asked, and is closed no faster than that.
 */
export function nextOnTheWayBack(
  way: Pick<LoweredBy, "from" | "rested" | "atRace">,
  at: number,
  everyRep: boolean,
  exerciseId: string,
  smallPlates: boolean,
  unit: LiftUnit
): number {
  const grid = loadGridFor(exerciseId, smallPlates, unit);
  const step = grid.above(at);
  const raced = weightAtRace(way);
  if (way.rested !== "race" || !everyRep || at >= raced)
    return Math.min(way.from, step);
  const half = (at + raced) / 2;
  const under = grid.nearest(half);
  const over = grid.above(under);
  // Halfway between two weights goes to the heavier, so 110 kg on its way to
  // 122.5 goes to 117.5 and is there in three sessions.
  let to = over - half <= half - under + 1e-3 ? over : under;
  // What is left on a belt is a share of the belt, not of what is moved.
  if (at > 0 && !isBodyweightExerciseId(exerciseId))
    while (to > step && to > at * (1 + AUTOMATIC_STEP_SHARE) + 1e-3)
      to = grid.below(to);
  // One moved with its lift to new reps can fall between two weights.
  while (to > step && to > raced + 1e-3) to = grid.below(to);
  return Math.min(way.from, Math.max(step, to));
}
