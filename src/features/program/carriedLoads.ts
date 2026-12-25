/**
 * A new plan's lifts started from where the person left them (TrainWk1
 * step 6). Stop lifting takes the plan's lift days and the weights in them
 * off the plan, and Add lifting builds a plan again; the saved workouts,
 * outside the plan, still say what each lift was last done with. Without
 * this a lifter who stopped and came back started their squat at a first
 * guess from their body weight.
 *
 * A lift done before starts at the weight its last session followed (the
 * weight most of its sets were lifted at, `followedWeight`), moved to the
 * new plan's reps by `scaleLoadForReps`, which never adds load: more reps
 * than last time take less, fewer keep the weight. A lift not done before
 * keeps the plan's first weight, and so do a bodyweight lift, which starts
 * from last time in the session itself (`startingSetRows`), and one timed
 * in seconds.
 *
 * Since the owner's call of 29 November 2026 it is the rule for every first
 * weight, not only Add lifting's: a plan built, reset or rebuilt seeds a
 * lift it has no history for from the person's saved sets before the
 * profile's guess (`seedStartingLoads`' `fromSets`), and both Adds start an
 * exercise from them (`addedLiftWeight`). A plan's first weights had been
 * 41 to 73% of what the person's own sessions showed. A week rebuilt from
 * the plan the person has, as a change of lift days rebuilds it, starts a
 * lift that plan held at the plan's own weight before the saved sets
 * (`planLoadFor`, engine audit of 30 November 2026): its last session can
 * be one the plan made light on purpose.
 */
import { isBodyweightExerciseId } from "@/lib/exercises";
import type { LiftUnit } from "@/lib/liftLoad";
import { fullLoadOf, restingFrom } from "./fullLoad";
import type { LastSet } from "./lastSets";
import {
  loweredTo,
  loweringOf,
  type ProgramExercise,
  type WorkoutDay,
} from "./programTypes";
import { loadGridFor } from "./loadSteps";
import { repUnitForExerciseId } from "./repUnits";
import { scaleLoadForReps } from "./represcribe";
import { addedExerciseWeight, type StartingLoadContext } from "./startingLoads";

/** Each exercise's sets in its last session (`lastSetsByExercise`). */
export type LastSetsMap = ReadonlyMap<string, readonly LastSet[]>;

/**
 * The weight a lift starts at from its last session, for `reps`: the weight
 * most of its sets were lifted at (`followedWeight`), moved from the fewest
 * reps done at it to `reps` by `scaleLoadForReps`, which never adds load,
 * onto the lift's own kit and never under the bar (`lighterOnTheKit`).
 * A session the plan had lighter stands for the lift's own weight, behind
 * the one lifted (`fullLoadOf`).
 * Null for a lift with no last session, a bodyweight lift (which starts
 * from last time in the session itself, `startingSetRows`) and one timed in
 * seconds.
 */
export function lastLoadFor(
  exercise: Pick<ProgramExercise, "exerciseId" | "repUnit">,
  reps: number,
  lastSets: LastSetsMap,
  /** The plan's kit (`settings.loadUnit`), for the step a weight rounds to. */
  unit: LiftUnit = "kg"
): number | null {
  if (exercise.repUnit === "seconds") return null;
  if (isBodyweightExerciseId(exercise.exerciseId)) return null;
  const sets = lastSets.get(exercise.exerciseId);
  if (!sets?.length) return null;
  // From the fewest reps done at that weight: the load it says they can lift
  // for the plan's reps is the lighter reading.
  const last = fullLoadOf(
    sets.map(({ weightKg, ...set }) => ({ ...set, weight: weightKg }))
  );
  if (last === null || last.weight <= 0) return null;
  // On the way back to it and short of the reps: what was lifted is what
  // they can lift.
  const from = last.climbing?.missed ? last.climbing : last;
  const weight = scaleLoadForReps(from.weight, from.reps, reps, unit, {
    exerciseId: exercise.exerciseId,
  });
  return weight > 0 ? weight : null;
}

/**
 * The weight a lift starts at in a week rebuilt from the plan it replaces:
 * the old plan's own number for it, moved to `reps` by `scaleLoadForReps`,
 * the lightest where it held the lift in more than one slot. A change of
 * lift days builds new slots, which carry nothing from the old ones but by
 * position; without this the new slot took the last session's weight, and
 * a session the plan made light on purpose (race week's half weight,
 * Easier today) became the plan's weight for good, or, with no saved sets
 * read, the profile's first guess did (engine audit, 30 November 2026). The
 * plan's own weight is what its sessions earned, and race week's stash
 * (`preDeloadWeight`) is the weight it goes back to. Null for a lift the old
 * plan never loaded or never saw done, a bodyweight lift and one timed in
 * seconds: the person's saved sets come next (`lastLoadFor`).
 */
