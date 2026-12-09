import { exerciseRole } from "./exerciseRole";
import type { ProgramExercise } from "./programTypes";
import type { LiftUnit } from "@/lib/liftLoad";

/** A plan built for sessions this short rests less (Lift4 (5)). */
const SHORT_SESSION_MINUTES = 30;

/**
 * Rest between sets as the plan suggests it (Lift4 (5)), by the lift's role
 * and reps: a main lift of 6 reps or fewer rests 3 minutes, other main lifts
 * 2½, other compounds 2 and isolations 75 seconds. A plan built for
 * 30-minute sessions rests less (2 minutes, 90 seconds, 90 seconds and a
 * minute), since with those rests 30 minutes holds about six working sets.
 * A rest an older plan's template wrote for the lift stands.
 */
export function suggestedRestSeconds(
  exercise: Pick<ProgramExercise, "exerciseId" | "reps"> &
    Partial<Pick<ProgramExercise, "isAccessory" | "repUnit" | "restSeconds">>,
  /** The session length the plan is built for (`programState.sessionMinutes`). */
  sessionMinutes?: number
): number {
  if (exercise.restSeconds !== undefined && exercise.restSeconds > 0) {
    return exercise.restSeconds;
  }
  const short =
    sessionMinutes !== undefined && sessionMinutes <= SHORT_SESSION_MINUTES;
  const role = exerciseRole(exercise);
  if (role === "isolation") return short ? 60 : 75;
  if (role === "compound") return short ? 90 : 120;
  const heavy = exercise.repUnit !== "seconds" && exercise.reps <= 6;
  if (heavy) return short ? 120 : 180;
  return short ? 90 : 150;
}

/** Where a set's rest comes from besides the lift itself. */
export interface RestContext {
  /** The rest the person fixed in Settings → Lift plan
   *  (`profile.defaultRestSeconds`); 0 or absent leaves it to the plan. */
  fixedRest?: number;
  /** The session length the plan is built for. */
  sessionMinutes?: number;
  /** The plan's kit (`settings.loadUnit`, Lift18), which a session's
   *  warm-ups, and so its minutes, are counted on (`warmupSetCounts`). */
  loadUnit?: LiftUnit;
}

/**
 * Rest after a warm-up set. A warm-up is light, so it is briefly rested:
 * the session-length estimate prices one at a minute, the reps and this
 * rest together (`expressSession.ts`), and the timer runs what it prices.
 * A working set's full rest after each of four warm-ups put ten minutes on
 * a main lift that the plan never counted.
 */
export const WARMUP_REST_SECONDS = 45;

/**
 * The rest a set gets: the one the person fixed in Settings → Lift plan,
 * or, where they left it to the plan, the plan's suggestion.
 */
export function restSecondsFor(
  exercise: Parameters<typeof suggestedRestSeconds>[0],
  { fixedRest, sessionMinutes }: RestContext = {}
): number {
  return fixedRest !== undefined && fixedRest > 0
    ? fixedRest
    : suggestedRestSeconds(exercise, sessionMinutes);
}

/** The rest after a warm-up: short, and never longer than the lift's own. */
export function warmupRestSecondsFor(
  exercise: Parameters<typeof suggestedRestSeconds>[0],
  context: RestContext = {}
): number {
  return Math.min(WARMUP_REST_SECONDS, restSecondsFor(exercise, context));
}
