import type { ProgramExercise } from "@/features/program/programTypes";
import { isBodyweightExerciseId } from "@/lib/exercises";
import { formatKitLoad } from "@/features/program/loadSteps";
import type { LiftUnit } from "@/lib/liftLoad";

/** A set as the screens name the one that comes next, in the lifter's unit:
 *  "15 kg × 10", "+10 kg × 8" on a bodyweight lift with load added,
 *  "12 reps" with no load, "30 s" for a hold. */
export function nextSetLoad(
  set: { weight: number; reps: number; noReps?: boolean },
  exercise: Pick<ProgramExercise, "exerciseId" | "repUnit">,
  unit: LiftUnit
): string {
  // An emptied field is no count yet; a 0 typed is one (H5).
  if (set.reps === 0 && !set.noReps) return "";
  const count =
    exercise.repUnit === "seconds"
      ? `${set.reps} s`
      : set.weight > 0
        ? `${set.reps}`
        : `${set.reps} ${set.reps === 1 ? "rep" : "reps"}`;
  if (set.weight <= 0) return count;
  const added = isBodyweightExerciseId(exercise.exerciseId) ? "+" : "";
  return `${added}${formatKitLoad(set.weight, unit, exercise.exerciseId)} × ${count}`;
}
