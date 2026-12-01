/**
 * "Add exercise" in a session (Mob1 call 1): an exercise the person adds
 * while lifting, for this session only.
 *
 * It takes the numbers an exercise added on Train takes (Lift5 (b)): its
 * role's sets, reps and progression at the plan's goal and the lifter's
 * level, an isolation an isolation's and a compound a main lift's
 * (`withRoleNumbers`). Its first weight is Train's Add's too
 * (`addedLiftWeight`, owner 29 November 2026): the person's last session of
 * it where they have one, else the profile's first guess, moved to the
 * role's reps by its numbers. It had kept the weight as last lifted, so one
 * exercise added on Train and in a session started at two weights.
 *
 * It is saved with the session and never reaches the plan: it has a slot
 * of its own (`instanceId`) that no plan day holds, and no progression
 * baseline, so `applySessionProgression` finds nothing of the plan's to
 * move with its sets.
 */
import { getExerciseById } from "@/lib/exercises";
import {
  normalizeExercise,
  type Experience,
  type PrimaryGoal,
  type ProgramExercise,
} from "./programTypes";
import { repUnitForExerciseId } from "./repUnits";
import { withRoleNumbers } from "./represcribe";
import {
  ADDED_LIFT_REPS,
  addedLiftWeight,
  type LastSetsMap,
} from "./carriedLoads";
import type { StartingLoadContext } from "./startingLoads";
import type { LiftUnit } from "@/lib/liftLoad";

export interface AddedToday {
  /** A slot no plan day holds: the session's own. */
  instanceId: string;
  goal: PrimaryGoal | undefined;
  experience: Experience | undefined;
  /** The session's kit (`settings.loadUnit`, else the load context's, else
   *  kg) and small plates, which the weight lands on. */
  unit?: LiftUnit;
  smallPlates?: boolean;
  loadContext?: StartingLoadContext;
  /** Each lift's last session (`lastSetsByExercise`), once it is read. */
  lastSets?: LastSetsMap;
}

/** The exercise as the session runs it once it is added. */
export function exerciseAddedToday(
  exerciseId: string,
  added: AddedToday
): ProgramExercise {
  const repUnit = repUnitForExerciseId(exerciseId);
  const weight = addedLiftWeight(exerciseId, {
    ...(added.lastSets ? { lastSets: added.lastSets } : {}),
    ...(added.loadContext ? { loadContext: added.loadContext } : {}),
  });
  const exercise = normalizeExercise({
    name: getExerciseById(exerciseId)?.name ?? exerciseId,
    exerciseId,
    instanceId: added.instanceId,
    sets: 3,
    reps: repUnit === "seconds" ? 30 : ADDED_LIFT_REPS,
    weight,
    ...(repUnit !== undefined ? { repUnit } : {}),
  });
  // The role table works on a day; a day of its own gives the exercise
  // its role's numbers and nothing else's.
  const [day] = withRoleNumbers(
    [
      {
        dayName: "",
        dayType: "lift",
        exercises: [exercise],
        completed: false,
      },
    ],
    0,
    added.instanceId,
    added.goal ?? "general",
    added.experience,
    undefined,
    added.unit ?? added.loadContext?.unit ?? "kg",
    added.smallPlates === true
  );
  // The role table moves the load to its reps, as it moves Train's Add's.
  return day?.exercises[0] ?? exercise;
}
