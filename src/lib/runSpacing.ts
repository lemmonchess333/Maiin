import {
  HARD_RUN_TYPES,
  type ScheduledRunDay,
} from "@/features/program/programTypes";
import { addLocalDays, localDateString, parseLocalDate } from "./dateHelpers";
import {
  RUN_TEMPLATES,
  isLongRunTemplate,
  isScheduledRaceRunDay,
} from "./workoutTemplates";

/** What the run on the day is: the session it was swapped for, where it was.
 * A swap leaves the stored `type` as it was, so a time trial made easy still
 * reads "intervals" there. Race identity remains authoritative even on
 * legacy overridden race rows. */
export function runTypeOnTheDay(run: ScheduledRunDay): ScheduledRunDay["type"] {
  if (isScheduledRaceRunDay(run)) return "race";
  const swapped = RUN_TEMPLATES.find(
    (template) => template.id === run.userOverride
  );
  return swapped?.type ?? run.type;
}

/** The effective session can be easier than its original template. */
export function isDemandingScheduledRun(run: ScheduledRunDay): boolean {
  if (run.status === "skipped" || run.status === "race_no_show") return false;
  return HARD_RUN_TYPES.has(runTypeOnTheDay(run));
}

/** Run27 (19): whether a planned run is one of the week's long runs
 *  (`isLongRunTemplate`): the long run, or an ultra's back-to-back run
 *  beside it, as the person swapped it, and not skipped. */
export function isLongScheduledRun(run: ScheduledRunDay): boolean {
  if (run.status === "skipped" || run.status === "race_no_show") return false;
  const effective = RUN_TEMPLATES.find(
    (template) => template.id === (run.userOverride || run.templateId)
  );
  return effective ? isLongRunTemplate(effective) : run.type === "long";
}

/** Actual neighbouring dates, not cyclic weekday indices. This also works
 * with carried rows from adjacent weeks and through daylight-saving changes. */
export function adjacentDemandingRuns(
  source: ScheduledRunDay,
  runDays: readonly ScheduledRunDay[],
  date = source.date
): ScheduledRunDay[] {
  if (!date || !isDemandingScheduledRun(source)) return [];
  const parsed = parseLocalDate(date);
  if (!Number.isFinite(parsed.getTime())) return [];
  const neighbours = new Set([
    localDateString(addLocalDays(parsed, -1)),
    localDateString(addLocalDays(parsed, 1)),
  ]);
  return runDays
    .filter(
      (run) =>
        run !== source &&
        (!source.id || run.id !== source.id) &&
        !!run.date &&
        neighbours.has(run.date) &&
        isDemandingScheduledRun(run)
    )
    .sort((a, b) => a.date!.localeCompare(b.date!));
}

/** A stale row from another week cannot occupy this calendar date. Undated
 * legacy rows retain their within-week weekday fallback. */
export function runOccupiesDate(
  run: ScheduledRunDay,
  date: string,
  dayIndex: number,
  weekKey: string
): boolean {
  return run.date
    ? run.date === date
    : (!run.weekKey || run.weekKey === weekKey) && run.dayIndex === dayIndex;
}
