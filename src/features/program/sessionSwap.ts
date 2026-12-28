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
import {
  loweredTo,
  normalizeExercise,
  type ProgramExercise,
} from "./programTypes";
import { isStepOf, steppedReps, UNASSISTED_PULL_IDS } from "./bodyweightSteps";
import { repUnitForExerciseId } from "./repUnits";
import { scaleLoadForReps } from "./represcribe";
import {
  MIN_BODYWEIGHT_REPS,
  LOWERING_ONLY_ID,
  stopsAtThreeSets,
  takesBodyweightFloor,
} from "./roleTable";
import { fullLoadOf, planWeightOf, restingFrom } from "./fullLoad";
import { nextOnTheWayBack } from "./easedBack";
import { standInLoads } from "./standInLoads";
import {
  weightAfterExerciseSwap,
  type StartingLoadContext,
} from "./startingLoads";

/** An exercise swapped in for today, by its place in the session, and what
 *  Finish decided: kept in the plan, not kept, or not asked yet. */
export interface SessionSwap {
  index: number;
  keep?: boolean;
  /** Asked after three sessions running whether to change the plan, or once
   *  since then settled by that answer: "Keep my plan" (`swapRuns.ts`). */
  planKept?: true;
  /** Made on another gym's kit (a temporary gym, `useTemporaryEquipment`):
   *  it says what that gym had, so it is not counted towards the three. */
  otherKit?: true;
}

/**
 * The exercise done in `planned`'s place today: the planned sets and reps
 * (a hold's 30 seconds or 10 reps where the unit changes, as Train's swap
 * gives, while honouring the lift's safety floors: 8 reps on unloaded easy
 * bodyweight, 3 sets max on a floor deadlift and the lowering-only pull-up,
 * and that pull-up's own reps, matching `replaceExercise`),
 * the weight the new movement was last lifted at, or else a start for it
 * from the planned lift's (`weightAfterExerciseSwap`), and none of the
 * planned lift's history. In a slot the plan has made lighter it is as much
 * lighter too, with its own full weight kept behind it (`standInLoads`).
 * Where its own last session was a lighter one, that full weight is the one
 * the session kept behind it (`fullLoadOf`), never the lighter one lifted.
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
    lastSets?: Parameters<typeof fullLoadOf>[0];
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
  // The lowering-only pull-up has its own few, whatever it stands in for.
  const planned =
    replacementId === LOWERING_ONLY_ID
      ? {
          ...withReps(slot, steppedReps(slot, replacementId)),
          repUnit: undefined,
          progressionType: "double" as const,
        }
      : isStepOf(slot.exerciseId, replacementId)
        ? withReps(slot, steppedReps(slot, replacementId))
        : slot;
  const repUnit = repUnitForExerciseId(replacementId);
  const unit = from.unit ?? from.loadContext?.unit ?? "kg";
  const unitChanged =
    (planned.repUnit === "seconds") !== (repUnit === "seconds");
  const seeded = weightAfterExerciseSwap(
    { ...planned, weight: planWeightOf(planned) },
    replacementId,
    from.loadContext,
    unit
  );
  const last = from.lastSets?.length ? fullLoadOf(from.lastSets) : null;
  const lastWeight = last?.weight ?? from.lastWeight ?? 0;
  const preliminaryWeight = lastWeight > 0 ? lastWeight : seeded.weight;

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
  const sets = stopsAtThreeSets(replacementId)
    ? Math.min(planned.sets, 3)
    : planned.sets;
  const baseSets =
    planned.baseSets !== undefined
      ? stopsAtThreeSets(replacementId)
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
  const atSlotReps = (load: { weight: number; reps: number }) =>
    load.weight > 0 &&
    repUnit !== "seconds" &&
    !isBodyweightExerciseId(replacementId)
      ? scaleLoadForReps(
          load.weight,
          load.reps,
          unitChanged ? reps : (baseReps ?? reps),
          unit,
          { exerciseId: replacementId, smallPlates: from.smallPlates }
        ) || load.weight
      : load.weight;
  const back = last?.climbing;
  const way = restingFrom(planned);
  const full =
    lastWeight > 0 ? (last ? atSlotReps(last) : lastWeight) : seeded.weight;
  // On its way back up it goes on from the last session as the slot's own
  // lift would (`nextOnTheWayBack`), or holds what was lifted where that fell
  // short. In a slot lifted since its rest,
  // one last done at its own weight is back at it already.
  const climb = back
    ? {
        weight: back.missed
          ? atSlotReps(back)
          : nextOnTheWayBack(
              way ? loweredTo(way, full) : { from: full },
              atSlotReps(back),
              true,
              replacementId,
              from.smallPlates === true,
              unit
            ),
        missed: back.missed,
      }
    : lastWeight > 0 && way?.lifted
      ? { weight: full, missed: false }
      : undefined;
  return normalizeExercise({
    name: getExerciseById(replacementId)?.name ?? replacementId,
    exerciseId: replacementId,
    instanceId: planned.instanceId,
    sets,
    reps,
    ...standInLoads(
      planned,
      {
        exerciseId: replacementId,
        reps,
        movementCategory: seeded.movementCategory,
      },
      full,
      from.smallPlates === true,
      unit,
      climb
    ),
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
 * (a shortened session's are the session's alone, and a floor deadlift and
 * a lowering-only pull-up never take more than three sets).
 *
 * A step of the same push-up or pull-up (H5) keeps the way back the slot had
 * (`swappedFrom`): knee push-ups in the place of a floor plan's push-ups are
 * still there for the bench press a gym brings back. Not a full pull-up: it
 * is what they have worked up to, and a gym's pulldown is no step on.
 */
export function keptSwap(
  planned: ProgramExercise,
  ranToday: ProgramExercise
): ProgramExercise {
  const threeSets = stopsAtThreeSets(ranToday.exerciseId);
  const back =
    planned.swappedFrom &&
    planned.swappedFrom.exerciseId !== ranToday.exerciseId &&
    isStepOf(planned.exerciseId, ranToday.exerciseId) &&
    !UNASSISTED_PULL_IDS.has(ranToday.exerciseId)
      ? planned.swappedFrom
      : undefined;
  return normalizeExercise({
    ...ranToday,
    instanceId: planned.instanceId,
    sets: threeSets ? Math.min(planned.sets, 3) : planned.sets,
    ...(planned.baseSets !== undefined
      ? {
          baseSets: threeSets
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
    ...(back ? { swappedFrom: back } : {}),
  });
}
