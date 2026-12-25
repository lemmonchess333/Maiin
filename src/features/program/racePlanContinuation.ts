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
import {
  isLongRunTemplate,
  isScheduledRaceRunDay,
  RUN_TEMPLATES,
} from "@/lib/workoutTemplates";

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

/** What a run is for, as a crowded week ranks them (`crowdedWeek.ts`). */
function partOf(run: ScheduledRunDay): "long" | "faster" | "easy" {
  const template = RUN_TEMPLATES.find(
    (t) => t.id === (run.userOverride || run.templateId)
  );
  if (template ? isLongRunTemplate(template) : run.type === "long")
    return "long";
  const type = template?.type ?? run.type;
  return type === "tempo" || type === "intervals" ? "faster" : "easy";
}

/**
 * A week laid again with the runs the person took out of it still out (D1).
 * The new layout has a run for every run of the plan's week, so one cut on
 * Wednesday was asked for again on Thursday, and putting the cut runs back
 * gave two tempos in a row. Each cut run counts as one of the new week's: a
 * run of its kind, the same session and the nearest day first, is out in its
 * place, on the day the layout gives it, and comes back there. One with no
 * run of its kind left takes an easy one, or else a faster one, never the
 * long run or a race. No more come out than leaves as many to do as before,
 * and a cut run the new week has no place for goes with the old one.
 */
function withCutRunsOut(
  previous: readonly ScheduledRunDay[],
  laid: readonly ScheduledRunDay[],
  today: string,
  isDone: (run: ScheduledRunDay) => boolean = () => false
): ScheduledRunDay[] {
  const isAhead = (run: ScheduledRunDay) => !!run.date && run.date >= today;
  const cut = previous.filter(isNotThisWeek);
  if (cut.length === 0) return [...laid];
  const isToDo = (run: ScheduledRunDay) =>
    getScheduledRunStatus(run) === "planned" && !isDone(run);
  const toDo = previous.filter((run) => isAhead(run) && isToDo(run)).length;
  const out = new Set<ScheduledRunDay>();
  const placed = new Set<ScheduledRunDay>();
  const canGo = laid.filter(
    (run) => isToDo(run) && !isScheduledRaceRunDay(run)
  );
  const daysFrom = (a: ScheduledRunDay, b: ScheduledRunDay) =>
    a.date && b.date
      ? Math.abs(
          parseLocalDate(a.date).getTime() - parseLocalDate(b.date).getTime()
        )
      : 0;
  const take = (run: ScheduledRunDay, part: ReturnType<typeof partOf>) => {
    if (placed.has(run) || laid.filter(isToDo).length - out.size <= toDo)
      return;
    const isOther = (other: ScheduledRunDay) =>
      other.templateId === run.templateId ? 0 : 1;
    const [match] = canGo
      .filter((other) => !out.has(other) && partOf(other) === part)
      .sort(
        (a, b) => isOther(a) - isOther(b) || daysFrom(a, run) - daysFrom(b, run)
      );
    if (!match) return;
    out.add(match);
    placed.add(run);
  };
  // The runs cut from the days ahead first: one missed before the cut has no
  // day to give up unless one is still over.
  const ahead = cut.filter(isAhead);
  for (const run of [...ahead, ...cut.filter((run) => !isAhead(run))])
    take(run, partOf(run));
  for (const part of ["easy", "faster"] as const)
    for (const run of ahead) take(run, part);
  return laid.map((run) =>
    out.has(run)
      ? {
          ...run,
          status: "skipped",
          completed: false,
          skipReason: "crowded",
        }
      : run
  );
}

/** Keep the actual sessions the runner has already resolved or explicitly
 * changed. A moved session reserves its original slot as well as its date,
 * so rebuilding cannot quietly add its old slot back as extra training. */
export function preserveEditedRunDays(
  previous: readonly ScheduledRunDay[],
  generated: readonly ScheduledRunDay[],
  manualCompletions: Record<string, ManualCompletion> | undefined,
  today: string,
  /** The plan is a new one: of the week before it, only the runs taken out
   *  of a crowded week count (`keptInFirstWeek`). */
  isNewPlan = false
): ScheduledRunDay[] {
  const isDone = (run: ScheduledRunDay) =>
    !!run.id && !!manualCompletions?.[run.id];
  const retained = previous.filter((run) =>
    isNotThisWeek(run)
      ? run.date && run.date < today
      : !isNewPlan &&
        (getScheduledRunStatus(run) !== "planned" ||
          run.userOverride ||
          run.movedFromDate ||
          isDone(run) ||
          (run.date && run.date < today))
  );
  const reserved = new Set(
    retained.flatMap((run) => [run.date, run.movedFromDate]).filter(Boolean)
  );
  const kept = new Set(retained);
  return [
    ...withCutRunsOut(
      previous.filter((run) => !kept.has(run) || isNotThisWeek(run)),
      generated.filter((run) => !reserved.has(run.date)),
      today,
      isDone
    ),
    ...retained,
  ].sort(
    (a, b) =>
      (a.date ?? "").localeCompare(b.date ?? "") || a.dayIndex - b.dayIndex
  );
}

/** The week a plan is laid over. */
interface KeptWeek {
  runDays: readonly ScheduledRunDay[];
  manualCompletions?: Record<string, ManualCompletion>;
  /** `preserveEditedRunDays`'s. */
  isNewPlan?: boolean;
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
  kept?: KeptWeek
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
        today,
        kept.isNewPlan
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
): KeptWeek {
  return {
    runDays: existing?.runDays ?? [],
    manualCompletions: existing?.manualCompletions,
    ...(!continued && { isNewPlan: true }),
  };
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
  kept?: KeptWeek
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
 * What they took out of a crowded week stays out (`withCutRunsOut`).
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
    ...withCutRunsOut(
      previous.filter((run) => run.date && run.date >= weekStart),
      rebuilt.filter((run) => !run.date || run.date >= today),
      today
    ),
  ].sort(
    (a, b) =>
      (a.date ?? "").localeCompare(b.date ?? "") || a.dayIndex - b.dayIndex
  );
}