export function planLoadFor(
  exercise: Pick<ProgramExercise, "exerciseId" | "repUnit">,
  reps: number,
  workouts: readonly WorkoutDay[] | undefined,
  /** The plan's kit (`settings.loadUnit`), for the step a weight rounds to. */
  unit: LiftUnit = "kg"
): number | null {
  return planSlotFor(exercise, reps, workouts, unit)?.weight ?? null;
}

/** The same for a lift still climbing back from a race or a break in the plan
 *  it replaces, null for any other: a plan started over reads the rest from
 *  the person's last sessions, which name the weight a climb ends at. */
export function climbingLoadFor(
  exercise: Pick<ProgramExercise, "exerciseId" | "repUnit">,
  reps: number,
  workouts: readonly WorkoutDay[] | undefined,
  unit: LiftUnit = "kg"
): number | null {
  const climbing = workouts?.map((day) => ({
    ...day,
    exercises: day.exercises.filter((ex) => !!restingFrom(ex)),
  }));
  return planLoadFor(exercise, reps, climbing, unit);
}

/** The old plan's slot a lift built again reads its weight from, and that
 *  weight at the new reps (`planLoadFor`). */
function planSlotFor(
  exercise: Pick<ProgramExercise, "exerciseId" | "repUnit">,
  reps: number,
  workouts: readonly WorkoutDay[] | undefined,
  unit: LiftUnit
): { held: ProgramExercise; weight: number } | null {
  if (!workouts?.length || exercise.repUnit === "seconds") return null;
  if (isBodyweightExerciseId(exercise.exerciseId)) return null;
  let lightest: { held: ProgramExercise; weight: number } | null = null;
  for (const day of workouts)
    for (const held of day.exercises) {
      if (held.exerciseId !== exercise.exerciseId) continue;
      if (held.repUnit === "seconds") continue;
      // A lift the plan has made lighter holds the plan's own weight behind
      // it, sessions or none: days built a second time in the week after a
      // marathon read the lighter session just done instead.
      const done =
        held.preDeloadWeight !== undefined ||
        loweringOf(held) !== undefined ||
        (held.performanceHistory ?? []).some(
          (record) => (record.weight ?? 0) > 0
        );
      const weight = Math.max(held.weight ?? 0, held.preDeloadWeight ?? 0);
      if (!done || !(weight > 0)) continue;
      const atReps = scaleLoadForReps(
        weight,
        held.baseReps ?? held.reps,
        reps,
        unit,
        { exerciseId: exercise.exerciseId }
      );
      if (atReps > 0 && (lightest === null || atReps < lightest.weight))
        lightest = { held, weight: atReps };
    }
  return lightest;
}

/**
 * A lift built again (`planLoadFor`) with the weight the old plan had it
 * climbing back to, moved as far as its own weight was for its new reps, and
 * the lift's own sessions. Without the first, a change of lift days in the
 * weeks after a marathon took the lighter weight for the plan's, and brought
 * the leg lifts down again from there; without the second, days changed twice
 * read the last session's lighter weight instead of the plan's.
 */
export function withPlanClimb(
  exercise: ProgramExercise,
  workouts: readonly WorkoutDay[],
  smallPlates: boolean,
  unit: LiftUnit,
  /** Only the way back from a rest (`restingFrom`), not one from misses. */
  fromRest = false
): ProgramExercise {
  const reps = exercise.baseReps ?? exercise.reps;
  const held = planSlotFor(exercise, reps, workouts, unit)?.held;
  if (!held || (fromRest && !restingFrom(held))) return exercise;
  const known = exercise.performanceHistory?.length
    ? exercise
    : { ...exercise, performanceHistory: held.performanceHistory ?? [] };
  const climb = loweringOf(held);
  if (loweringOf(exercise) || climb?.unit !== "kg") return known;
  // Never past where it was: a slot can come back at another slot's weight,
  // heavier than this one's.
  const was = Math.max(held.weight, held.preDeloadWeight ?? 0);
  const from = Math.min(
    climb.from,
    loadGridFor(exercise.exerciseId, smallPlates, unit).nearest(
      (climb.from * exercise.weight) / was
    )
  );
  return from > exercise.weight
    ? {
        ...known,
        lowered: {
          ...loweredTo(climb, from),
          target: exercise.reps,
          shown: true,
        },
      }
    : known;
}

