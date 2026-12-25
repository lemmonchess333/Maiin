import type {
  ManualCompletion,
  RunPlan,
  ScheduledRunDay,
} from "./programTypes";
import { getScheduledRunStatus, isNotThisWeek } from "@/lib/scheduledRunStatus";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";

/**
 * How far a race's date can move and still be the same race moved, either
 * way: four weeks, a race put back or an event a few weeks off. Further is
 * a new race, with a block of its own. A Tropos heuristic.
 */
export const RACE_MOVE_MAX_DAYS = 28;

/**
 * The race plan a save carries on, or undefined for a new one. Availability
 * and tuning edits do not start a new block for the same race, and nor does
 * moving its date by up to `RACE_MOVE_MAX_DAYS` (engine audit, 30 November
 * 2026, item 5): the same distance, moved while both dates are ahead, keeps
 * its block, whose weeks count back from the new date
 * (`generateRacePlanV2`), so a week later repeats a week of the build and a
 * week sooner moves on one. It started again from a lead-in week, a
 * marathon's long run going from 28 km to 14 with no faster session, under
 * "Race plan saved". A race already run, or a plan in its recovery, is not
 * carried into a new date, and without `today` only the same date is.
 */
export function continuingRacePlan(
  existing: RunPlan | null | undefined,
  goal: { distance: string; targetDate: string },
  /** Local "YYYY-MM-DD": the day the save or its preview is made. */
  today?: string
): RunPlan | undefined {
  if (existing?.mode !== "race_prep" || !existing.raceGoal) return undefined;
  if (existing.raceGoal.distance !== goal.distance) return undefined;
  const from = existing.raceGoal.targetDate;
  if (from === goal.targetDate) return existing;
  if (today === undefined || existing.phase === "recovery") return undefined;
  if (from < today || goal.targetDate < today) return undefined;
  const movedDays = Math.abs(
    (parseLocalDate(goal.targetDate).getTime() -
      parseLocalDate(from).getTime()) /
      86_400_000
  );
  return Math.round(movedDays) <= RACE_MOVE_MAX_DAYS ? existing : undefined;
}

/** The day a rebuilt race plan was made (`RunPlan.startedOn`): the stored
 *  race plan's own, or today where there was none to rebuild. */
export function racePlanStartedOn(
  plan: RunPlan | null | undefined,
  today: string
): string | undefined {
  return plan?.mode === "race_prep" ? plan.startedOn : today;
}

export function continuedBlockWeeks(
  remainingWeeks: number,
  plan: RunPlan | undefined
): number {
  return typeof plan?.totalWeeks === "number" &&
    Number.isFinite(plan.totalWeeks)
    ? Math.max(remainingWeeks, plan.totalWeeks)
    : remainingWeeks;
}

/** Keep the actual sessions the runner has already resolved or explicitly
 * changed. A moved session reserves its original slot as well as its date,
 * so rebuilding cannot quietly add its old slot back as extra training. */
export function preserveEditedRunDays(
  previous: readonly ScheduledRunDay[],
  generated: readonly ScheduledRunDay[],
  manualCompletions: Record<string, ManualCompletion> | undefined,
  today: string
): ScheduledRunDay[] {
  const retained = previous.filter(
    (run) =>
      getScheduledRunStatus(run) !== "planned" ||
      run.userOverride ||
      run.movedFromDate ||
      (run.id && manualCompletions?.[run.id]) ||
      (run.date && run.date < today)
  );
  const reserved = new Set(
    retained.flatMap((run) => [run.date, run.movedFromDate]).filter(Boolean)
  );
  return [
    ...generated.filter((run) => !reserved.has(run.date)),
    ...retained,
  ].sort(
    (a, b) =>
      (a.date ?? "").localeCompare(b.date ?? "") || a.dayIndex - b.dayIndex
  );
}

/**
 * The run days a plan saves for the week it is made in (Run19): the
 * generated week from today on, over a continuing plan's kept days
 * (`preserveEditedRunDays`). A plan made mid-week plans no run before the
 * day it is made. The days already gone weren't planned, and dating a run
 * on one wrote history the person never had: a missed run on Home and
 * Train, and a week's count they were behind on from the start. The save
 * and the Settings preview both build the week here, so the preview shows
 * what is saved.
 */
