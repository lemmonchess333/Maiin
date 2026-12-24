/**
 * "Swap for today" in a session (Lift4 (11)): another exercise in a planned
 * lift's place, for this session, and the one question Finish asks about
 * it: keep it in the plan, or not.
 *
 * The swapped exercise keeps the slot (its `instanceId`), so the session's
 * sets stay lined up with the plan's lifts. Its sets say nothing about the
 * lift it stood in for, so a swap Finish doesn't keep leaves that lift as
 * it was; a kept one takes the lift's place, with today's sets as its first
 * session (`applySessionProgression`). A swap a person keeps is their
 * choice, so it is not marked as an equipment or injury swap
 * (`swappedFrom`), and lifting a limitation never undoes it.
 */
import { getExerciseById, isBodyweightExerciseId } from "@/lib/exercises";
import type { LiftUnit } from "@/lib/liftLoad";
import { normalizeExercise, type ProgramExercise } from "./programTypes";
import { isStepOf, steppedReps } from "./bodyweightSteps";
import { repUnitForExerciseId } from "./repUnits";
import { scaleLoadForReps } from "./represcribe";
import {
  MIN_BODYWEIGHT_REPS,
  isFloorDeadlift,
  takesBodyweightFloor,
} from "./roleTable";
import { followedWeight, sameWeight } from "./sessionSets";
import {
  weightAfterExerciseSwap,
  type StartingLoadContext,
} from "./startingLoads";

/** An exercise swapped in for today, by its place in the session, and what
 *  Finish decided: kept in the plan, not kept, or not asked yet. */
export interface SessionSwap {
  index: number;
  keep?: boolean;
}

/**
 * The exercise done in `planned`'s place today: the planned sets and reps
 * (a hold's 30 seconds or 10 reps where the unit changes, as Train's swap
 * gives, while honouring the lift's safety floors: 8 reps on unloaded easy
 * bodyweight and 3 sets max on floor deadlifts, matching `replaceExercise`),
 * the weight the new movement was last lifted at, or else a start for it
 * from the planned lift's (`weightAfterExerciseSwap`), and none of the
 * planned lift's history.
 */
