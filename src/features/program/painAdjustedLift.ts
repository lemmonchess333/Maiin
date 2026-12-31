import type { LiftUnit } from "@/lib/liftLoad";
import { loadsTheLegs, easierWeight } from "./easierToday";
import { lighterBy, loadGridFor, lowerWithinKit } from "./loadSteps";
import type { ProgramExercise, RunPauseKind, WorkoutDay } from "./programTypes";

export type LegCaution = "sore" | "stopped";

export function legCaution(kind?: RunPauseKind): LegCaution | undefined {
  if (kind === "sore" || kind === "stopped") return kind;
  // The supported run/walk return is still a gradual return.
  return kind === "ladder" ? "sore" : undefined;
}

export function legWork(ex: ProgramExercise): boolean {
  return loadsTheLegs(ex) || ex.exerciseId.endsWith("calf-raise");
}

/**
 * The answer identifies pain on running, not an injured body part.
 * Reduce lower-body work only, keep the stored plan for progression, and
 * leave other lifts alone. Compare against the original load, so an
 * easier variant, a taper and a pain report don't multiply reductions.
 */
export function painAdjustedLift(
  day: WorkoutDay,
  context: {
    legCaution?: LegCaution;
    smallPlates: boolean;
    loadUnit?: LiftUnit;
  },
  original: WorkoutDay = day
): WorkoutDay {
  const { legCaution: caution, smallPlates, loadUnit = "kg" } = context;
  if (!caution || day.completed || day.skipped || !day.exercises.some(legWork))
    return day;
  const stopped = caution === "stopped";
  return {
    ...day,
    exercises: day.exercises.map((ex) => {
      if (!legWork(ex)) return ex;
      const base =
        original.exercises.find(
          (item) =>
            item.instanceId === ex.instanceId &&
            item.exerciseId === ex.exerciseId
        ) ?? ex;
      const full = Math.max(base.weight, base.preDeloadWeight ?? 0);
      const target = stopped
        ? lowerWithinKit(
            ex.exerciseId,
            full,
            lighterBy(
              loadGridFor(ex.exerciseId, smallPlates, loadUnit),
              full,
              0.5
            ),
            loadUnit
          )
        : easierWeight(
            { exerciseId: ex.exerciseId, weight: full },
            smallPlates,
            loadUnit
          );
      const sets = stopped
        ? Math.ceil(base.sets / 2)
        : Math.max(1, base.sets - 1);
      return {
        ...ex,
        weight: Math.min(ex.weight, target ?? ex.weight),
        sets: Math.min(ex.sets, sets),
      };
    }),
  };
}
