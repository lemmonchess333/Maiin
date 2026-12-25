import { loadsOnPlates, onTheKitOrLighter } from "./loadSteps";
import { loweredTo } from "./programTypes";
import type {
  ProgramExercise,
  ProgramSettings,
  ProgramState,
  WorkoutDay,
} from "./programTypes";

/**
 * The plan with its settings changed (`setProgramSettings`), the app's copy
 * of the server's reducer, `functions/lib/programCommands.js`.
 *
 * Small plates put away mid-plan take their step with them: every weight a
 * barbell or a belt is to lift comes down onto the plates left, never
 * heavier (`smallPlatesPutAway`). Without it a 61.25 kg bench stayed the
 * plan until its next step or lowering, and the plate line read "1.25 kg
 * short" (engine audit, 30 November 2026, S13). A unit switch moves no
 * weight (Lift18: a load off the new kit shows as it is, and the next
 * prescription lands on it).
 */
export function withProgramSettings(
  state: ProgramState,
  settings: ProgramSettings
): ProgramState {
  const putAway =
    state.settings?.smallPlates === true && settings.smallPlates !== true;
  return {
    ...state,
    settings,
    ...(putAway
      ? {
          workouts: smallPlatesPutAway(
            state.workouts,
            settings.loadUnit ?? "kg"
          ),
        }
      : {}),
  };
}

/**
 * Every weight the plan is to put on plates, a barbell's or a belt's, moved
 * onto the plates without the small ones (`onTheKitOrLighter`): the
 * weight, the one a lighter week keeps to come back to, the weight a
 * lowered lift climbs back to, and a corrected session's starting point. A
 * stretched line goes, since it names the small plates' step. The server's
 * copy is `functions/lib/loadKit.js`.
 */
export function smallPlatesPutAway(
  workouts: WorkoutDay[],
  unit: ProgramSettings["loadUnit"] = "kg"
): WorkoutDay[] {
  const onPlates = (exerciseId: string, weight: number) =>
    onTheKitOrLighter(exerciseId, weight, unit, false);

  function exerciseOnPlates<
    E extends Omit<ProgramExercise, "sessionProgression">,
  >(ex: E): E {
    if (!loadsOnPlates(ex.exerciseId)) return ex;
    const { stretched: _line, ...rest } = ex;
    return {
      ...rest,
      weight: onPlates(ex.exerciseId, ex.weight),
      ...(typeof ex.preDeloadWeight === "number"
        ? { preDeloadWeight: onPlates(ex.exerciseId, ex.preDeloadWeight) }
        : {}),
      ...(ex.lowered?.unit === "kg"
        ? {
            lowered: loweredTo(
              ex.lowered,
              onPlates(ex.exerciseId, ex.lowered.from)
            ),
          }
        : {}),
    } as E;
  }

  return workouts.map((day) => ({
    ...day,
    exercises: day.exercises.map((ex) => {
      const moved = exerciseOnPlates(ex);
      return ex.sessionProgression
        ? {
            ...moved,
            sessionProgression: {
              ...ex.sessionProgression,
              baseline: exerciseOnPlates(ex.sessionProgression.baseline),
            },
          }
        : moved;
    }),
  }));
}
