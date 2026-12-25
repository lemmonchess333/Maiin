/**
 * A race whose answer changed after its week was left (`raceSaidSince`): a
 * run of it saved on the Tuesday, from a watch that hadn't synced, or none
 * where the week had moved on as if there were one. The lifts move on when
 * the week does, so without this the run changed nothing: someone who said
 * they'd stopped, then ran the marathon, had heavy squats the day after.
 *
 * Only the sessions still to do change, in the days the week has left, and
 * the week keeps its number: a session finished on this phone lands by it
 * (`completionLandsOn`).
 */
import type { ScheduleDay } from "@/lib/scheduleUtils";
import {
  layRestAfterRace,
  raceSaidSince,
  weekAfterRace,
  weeksToNextRace,
  withPlacesBack,
} from "./afterRace";
import { applyDeload, resetToBaseSets } from "./programEngine";
import type { ProgramState, WorkoutDay } from "./programTypes";

/** The week a plan is in as the race's answer now has it, or null where the
 *  answer stands or the lifts aren't in the week after the race. */
export function weekAsRaceSaid(
  state: ProgramState,
  runs: readonly { date?: string }[] | null,
  today: string,
  schedule: readonly ScheduleDay[]
): ProgramState | null {
  const race = state.raceUnrun ?? state.raceRun;
  if (!race || state.liftWeekKey !== weekAfterRace(race.targetDate))
    return null;
  const said = raceSaidSince(state, runs, today);
  if (!said) return null;
  const {
    raceWeek: _week,
    raceRun: _run,
    raceUnrun: _unrun,
    // Undoing a lighter week would put this week's sets back over these.
    deloadSnapshot: _lighter,
    nextWorkoutOverride: _next,
    ...kept
  } = state;
  const isLight = said.raceWeek === "after";
  // Not run after all, with the next race two weeks off or less: its taper.
  const isTaper = !said.raceWeek && (weeksToNextRace(state) ?? Infinity) <= 2;
  const stillToDo = (change: (days: WorkoutDay[]) => WorkoutDay[]) =>
    kept.workouts.map((day) => (day.completed ? day : change([day])[0]));
  const own = stillToDo((days) =>
    isLight || isTaper
      ? applyDeload(resetToBaseSets(days))
      : resetToBaseSets(days)
  );
  const isUntouched = own.every((day) => !day.completed);
  return {
    ...kept,
    ...said,
    ...(isTaper ? { raceWeek: "taper" as const } : {}),
    currentPhase: isLight || isTaper ? "deload" : "progression",
    workouts: isLight
      ? layRestAfterRace(own, {
          liftWeekKey: state.liftWeekKey,
          today,
          schedule,
          raceRun: said.raceRun,
          smallPlates: state.settings?.smallPlates === true,
          unit: state.settings?.loadUnit ?? "kg",
        })
      : // A session done keeps its place, and the next week has the plan's
        // own order back.
        isUntouched
        ? withPlacesBack(own, -1, false).workouts
        : own,
  };
}
