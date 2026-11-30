import { isBodyweightExerciseId } from "@/lib/exercises";
import { loweringOf, type LoweredBy } from "./programTypes";
import { followedWeight, sameWeight } from "./sessionSets";

/**
 * Where each set row of a new session starts (Lift4): from what that set did
 * last time, so a top set, its back-offs and a lighter last set stay as
 * lifted. A set lifted at the weight the plan followed starts from the plan
 * instead, since that is where the plan's climb or step lands. Warm-ups keep
 * their ramp, and a row with no set last time starts from the plan.
 *
 * `last` is last time's counted sets in order (`lastSetsByExercise`), the
 * sets Train's "Last:" line lists. A plan with no weight yet (an
 * uncalibrated lift, or a bodyweight one) takes each set's weight from last
 * time, and a set with none from last time's first, as it always has. A
 * bodyweight lift the plan lowered to none itself, from the lightest plate
 * on the belt (Pgm8 L6), has a weight, none: it starts from the plan as any
 * lowered weight does, or last time's plate would undo the drop.
 */
/** Weights closer than this are one weight (`sameWeight`'s tolerance). */
const WEIGHT_EPSILON = 0.01;

export function startingSetRows<
  T extends { type?: string; weight: number; reps: number },
>(
  rows: readonly T[],
  plan: {
    weight: number;
    reps: number;
    exerciseId?: string;
    lowered?: LoweredBy;
  },
  last: readonly { weight: number; reps: number }[] | undefined
): T[] {
  if (!last?.length) return [...rows];
  const followed = followedWeight(last);
  const droppedToNone =
    plan.exerciseId !== undefined &&
    isBodyweightExerciseId(plan.exerciseId) &&
    loweringOf({ exerciseId: plan.exerciseId, lowered: plan.lowered })?.unit ===
      "kg";
  const noWeightYet = plan.weight === 0 && !droppedToNone;
  let ordinal = 0;
  return rows.map((row) => {
    if (row.type === "warmup") return row;
    const own = last[ordinal++];
    if (noWeightYet) {
      const prior = own ?? last[0];
      return { ...row, weight: prior.weight, reps: row.reps || prior.reps };
    }
    const prior = own;
    if (!prior) return row;
    if (followed !== null && sameWeight(prior.weight, followed)) return row;
    // A plan lighter than last time's working weight came down on purpose:
    // two misses, Ease back in, race week, Easier today. A set heavier than
    // it starts from the plan too. Kept as lifted, last time's top set or
    // back-off came back in every lighter session, after a warm-up built
    // for the lighter weight: after two misses at 65 kg the plan lowered the
    // press to 57.5 and its second set still started at 60 (engine audit,
    // 30 November 2026, S1).
    if (
      followed !== null &&
      plan.weight < followed - WEIGHT_EPSILON &&
      prior.weight > plan.weight + WEIGHT_EPSILON
    )
      return row;
    return { ...row, weight: prior.weight, reps: prior.reps };
  });
}
