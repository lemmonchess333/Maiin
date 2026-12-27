import { draftRoutineId } from "@/features/program/routineSession";
import {
  EMPTY_WORKOUT_NAME,
  emptyWorkoutDraftSession,
  emptyWorkoutResumeTarget,
} from "@/features/program/emptyWorkout";
import { countedSets } from "@/features/program/setLabels";
import { listWorkoutDrafts, type WorkoutDraft } from "@/hooks/useWorkoutDraft";
import { liftDayTitle } from "@/lib/liftDayLabel";
import { RESUME_PARAM } from "@/lib/resumeParam";
import { draftNextSet, type NextSet } from "@/lib/sessionsInFlight";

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

/** A programme draft's plan week ("v1|programme|e12|d0|…"). */
const weekOf = (identity: string) => identity.split("|")[2];

/** What an unfinished workout says of itself. */
export function unfinishedWorkout(draft: WorkoutDraft): UnfinishedWorkout {
  const sets = counted(draft);
  const routineId = draftRoutineId(draft);
  const emptyId = emptyWorkoutDraftSession(draft);
  const named = draft.prescription?.dayName ?? draft.dayName;
  return {
    name:
      draft.dayLabel ??
      (routineId ? named : liftDayTitle(named).title || EMPTY_WORKOUT_NAME),
    done: sets.filter((set) => set.completed).length,
    total: sets.length,
    draft,
    next: draftNextSet(draft),
    resumeTarget: emptyId
      ? emptyWorkoutResumeTarget(emptyId)
      : routineId
        ? `/routine/${encodeURIComponent(routineId)}?${RESUME_PARAM}=1`
        : `/program?day=${draft.dayIndex}&${RESUME_PARAM}=1`,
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
  const programme = (id: string) =>
    id.startsWith("v1|programme") || id.startsWith("v1|gym:");
  const draft = drafts.find(
    (d) =>
      d.identity !== identity &&
      counted(d).some((set) => set.completed) &&
      !(
        programme(d.identity) &&
        programme(identity) &&
        weekOf(d.identity) !== weekOf(identity)
      )
  );
  return draft ? unfinishedWorkout(draft) : null;
}