export function withLastLoads(
  workouts: readonly WorkoutDay[],
  /** Each exercise's sets in its last session (`lastSetsByExercise`). */
  lastSets: LastSetsMap,
  /** The plan's kit (`settings.loadUnit`), for the step a weight rounds to. */
  unit: LiftUnit = "kg"
): WorkoutDay[] {
  return workouts.map((day) => ({
    ...day,
    exercises: day.exercises.map((exercise) => {
      const weight = lastLoadFor(
        exercise,
        exercise.baseReps ?? exercise.reps,
        lastSets,
        unit
      );
      if (weight === null) return exercise;
      return {
        ...exercise,
        weight,
        lastSuccessfulWeight: weight,
        lastAttemptedWeight: weight,
      };
    }),
  }));
}

/** The reps every added lift starts at, on Train and in a session, before
 *  its role's numbers move its load to the role's reps (Lift5). */
export const ADDED_LIFT_REPS = 10;

/**
 * The first weight of an exercise added to a day, by Train's Add exercise
 * and by Add exercise in a session alike (owner, 29 November 2026): the
 * person's last session of it where they have one (`lastLoadFor`), else the
 * profile's first guess (`addedExerciseWeight`). Both then take the role's
 * numbers, which move the load from the reps an added lift starts at to the
 * role's, so the two Adds give one weight. They disagreed: Train's took the
 * profile's guess for a lift the person had just done (an incline bench at
 * 45 kg after 25 kg × 12), and a session's kept the weight as lifted.
 *
 * Last time's weight is read at the reps the role gives the lift (`reps`):
 * the role's move never adds load (`scaleLoadForReps`), so reading it at
 * 10 reps first left a squat last done 100 kg × 5 at 87.5 kg × 5 (engine
 * audit, 30 November 2026, S4). Up to 10 reps the role's move then holds
 * it; past them it is given as the same effort for 10 (`effortAtAddedReps`),
 * which the role's move takes back to it.
 */
export function addedLiftWeight(
  exerciseId: string,
  {
    lastSets,
    loadContext,
    reps = ADDED_LIFT_REPS,
    unit = loadContext?.unit ?? "kg",
  }: {
    lastSets?: LastSetsMap;
    loadContext?: StartingLoadContext;
    /** The reps the lift's role gives it (`addedLiftReps`). */
    reps?: number;
    /** The lifter's kit (Lift18). The load context carries it only with a
     *  body weight known, so an lb lifter with none had last time's weight
     *  read on kg steps (audit H18). */
    unit?: LiftUnit;
  }
): number {
  const repUnit = repUnitForExerciseId(exerciseId);
  const carried = lastSets
    ? lastLoadFor(
        { exerciseId, ...(repUnit !== undefined ? { repUnit } : {}) },
        reps,
        lastSets,
        unit
      )
    : null;
  return carried !== null
    ? effortAtAddedReps(carried, reps)
    : addedExerciseWeight(exerciseId, loadContext, repUnit);
}

/**
 * A weight for `reps` given as the same effort for the 10 reps an added
 * lift starts at, by the Epley form the role's move uses
 * (`scaleLoadForReps`), so that move brings it back to `reps` at this
 * weight. At 10 reps or fewer it is the weight itself: the move holds a
 * weight it takes to fewer reps.
 */
function effortAtAddedReps(weight: number, reps: number): number {
  if (!(reps > ADDED_LIFT_REPS)) return weight;
  return (weight * (1 + reps / 30)) / (1 + ADDED_LIFT_REPS / 30);
}

/**
 * An added exercise's first weight from its last session alone, at its
 * reps as `addedLiftWeight` and its role's numbers give it: read at those
 * reps, as the same effort for 10, and moved back by `scaleLoadForReps`.
 * For an exercise added in a session before last time was read: once it
 * is, the rows start where `addedLiftWeight` would have started them. Null
 * with no last session.
 */
export function addedLiftWeightFromSets(
  exercise: Pick<
    ProgramExercise,
    "exerciseId" | "repUnit" | "reps" | "baseReps"
  >,
  lastSets: LastSetsMap,
  unit: LiftUnit = "kg"
): number | null {
  const reps = exercise.baseReps ?? exercise.reps;
  const atReps = lastLoadFor(exercise, reps, lastSets, unit);
  if (atReps === null) return null;
  const moved = scaleLoadForReps(
    effortAtAddedReps(atReps, reps),
    ADDED_LIFT_REPS,
    reps,
    unit,
    { exerciseId: exercise.exerciseId }
  );
  return moved > 0 ? moved : null;
}
