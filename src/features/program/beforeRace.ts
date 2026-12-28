/**
 * The leg lifting in the days before a race early in the week. Race week is
 * one short session with nothing heavy for the legs, and the week before it
 * has fewer sets at the plan's own weights. Those are calendar weeks: a
 * Saturday race has its whole last five days in race week, and a Monday one
 * has them in the week before, so its runner squatted at full weight three
 * days before a marathon. Here the days are counted to the race: a session
 * that close has its leg lifts at half weight, as race week's are.
 *
 * Three days for a 5K or 10K, four for a half, five for a marathon or
 * longer are coaching defaults. Race week retains its short session and
 * rest days. In ten untrained men running still
 * cost more two days after one heavy leg session, the last day measured
 * (Doma 2019, doi 10.1186/s40798-019-0195-y, abstract read); no trial found
 * says which day before a race to stop on.
 */
import type { LiftUnit } from "@/lib/liftLoad";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import {
  legsAtHalf,
  liftDatesLeft,
  type liftDatesOf,
  withLightLegs,
} from "./afterRace";
import { loadsTheLegs } from "./easierToday";
import type { ProgramState, RunPlan, WorkoutDay } from "./programTypes";

/** The days before a race whose leg lifts are light. */
export const LIGHT_LEG_DAYS = 5;
export function lightLegDays(distance?: string): 3 | 4 | 5 {
  switch (distance) {
    case "5k":
    case "10k":
      return 3;
    case "half":
      return 4;
    default:
      return LIGHT_LEG_DAYS;
  }
}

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
    : localDateString(
        addLocalDays(day, -lightLegDays(runPlan?.raceGoal?.distance))
      );
}

/** Whether some of the week starting `weekKey` is that close to the plan's
 *  race. */
export function lightLegsReach(runPlan: Raced, weekKey: string): boolean {
  const from = lightLegsFrom(runPlan);
  return (
    from !== null &&
    from <= localDateString(addLocalDays(parseLocalDate(weekKey), 6))
  );
}

const toDo = (day: Pick<WorkoutDay, "completed" | "skipped">) =>
  !day.completed && day.skipped !== true;

/**
 * The week before race week, with the leg lifts light in each session still
 * to do that falls within `lightLegDays` of the race. `liftDates` are the
 * days left to lift on, in date order: the sessions take them in turn, and
 * one with no day left is the week's last. No session moves or goes, and no
 * upper-body lift changes.
 */
export function layBeforeRace(
  workouts: WorkoutDay[],
  liftDates: readonly string[],
  runPlan: Raced,
  smallPlates: boolean,
  unit: LiftUnit,
  /** The day it is laid from: a session left with no day to lift on can
   *  still be done today. */
  today?: string
): WorkoutDay[] {
  const from = lightLegsFrom(runPlan);
  const last = liftDates.at(-1) ?? today;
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

/**
 * That week laid again from today, or null where it stands as it is. The
 * rollover lays it on the Monday, a session to each day to lift, and a
 * session missed puts the ones after it a day nearer the race: with one
 * missed before a Monday marathon, the deadlift fell four days before it at
 * its full weight while Train said the five days were light. `today` is the
 * day the app is opened on, so each session is read on the first day it can
 * still be done, whichever were missed.
 */
export function relaidBeforeRace(
  state: Pick<
    ProgramState,
    "raceWeek" | "workouts" | "settings" | "runPlan" | "liftWeekKey"
  >,
  schedule: Parameters<typeof liftDatesOf>[1],
  today: string
): WorkoutDay[] | null {
  const weekKey = state.liftWeekKey;
  const race = state.runPlan?.raceGoal?.targetDate;
  if (
    state.raceWeek !== "taper" ||
    !weekKey ||
    weekKey !== localWeekKey(parseLocalDate(today)) ||
    !race ||
    today >= race ||
    !lightLegsReach(state.runPlan, weekKey)
  )
    return null;
  const planned = withLegsAsPlanned(state.workouts, state.settings);
  const laid = layBeforeRace(
    planned,
    liftDatesLeft(planned, weekKey, today, schedule),
    state.runPlan,
    state.settings?.smallPlates === true,
    state.settings?.loadUnit ?? "kg",
    today
  );
  const weights = (workouts: readonly WorkoutDay[]) =>
    workouts.flatMap((day) => day.exercises.map((ex) => ex.weight)).join();
  return weights(laid) === weights(state.workouts) ? null : laid;
}

/**
 * The plan as a screen reads it: that week as it stands today. The engine
 * stores the same weights once it has the server's copy, and it runs on
 * Train, so Home drew the day's lift at its full weight, and Start opened it
 * there, until Train had been opened. The plan itself on every other day.
 */
export function withLegsBeforeRace(
  state: ProgramState,
  schedule: Parameters<typeof liftDatesOf>[1],
  today: string
): ProgramState {
  const workouts = relaidBeforeRace(state, schedule, today);
  return workouts ? { ...state, workouts } : state;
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
  state: Pick<ProgramState, "raceWeek" | "workouts" | "settings" | "runPlan">
): string | null {
  if (!hasLightLegsBefore(state)) return null;
  const days = lightLegDays(state.runPlan?.raceGoal?.distance);
  const count = { 3: "three", 4: "four", 5: "five" }[days];
  return `Leg lifts in the ${count} days before the race are at about half weight.`;
}
