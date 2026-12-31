import { EMPTY_WORKOUT_NAME } from "@/features/program/emptyWorkout";
import { programmeDraftPlace } from "@/features/program/programmeDraft";
import { countedSets } from "@/features/program/setLabels";
import { listWorkoutDrafts, type WorkoutDraft } from "@/hooks/useWorkoutDraft";
import { liftDayTitle } from "@/lib/liftDayLabel";
import {
  draftNextSet,
  keptWorkout,
  workoutResumeTarget,
  type NextSet,
} from "@/lib/sessionsInFlight";

/** A workout left with sets done, as the sheet that asks about it says it. */
export interface UnfinishedWorkout {
  /** "Legs A", a routine's own name, or "Workout". */
  name: string;
  done: number;
  total: number;
  draft: WorkoutDraft;
  next: NextSet | null;
  /** Where Resume goes, for a workout with a page of its own. */
  resumeTarget: string;
}

const counted = (draft: WorkoutDraft) => countedSets(draft.setLogs.flat());

/** What an unfinished workout says of itself. */
export function unfinishedWorkout(draft: WorkoutDraft): UnfinishedWorkout {
  const sets = counted(draft);
  const kept = keptWorkout(draft);
  const named = draft.prescription?.dayName ?? draft.dayName;
  return {
    name:
      draft.dayLabel ??
      (kept.kind === "routine"
        ? named
        : liftDayTitle(named).title || EMPTY_WORKOUT_NAME),
    done: sets.filter((set) => set.completed).length,
    total: sets.length,
    draft,
    next: draftNextSet(draft),
    resumeTarget: workoutResumeTarget(kept),
  };
}

/**
 * Another workout left unfinished on this phone as one is opened, or null:
 * the newest with a set done. A programme day's counts only in the plan week
 * it was started in (`identity` names both), as Resume opens no other.
 */
export function otherUnfinished(
  uid: string | undefined,
  identity: string,
  drafts: readonly WorkoutDraft[] = uid ? listWorkoutDrafts(uid) : []
): UnfinishedWorkout | null {
  const opened = programmeDraftPlace(identity);
  const draft = drafts.find((d) => {
    if (d.identity === identity || !counted(d).some((set) => set.completed))
      return false;
    const place = programmeDraftPlace(d.identity);
    return !place || !opened || place.weekNumber === opened.weekNumber;
  });
  return draft ? unfinishedWorkout(draft) : null;
}