function planWeekFromToday(
  generated: readonly ScheduledRunDay[],
  today: string,
  kept?: {
    runDays: readonly ScheduledRunDay[];
    manualCompletions?: Record<string, ManualCompletion>;
  }
): ScheduledRunDay[] {
  const fromToday = generated.filter((run) => !run.date || run.date >= today);
  // This week's kept days only, as the rollover's own rebuild keeps. A plan
  // saved before its week rolled kept last week's runs beside this week's,
  // and the plan's week was then read from the first of them: the count
  // stayed a week ahead for good, and lifts went into taper or race week
  // weeks early (engine audit, 30 November 2026, K2).
  const monday = localWeekKey(parseLocalDate(today));
  return kept
    ? preserveEditedRunDays(
        kept.runDays.filter((run) => !run.date || run.date >= monday),
        fromToday,
        kept.manualCompletions,
        today
      )
    : fromToday;
}

/** What the first week of a race plan keeps of the plan before it: a
 *  continuing plan's days, and of any other only the runs taken out of a
 *  crowded week (D1). What someone said of this week holds whichever race it
 *  is for: moving it by more than a month put the runs back. */
export function keptInFirstWeek(
  existing:
    | {
        runDays?: readonly ScheduledRunDay[];
        manualCompletions?: Record<string, ManualCompletion>;
      }
    | null
    | undefined,
  continued: RunPlan | undefined
) {
  const runDays = existing?.runDays ?? [];
  return continued
    ? { runDays, manualCompletions: existing?.manualCompletions }
    : { runDays: runDays.filter(isNotThisWeek) };
}

/** Where a race plan's week is built from: the day its runs are planned
 *  from, and the Monday of its week. */
export interface RaceWeekStart {
  currentDate: string;
  weekStart: string;
}

/**
 * A race plan's week from today (Run19), built by `generate`, the
 * generator as the caller runs it: the plan as from `week`, its first week
 * cut to the days from `today` over any days `kept` (`planWeekFromToday`).
 *
 * When no run day is left in the week (a plan made on the Sunday after a
 * Saturday long run), the plan starts on next week's runs instead, as a
 * plan made that Monday has them. A week saved with no runs gave the
 * rollover, which moves a race plan on from its runs' week
 * (`weekRolloverAnchor`), nothing to move on from, and the plan never
 * planned a run again. The lifts are on a long first week meanwhile: the
 * rollover moves them with the runs, from the Monday after.
 */
export function raceWeekFromToday<
  P extends { weeks: ScheduledRunDay[][]; leadInWeek?: string | null },
>(
  generate: (from: RaceWeekStart) => P,
  week: RaceWeekStart,
  today: string,
  kept?: {
    runDays: readonly ScheduledRunDay[];
    manualCompletions?: Record<string, ManualCompletion>;
  }
): { plan: P; runDays: ScheduledRunDay[]; weekStart: string } {
  const plan = generate(week);
  const generated = plan.weeks[0] ?? [];
  const runDays = planWeekFromToday(generated, today, kept);
  // A lead-in holds only the days from today, so an empty one is a week
  // with none of its run days left too.
  if (runDays.length > 0 || (generated.length === 0 && !plan.leadInWeek))
    return { plan, runDays, weekStart: week.weekStart };
  const nextWeek = localDateString(
    addLocalDays(parseLocalDate(week.weekStart), 7)
  );
  const next = generate({ currentDate: nextWeek, weekStart: nextWeek });
  return { plan: next, runDays: next.weeks[0] ?? [], weekStart: nextWeek };
}

/**
 * A week rebuilt by a change to its layout (Run19): the days already gone
 * stay as they were, and the rebuilt week runs from today. Unlike the
 * plan's save (`planWeekFromToday`), nothing from today on is kept: the new
 * layout decides those days, and the person's swaps follow them by weekday.
 * A day from an earlier week isn't this week's.
 */
export function rebuiltWeekFromToday(
  previous: readonly ScheduledRunDay[],
  rebuilt: readonly ScheduledRunDay[],
  today: string,
  weekStart: string
): ScheduledRunDay[] {
  return [
    ...previous.filter(
      (run) => run.date && run.date >= weekStart && run.date < today
    ),
    ...rebuilt.filter((run) => !run.date || run.date >= today),
  ].sort(
    (a, b) =>
      (a.date ?? "").localeCompare(b.date ?? "") || a.dayIndex - b.dayIndex
  );
}
