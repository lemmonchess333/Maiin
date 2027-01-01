/**
 * The weight a lift is at in the plan's own weeks, behind one it was lighter
 * in: read off the plan, kept with a saved session, and read back from it.
 * Its own file because a saved workout holds it: anything more imported here
 * is loaded with every workout, and closes a circle through them.
 */
import { loweringOf, type ProgramExercise } from "./programTypes";
import { followedWeight, sameWeight } from "./sessionSets";

/** A lift down for a rest that no session has lifted since. */
export const restingSince = (
  ex: Pick<ProgramExercise, "exerciseId" | "lowered">
) => {
  const lowering = restingFrom(ex);
  return lowering?.lifted ? undefined : lowering;
};

export type Loads = Pick<
  ProgramExercise,
  "weight" | "preDeloadWeight" | "lowered"
>;

/** What a lift came down from for a rest, a race's or a break's, until it has
 *  climbed all the way back; not one down for misses: that one says what the
 *  person can lift. */
export const restingFrom = (
  ex: Pick<ProgramExercise, "exerciseId" | "lowered">
) => {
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
 * What a session asked for less than, on a lift the plan had lighter: saved
 * with the lift, so the next time it takes another's place its full weight
 * is this and not the lighter one just lifted. Read off the last session
 * alone, a leg press swapped in around a marathon took a share of a share
 * every time, from 127.5 kg to 2.5 (batch 4's own fault, 25 December 2026).
 */
export interface LighterThan {
  /** The lift's own weight, and the reps it was for. */
  weightKg: number;
  reps: number;
  /** The lift was climbing back to it, not down for the
   *  week or the day: a miss then says what the person can lift. */
  climbing?: true;
  /** The person took the session easier; the plan had the lift at its own
   *  weight. */
  easier?: true;
}

/** The full weight behind a lift as a session asked for it, or undefined
 *  where it asked for that. `planned` is the plan's own copy of the lift,
 *  which an easier session's is lighter than with nothing behind it. */
export function lighterThan(
  ex: Pick<ProgramExercise, "exerciseId" | "reps"> & Loads,
  planned?: Pick<ProgramExercise, "exerciseId"> & Loads
): LighterThan | undefined {
  const own = planWeightOf(ex);
  if (own > ex.weight)
    return {
      weightKg: own,
      reps: ex.reps,
      ...((ex.preDeloadWeight ?? 0) > ex.weight ? {} : { climbing: true }),
    };
  const full =
    planned?.exerciseId === ex.exerciseId ? planWeightOf(planned) : 0;
  return full > ex.weight
    ? { weightKg: full, reps: ex.reps, easier: true }
    : undefined;
}

/** Whether the plan held a lift under its own weight that session, so what
 *  was lifted says nothing of the person's strength: a race's weeks, a
 *  break's way back, a lighter week. Not a session they took easier, nor one
 *  they lifted at that weight or more anyway. */
export function heldLighter(
  weightKg: number,
  own: LighterThan | undefined
): boolean {
  return (
    !!own &&
    !own.easier &&
    weightKg < own.weightKg &&
    !sameWeight(weightKg, own.weightKg)
  );
}

/**
 * Whether a session had a lift lighter for that day alone, its plan's weight
 * kept with it: the leg lifts beside Sunday's long run
 * (`withLegsBesideCarried`). `planned` is the plan's own copy, which a
 * lighter week or a race's has down too.
 */
export const isLighterForTheDay = (
  ran: Loads | undefined,
  planned: Loads | undefined
): boolean =>
  !!ran &&
  (ran.preDeloadWeight ?? 0) > ran.weight &&
  !((planned?.preDeloadWeight ?? 0) > (planned?.weight ?? 0));

/** What a last session says a person lifts at the plan's own weight. */
export interface FullLoad {
  weight: number;
  reps: number;
  /** The session was on the way back to it, and what was lifted then. */
  climbing?: { weight: number; reps: number; missed: boolean };
}

/**
 * The weight a last session stands for, and the reps it is for: the weight
 * most of its sets were lifted at with the fewest reps done at it, or the
 * lift's own behind it where the plan had it lighter that day (a lighter
 * week, a race's weeks, an easier session). What was lifted then can only
 * say more: a lighter session can move a weight up, never down
 * (`applySessionProgression`). Null with no sets.
 */
export function fullLoadOf(
  sets: readonly {
    weight: number;
    reps: number;
    lighterThan?: LighterThan;
  }[]
): FullLoad | null {
  const weight = followedWeight(sets);
  if (weight === null) return null;
  const reps = Math.min(
    ...sets.filter((set) => sameWeight(set.weight, weight)).map((s) => s.reps)
  );
  const own = sets[0]?.lighterThan;
  if (!own || weight >= own.weightKg) return { weight, reps };
  return {
    weight: own.weightKg,
    reps: own.reps,
    ...(own.climbing
      ? { climbing: { weight, reps, missed: reps < own.reps } }
      : {}),
  };
}
