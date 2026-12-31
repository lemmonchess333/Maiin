import { homeProgramSnapshot } from "@/features/program/homeProgramSnapshot";
import type { ProgramState } from "@/features/program/programTypes";
import { sessionDayContext } from "@/features/program/sessionDay";
import type { WorkoutDraft } from "@/hooks/useWorkoutDraft";
import type { UserProfile } from "@/lib/auth";
import { liftDayNameIn } from "@/lib/liftDayLabel";
import {
  resumableWorkout,
  workoutInProgress,
  type RoutinesInFlight,
  type SessionInProgress,
} from "@/lib/sessionsInFlight";

/**
 * The kept workout Resume can open, for a screen that holds the plan only
 * as it is stored: the bar over the tabs.
 *
 * The plan is shaped as Home shapes it before it is asked. A draft is
 * matched to its day by its exact lifts and sets, so the stored copy can
 * refuse a workout Home offers.
 *
 * It brings the exercise database and the run templates, so it is loaded
 * when a workout is waiting (`useWorkoutToResume`), never with the tabs.
 */
export function workoutToResume({
  drafts,
  routines,
  plan,
  profile,
  today,
}: {
  drafts: readonly WorkoutDraft[];
  routines: RoutinesInFlight;
  /** Null with no plan; undefined while it has not been read. */
  plan: ProgramState | null | undefined;
  profile: UserProfile;
  today: string;
}): SessionInProgress | null {
  const programState =
    plan && homeProgramSnapshot(plan, profile, today).programState;
  const workout = resumableWorkout(
    drafts,
    programState,
    sessionDayContext(programState ?? null, profile),
    routines
  );
  if (!workout) return null;
  const days = programState?.workouts.map((day) => day.dayName) ?? [];
  return workoutInProgress(workout, (dayIndex) =>
    liftDayNameIn(days, dayIndex, days[dayIndex])
  );
}
