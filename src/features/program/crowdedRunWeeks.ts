/**
 * Crowded weeks in a row (D1). One week cut to its long run and its faster
 * session keeps what it needs to, and the week after follows the plan. Weeks
 * of it are another plan: two runs a week, both the hard ones, with a long
 * run that goes on growing on no easy running at all.
 *
 *   - from the third in a row, a week keeps an easy run in place of the
 *     faster one, unless the week before did;
 *   - after two in a row the long run holds where it is, and once a week has
 *     followed the plan it climbs a step at a time.
 *
 * Both are Tropos heuristics.
 */
import { isNotThisWeek } from "@/lib/scheduledRunStatus";
import { addLocalDays, localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { QUALITY_TYPES } from "@/lib/adjustWeek";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { ScheduledRunDay } from "./programTypes";
import { longRunNoLongerThan, longSize } from "./returnWeek";

/** A run week as it ended (`ProgramState.runWeekHistory`). */
interface EndedWeek {
  weekKey: string;
  runDays: readonly ScheduledRunDay[];
}

/** Weeks in a row before the long run holds, and before one keeps an easy
 *  run. */
const IN_A_ROW = 2;

const weekBefore = (weekKey: string) =>
  localWeekKey(addLocalDays(parseLocalDate(weekKey), -7));

/** The weeks up to `weekKey` that were cut, one after the other, the latest
 *  first. */
function cutInARow(weeks: readonly EndedWeek[], weekKey: string): EndedWeek[] {
  const row: EndedWeek[] = [];
  for (let key = weekBefore(weekKey); ; key = weekBefore(key)) {
    const week = weeks.find((ended) => ended.weekKey === key);
    if (!week?.runDays.some(isNotThisWeek)) return row;
    row.push(week);
  }
}

const isFaster = (run: ScheduledRunDay) =>
  QUALITY_TYPES.has(
    RUN_TEMPLATES.find((t) => t.id === (run.userOverride || run.templateId))
      ?.type ?? run.type
  );

/** Whether a week cut now keeps an easy run before a faster one. */
export function keepsEasyFirst(
  weeks: readonly EndedWeek[] | undefined,
  weekKey: string
): boolean {
  const row = cutInARow(weeks ?? [], weekKey);
  return (
    row.length >= IN_A_ROW &&
    row[0].runDays.some((run) => isFaster(run) && !isNotThisWeek(run))
  );
}

/** The week of `weekKey` with its long run held after crowded weeks in a
 *  row; the week as it is after any other. */
export function longRunHeld(
  runDays: ScheduledRunDay[],
  weeks: readonly EndedWeek[],
  weekKey: string
): ScheduledRunDay[] {
  const sizes = (from: readonly EndedWeek[]) =>
    from.flatMap(({ runDays: days }) =>
      days.flatMap((run) => (isNotThisWeek(run) ? [] : (longSize(run) ?? [])))
    );
  const inARow = cutInARow(weeks, weekKey).length >= IN_A_ROW;
  const lately =
    inARow ||
    weeks.some(({ weekKey: key }) => cutInARow(weeks, key).length >= IN_A_ROW);
  if (!lately) return runDays;
  return longRunNoLongerThan(runDays, sizes(weeks), { climbs: !inARow });
}
