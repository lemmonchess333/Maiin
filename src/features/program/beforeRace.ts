/**
 * The leg lifting in the days before a race early in the week. Race week is
 * one short session with nothing heavy for the legs, and the week before it
 * has fewer sets at the plan's own weights. Those are calendar weeks: a
 * Saturday race has its whole last five days in race week, and a Monday one
 * has them in the week before, so its runner squatted at full weight three
 * days before a marathon. Here the days are counted to the race: a session
 * within five of it has its leg lifts at half weight, as race week's are, in
 * whichever week it falls.
 *
 * Five is a Tropos heuristic. It is as far as a Saturday race's own week
 * reaches back, so nobody racing at a weekend is touched, and a midweek race
 * gets what a Saturday one always had. In ten untrained men running still
 * cost more two days after one heavy leg session, the last day measured
 * (Doma 2019, doi 10.1186/s40798-019-0195-y, abstract read); no trial found
 * says which day before a race to stop on.
 */
import type { LiftUnit } from "@/lib/liftLoad";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { legsAtHalf, withLightLegs } from "./afterRace";
import { loadsTheLegs } from "./easierToday";
import type { ProgramState, RunPlan, WorkoutDay } from "./programTypes";

/** The days before a race whose leg lifts are light. */
export const LIGHT_LEG_DAYS = 5;

type Raced = Pick<RunPlan, "mode" | "raceGoal"> | null | undefined;

/** The first day with light legs before the plan's race, YYYY-MM-DD, or null
 *  with no race ahead. */
export function lightLegsFrom(runPlan: Raced): string | null {
  const race =
    runPlan?.mode === "race_prep" ? runPlan.raceGoal?.targetDate : undefined;
  if (!race) return null;
  const day = parseLocalDate(race);
  return Number.isNaN(day.getTime())
    ? null
    : localDateString(addLocalDays(day, -LIGHT_LEG_DAYS));
}

const toDo = (day: Pick<WorkoutDay, "completed" | "skipped">) =>
  !day.completed && day.skipped !== true;

/**
 * The week before race week, with the leg lifts light in each session still
 * to do that falls within `LIGHT_LEG_DAYS` of the race. `liftDates` are the
 * days left to lift on, in date order: the sessions take them in turn, and
 * one with no day left is the week's last. No session moves or goes, and no
 * upper-body lift changes.
 */
export function layBeforeRace(
  workouts: WorkoutDay[],
  liftDates: readonly string[],
  runPlan: Raced,
  smallPlates: boolean,
  unit: LiftUnit
): WorkoutDay[] {
  const from = lightLegsFrom(runPlan);
  const last = liftDates.at(-1);
  if (from === null || last === undefined || last < from) return workouts;
  let slot = 0;
  return workouts.map((day) =>
    toDo(day) && (liftDates[slot++] ?? last) >= from
      ? withLightLegs(day, smallPlates, unit)
      : day
  );
}

/** The plan's weights again on the leg lifts `layBeforeRace` made light: a
 *  race moved to another day has other days before it. */
export function withLegsAsPlanned(
  workouts: WorkoutDay[],
  settings: ProgramState["settings"] | undefined
): WorkoutDay[] {
  return workouts.map((day) =>
    toDo(day) && legsAtHalf({ settings }, day)
      ? {
          ...day,
          exercises: day.exercises.map((ex) => {
            if (!loadsTheLegs(ex) || ex.preDeloadWeight === undefined)
              return ex;
            const { preDeloadWeight, ...own } = ex;
            return { ...own, weight: Math.max(ex.weight, preDeloadWeight) };
          }),
        }
      : day
  );
}

/** Whether the week before race week has light legs in it. */
export function hasLightLegsBefore(
  state: Pick<ProgramState, "raceWeek" | "workouts" | "settings">
): boolean {
  return (
    state.raceWeek === "taper" &&
    state.workouts.some((day) => legsAtHalf(state, day))
  );
}

/** What that week says of them, or null in any other. */
export function lightLegsBeforeLine(
  state: Pick<ProgramState, "raceWeek" | "workouts" | "settings">
): string | null {
  return hasLightLegsBefore(state)
    ? "Leg lifts in the five days before the race are at about half weight."
    : null;
}