export function swappedForToday(
  slot: ProgramExercise,
  replacementId: string,
  from: {
    lastWeight?: number;
    /** The new exercise's last session's counted sets: its weight is moved
     *  to the slot's reps from them, as Add exercise and
     *  Train's Replace move it. Taken as it was, a deadlift last done 3 x 5
     *  at 105 kg started a Romanian deadlift's 3 x 8 at 105 (engine audit,
     *  30 November 2026, S2). */
    lastSets?: readonly { weight: number; reps: number }[];
    loadContext?: StartingLoadContext;
    /** The lifter's kit (Lift18), whose steps the weight lands on. The
     *  load context carries it only with a body weight known, so an lb
     *  lifter with none came back on kg steps (audit H18). */
    unit?: LiftUnit;
    /** The plan's small plates (`settings.smallPlates`). */
    smallPlates?: boolean;
  } = {}
): ProgramExercise {
  // A step of the same push-up or pull-up starts at the bottom of the slot's
  // range (H5): knee push-ups climbed to 12 don't ask a first full set for 12.
  const planned = isStepOf(slot.exerciseId, replacementId)
    ? withReps(slot, steppedReps(slot, replacementId))
    : slot;
  const repUnit = repUnitForExerciseId(replacementId);
  const unit = from.unit ?? from.loadContext?.unit ?? "kg";
  const unitChanged =
    (planned.repUnit === "seconds") !== (repUnit === "seconds");
  const seeded = weightAfterExerciseSwap(
    planned,
    replacementId,
    from.loadContext,
    unit
  );
  const preliminaryWeight =
    from.lastWeight !== undefined && from.lastWeight > 0
      ? from.lastWeight
      : seeded.weight;

  let reps = unitChanged ? (repUnit === "seconds" ? 30 : 10) : planned.reps;
  if (
    repUnit !== "seconds" &&
    takesBodyweightFloor({
      exerciseId: replacementId,
      weight: preliminaryWeight,
      repUnit,
    }) &&
    reps < MIN_BODYWEIGHT_REPS
  ) {
    reps = MIN_BODYWEIGHT_REPS;
  }
  const repShift = unitChanged ? 0 : Math.max(0, reps - planned.reps);
  const baseReps = unitChanged
    ? reps
    : planned.baseReps !== undefined
      ? Math.max(planned.baseReps, reps)
      : undefined;
  const repRangeMax =
    !unitChanged && planned.repRangeMax !== undefined
      ? planned.repRangeMax + repShift
      : undefined;
  const sets = isFloorDeadlift(replacementId)
    ? Math.min(planned.sets, 3)
    : planned.sets;
  const baseSets =
    planned.baseSets !== undefined
      ? isFloorDeadlift(replacementId)
        ? Math.min(planned.baseSets, 3)
        : planned.baseSets
      : undefined;

  // At the slot's reps, from the fewest reps done at the weight followed,
  // as `lastLoadFor` reads it; never more load; on the new lift's own kit
  // and never under the bar, as every other load moved to new reps is
  // (audit H18). A hold's slot takes reps from a lift in reps, so its last
  // weight is moved from its own last reps to those: kept as it was, a
  // deadlift last done 140 kg x 5 came in at 140 kg x 10. Not for a
  // bodyweight lift or a hold, whose last weight stands as it was.
  const followed = from.lastSets?.length ? followedWeight(from.lastSets) : null;
  const moved =
    followed !== null &&
    followed > 0 &&
    repUnit !== "seconds" &&
    !isBodyweightExerciseId(replacementId)
      ? scaleLoadForReps(
          followed,
          Math.min(
            ...from
              .lastSets!.filter((set) => sameWeight(set.weight, followed))
              .map((set) => set.reps)
          ),
          unitChanged ? reps : (baseReps ?? reps),
          unit,
          { exerciseId: replacementId, smallPlates: from.smallPlates }
        )
      : null;
  return normalizeExercise({
    name: getExerciseById(replacementId)?.name ?? replacementId,
    exerciseId: replacementId,
    instanceId: planned.instanceId,
    sets,
    reps,
    weight:
      (moved !== null && moved > 0 ? moved : null) ??
      (from.lastWeight !== undefined && from.lastWeight > 0
        ? from.lastWeight
        : seeded.weight),
    movementCategory: seeded.movementCategory,
    baseReps,
    progressionType: planned.progressionType,
    ...(repRangeMax !== undefined ? { repRangeMax } : {}),
    ...(repUnit !== undefined ? { repUnit } : {}),
    ...(baseSets !== undefined ? { baseSets } : {}),
    ...(planned.restSeconds !== undefined
      ? { restSeconds: planned.restSeconds }
      : {}),
    ...(planned.isAccessory !== undefined
      ? { isAccessory: planned.isAccessory }
      : {}),
  });
}

/** A slot asked for other reps, with a range or none. */
function withReps(
  slot: ProgramExercise,
  { reps, repRangeMax }: { reps: number; repRangeMax?: number }
): ProgramExercise {
  const { repRangeMax: _old, ...rest } = slot;
  return {
    ...rest,
    reps,
    baseReps: reps,
    ...(repRangeMax !== undefined ? { repRangeMax } : {}),
  };
}

/**
 * The lift a kept swap leaves in the plan, before today's sets move it: the
 * exercise done today, in the planned lift's slot and at the plan's sets
 * (a shortened session's are the session's alone, and a floor deadlift
 * never takes more than three sets).
 */
export function keptSwap(
  planned: ProgramExercise,
  ranToday: ProgramExercise
): ProgramExercise {
  const floorDeadlift = isFloorDeadlift(ranToday.exerciseId);
  return normalizeExercise({
    ...ranToday,
    instanceId: planned.instanceId,
    sets: floorDeadlift ? Math.min(planned.sets, 3) : planned.sets,
    ...(planned.baseSets !== undefined
      ? {
          baseSets: floorDeadlift
            ? Math.min(planned.baseSets, 3)
            : planned.baseSets,
        }
      : {}),
    lastSuccessfulWeight: ranToday.weight,
    lastAttemptedWeight: ranToday.weight,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
  });
}
