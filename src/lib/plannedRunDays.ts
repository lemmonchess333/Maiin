/**
 * B2: the week as the plan runs it. A week whose minutes don't fill the days
 * chosen holds fewer runs than they are, and the days left out hold none:
 * the reminder, the day's food and the weekly score read the days chosen,
 * so someone who chose five days and has two runs was told to run on a rest
 * day, fed for one, and scored 40 for doing every run.
 */
import type { ProgramState } from "@/features/program/programTypes";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "./dateHelpers";
import type { ScheduleDay } from "./scheduleUtils";
import { runsWrittenForWeek } from "./trainingResolver";

export type RunWeekPlan = Pick<
  ProgramState,
  "runDays" | "runPlan" | "runWeekHistory"
>;

const without = (day: ScheduleDay): ScheduleDay => ({
  ...day,
  type: day.type === "both" ? "lift" : "rest",
});
const isRunDay = (day: ScheduleDay) =>
  day.type === "run" || day.type === "both";
const mondayOf = (day: string) => localWeekKey(parseLocalDate(day));

/** Whether the week of `day` is written and holds no run on it. */
const holdsNoRunOn = (
  plan: RunWeekPlan | null | undefined,
  day: string
): boolean =>
  runsWrittenForWeek(plan, mondayOf(day), mondayOf(day)) &&
  !(plan?.runDays ?? []).some((run) => run.date === day);

/** The layout with `day`'s run off it where the plan holds none that day. */
export function layoutOn<T extends ScheduleDay>(
  schedule: T[],
  plan: RunWeekPlan | null | undefined,
  day: string
): T[] {
  if (!holdsNoRunOn(plan, day)) return schedule;
  const weekday = parseLocalDate(day).getDay();
  return schedule.map((d) =>
    d.day === weekday && isRunDay(d) ? ({ ...d, ...without(d) } as T) : d
  );
}

/**
 * The layout a weekly reminder goes by: the days chosen, less the ones a week
 * with fewer runs than days leaves out. A run day already gone is next week's
 * to remind of, so it is left out only where this isn't the plan's first
 * week, which holds no run on the days before it was made.
 */
export function layoutForReminders<T extends ScheduleDay>(
  schedule: T[],
  plan: RunWeekPlan | null | undefined,
  /** Local "YYYY-MM-DD". */
  today: string
): T[] {
  const weekKey = mondayOf(today);
  const held = (plan?.runDays ?? []).filter(
    (run) => run.date && mondayOf(run.date) === weekKey
  ).length;
  if (held === 0 || held >= schedule.filter(isRunDay).length) return schedule;
  const before = localDateString(addLocalDays(parseLocalDate(weekKey), -7));
  const ranLastWeek = (plan?.runWeekHistory ?? []).some(
    (week) => week.weekKey === before
  );
  return schedule.reduce((layout, d) => {
    const day = localDateString(
      addLocalDays(parseLocalDate(weekKey), (d.day + 6) % 7)
    );
    return day >= today || ranLastWeek ? layoutOn(layout, plan, day) : layout;
  }, schedule);
}

/**
 * How many runs the plan gave the seven days up to `day`, for the score that
 * divides by it: the most of the two weeks they fall in, null where neither
 * holds one. Mirrors functions/lib/plannedRunDays.js, pinned by
 * plannedRunDays.cross.test.ts.
 */
export function runsThePlanHolds(
  plan: RunWeekPlan | null | undefined,
  day: string
): number | null {
  const weekKey = mondayOf(day);
  const before = localDateString(addLocalDays(parseLocalDate(weekKey), -7));
  const inWeek = (key: string) =>
    Math.max(
      (plan?.runDays ?? []).filter(
        (run) => run.date && mondayOf(run.date) === key
      ).length,
      ...(plan?.runWeekHistory ?? [])
        .filter((week) => week.weekKey === key)
        .map((week) => week.runDays?.length ?? 0)
    );
  return Math.max(inWeek(weekKey), inWeek(before)) || null;
}
