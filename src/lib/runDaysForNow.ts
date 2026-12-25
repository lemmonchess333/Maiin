import type { ScheduledRunDay } from "@/features/program/programTypes";
import {
  isRunningBaseline,
  type RunningBaseline,
} from "@/features/program/runningBaseline";
import { weekMinutesOf } from "@/features/program/sessionDose";
import { starterRunSlots } from "@/features/program/starterPlan";
import { parseLocalDate, weekPosition } from "./dateHelpers";
import type { ScheduleDay } from "./scheduleUtils";
import { RUN_TEMPLATES } from "./workoutTemplates";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** The day that joins next, by how many runs the week fits. */
const NEXT_RUN: Record<number, string> = {
  1: "second",
  2: "third",
  3: "fourth",
  4: "fifth",
  5: "sixth",
  6: "seventh",
};

/**
 * B2: the line that says a week runs fewer days than chosen, null where every
 * day runs. Both numbers are read from the weeks the plan built, never from
 * the minutes alone: a week with a faster session holds fewer runs than a
 * plain one, and a card said three beside a week of two. Another run "joins"
 * only where a later week holds more. A new runner's weeks are run-walk
 * sessions on every day their plan takes, which `newRunnerDaysLine` says.
 */
export function runDaysForNowLine(input: {
  /** Runs in each of the plan's weeks, the first whole one first, no race
   *  week among them. */
  runsAWeek: readonly number[];
  /** The run days chosen. */
  runDays: number;
  newRunnerUntil?: string | null;
  /** Local "YYYY-MM-DD". */
  today: string;
}): string | null {
  if (input.newRunnerUntil && input.today < input.newRunnerUntil) return null;
  const [held = 0, ...later] = input.runsAWeek;
  if (held === 0 || held >= input.runDays) return null;
  const fits = `Your week fits ${held} ${held === 1 ? "run" : "runs"} for now.`;
  return NEXT_RUN[held] && later.some((runs) => runs > held)
    ? `${fits} A ${NEXT_RUN[held]} joins as your runs get longer.`
    : fits;
}

/** The first whole week of weeks built from `today` on: the week a plan is
 *  made in holds no run on the days before it. */
export const wholeWeeksOf = <T>(weeks: readonly T[], today: string): T[] =>
  weeks.slice(weekPosition(parseLocalDate(today).getDay()) === 0 ? 0 : 1);

/** The layout a plan's week runs on: a day chosen that `week` holds no run
 *  on is a rest day, or a lift alone. As it is for an empty week. */
export function layoutThePlanRuns(
  schedule: readonly ScheduleDay[],
  week: readonly ScheduledRunDay[] | undefined
): ScheduleDay[] {
  if (!week?.length) return [...schedule];
  const runs = new Set(week.map((run) => run.dayIndex));
  return schedule.map((d) =>
    runs.has(d.day) || d.type === "rest" || d.type === "lift"
      ? d
      : { ...d, type: d.type === "both" ? "lift" : "rest" }
  );
}

/** "5 runs per week", or "2 runs a week, building to 5" for a plan whose
 *  weeks hold fewer than the days chosen at first. */
export function runsAWeekLine(
  runsAWeek: readonly number[],
  runDays: number
): string {
  const [held = runDays] = runsAWeek;
  const most = Math.min(runDays, Math.max(held, ...runsAWeek));
  if (held === 0 || held >= runDays) return `${runDays} runs per week`;
  const now = `${held} ${held === 1 ? "run" : "runs"} a week`;
  return most > held ? `${now}, building to ${most}` : now;
}

interface NewRunnerDays {
  weekSchedule: readonly ScheduleDay[];
  newRunnerUntil: string | null | undefined;
  /** Local "YYYY-MM-DD", today. */
  today: string;
}

/**
 * C3: the line under the day picker for someone new to running whose days
 * hold more runs than their plan takes: a first plan is up to three runs a
 * week, never on two days in a row (`starterRunSlots`), for as long as it
 * lasts. Null where every day picked has its run.
 */
export function newRunnerDaysLine(input: NewRunnerDays): string | null {
  const { weekSchedule, newRunnerUntil, today } = input;
  if (!newRunnerUntil || today >= newRunnerUntil) return null;
  const picked = weekSchedule
    .filter((d) => d.type === "run" || d.type === "both")
    .map((d) => d.day)
    .sort((a, b) => weekPosition(a) - weekPosition(b));
  const runs = starterRunSlots(weekSchedule).length;
  if (runs === 0 || runs >= picked.length) return null;
  if (runs > 1)
    return `Your first plan has ${runs} runs a week, with rest between.`;
  // One run is two days in a row: any third day has rest from one of them.
  const weekend = picked.every((day) => day === 0 || day === 6);
  const [first, second] =
    (picked[1] - picked[0] + 7) % 7 === 1 ? picked : [...picked].reverse();
  return `${DAY_NAMES[first]} and ${DAY_NAMES[second]} are back to back, so that’s one run a week for now. Pick ${weekend ? "a weekday" : "another day"} too.`;
}

/** C3: the same week as the plan runs it, for setup's draft week: a run day
 *  a new runner's plan leaves out is a rest day, or a lift alone. */
export function newRunnerWeek(input: NewRunnerDays): ScheduleDay[] {
  const { weekSchedule, newRunnerUntil, today } = input;
  if (!newRunnerUntil || today >= newRunnerUntil) return [...weekSchedule];
  const runs = new Set(starterRunSlots(weekSchedule));
  return weekSchedule.map((d) =>
    runs.has(d.day) || d.type === "rest" || d.type === "lift"
      ? d
      : { ...d, type: d.type === "both" ? "lift" : "rest" }
  );
}

/** How far under a runner's own week a plan may peak before it is said: a
 *  week is planned in runs of whole tiers. A Tropos heuristic. */
const HOLDS_THEIR_WEEK = 0.95;
const DAYS_IN_WORDS = ["", "", "Two", "Three", "Four", "Five", "Six"];

/**
 * B5: the line under setup's and the run plan editor's days control, for a
 * regular runner whose days can't hold the week they run now, however far
 * the plan builds: null where they can, on seven days, or where the person's
 * own time limits or lighter volume are what holds it.
 */
export function runDaysHoldLine(input: {
  runningBaseline: RunningBaseline | null | undefined;
  runDays: number;
  /** The plan's weeks before race week. */
  weeks: readonly (readonly ScheduledRunDay[])[];
  easyPaceSPerKm: number | null | undefined;
}): string | null {
  const { runningBaseline: start, runDays } = input;
  const days = DAYS_IN_WORDS[runDays];
  if (!isRunningBaseline(start) || start.experience !== "regular" || !days)
    return null;
  const most = Math.max(
    0,
    ...input.weeks.map((week) =>
      week.reduce((sum, run) => {
        const template = RUN_TEMPLATES.find((t) => t.id === run.templateId);
        return (
          sum + (template ? weekMinutesOf(template, input.easyPaceSPerKm) : 0)
        );
      }, 0)
    )
  );
  return most > 0 && most < start.weeklyMinutes * HOLDS_THEIR_WEEK
    ? `${days} days hold about ${Math.round(most / 5) * 5} min a week. Add a day to keep more of your ${start.weeklyMinutes}.`
    : null;
}
