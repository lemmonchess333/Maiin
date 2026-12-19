/**
 * A planned session's name as Home and Train say it: a lift's programme
 * day ("Full Body A", "Pull B") and a run's session ("Easy run", "Long run
 * 8 km"), read from a week laid out by `layOutWeek`. The trial offer's
 * plan card names the first session with it, and Home's week line names
 * the next one the same way (`todaySession`), so a person meets one name
 * for one session.
 */
import type { UserProfile } from "@/lib/auth";
import { liftDayNameIn } from "@/lib/liftDayLabel";
import type { LayoutSession } from "@/lib/layOutWeek";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { racePaceWorkFor } from "@/lib/racePace";
import { runSessionName } from "@/lib/runSessionAbout";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type {
  ProgramState,
  ScheduledRunDay,
} from "@/features/program/programTypes";

/** The session a run day holds, its override included. */
export function templateOfRunDay(runDay: ScheduledRunDay | null) {
  return runDay
    ? RUN_TEMPLATES.find(
        (t) => t.id === (runDay.userOverride ?? runDay.templateId)
      )
    : undefined;
}

/** A planned session's name: the lift's day as Train shows it in its week,
 *  or the run's as its card names it. */
export function plannedSessionName(
  session: LayoutSession,
  profile: UserProfile | null,
  programState: ProgramState | null
): string {
  if (session.sport === "lift") {
    if (!session.workout) return "Workout";
    return liftDayNameIn(
      (programState?.workouts ?? []).map((w) => w.dayName),
      session.index ?? -1,
      session.workout.dayName
    );
  }
  const template = templateOfRunDay(session.runDay);
  return runSessionName(
    template,
    racePaceWorkFor(template, profile, programState?.runPlan),
    resolveDistanceUnit(profile?.preferredDistanceUnit)
  );
}
