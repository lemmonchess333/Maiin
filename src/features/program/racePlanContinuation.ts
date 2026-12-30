import type {
  ManualCompletion,
  RunPlan,
  ScheduledRunDay,
} from "./programTypes";
import type { DatedRun } from "./layoffDetection";
import { easyInPlaceOf, plainEasy } from "./returnWeek";
import { doneRunIds } from "@/lib/runClaims";
import {
  getScheduledRunStatus,
  isNotThisWeek,
  isScheduledRunCompleted,
} from "@/lib/scheduledRunStatus";
import {
  addLocalDays,
  generateScheduledRunId,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import {
  isLongRunTemplate,
  isRunWalkTemplateId,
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

const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id);

/** What a run is for, as a crowded week ranks them (`crowdedWeek.ts`). */
function partOf(run: ScheduledRunDay): "long" | "faster" | "easy" {
  const template = templateOf(run.userOverride || run.templateId);
  if (template ? isLongRunTemplate(template) : run.type === "long")
    return "long";
  const type = template?.type ?? run.type;
  return type === "tempo" || type === "intervals" ? "faster" : "easy";
}

/** The days between two runs, none where either has no date. */
const daysBetween = (a: ScheduledRunDay, b: ScheduledRunDay) =>
  a.date && b.date
    ? Math.abs(
        parseLocalDate(a.date).getTime() - parseLocalDate(b.date).getTime()
      )
    : 0;

const inDateOrder = (runs: readonly ScheduledRunDay[]) =>
  [...runs].sort(
    (a, b) =>
      (a.date ?? "").localeCompare(b.date ?? "") || a.dayIndex - b.dayIndex
  );

/** What says which of the plan's runs are done. */
export interface DoneRuns {
  manualCompletions?: Record<string, ManualCompletion>;
  /** The saved runs, for a change the person makes to the plan. Absent for
   *  the plan's own rebuild, which lays the week on the days it has. */
  recentRuns?: readonly DatedRun[] | null;
}

/** Whether a run is done: marked by hand, or filled by a saved run as the
 *  week's screens fill it (`doneRunIds`). A saved run leaves its planned run
 *  "planned", so the row alone does not say. */
function doneTest(
  week: readonly ScheduledRunDay[],
  { manualCompletions, recentRuns }: DoneRuns,
  today: string
): (run: ScheduledRunDay) => boolean {
  const done = doneRunIds(week, recentRuns, manualCompletions, today);
  return (run) =>
    isScheduledRunCompleted(getScheduledRunStatus(run)) ||
    (!!run.id && done.has(run.id));
}

/** An easy run on the day of a session the week no longer asks for: the
 *  shortest the plan's week has, and no longer than the session. */
function easyOnDayOf(
  run: ScheduledRunDay,
  week: readonly ScheduledRunDay[]
): ScheduledRunDay {
  const minutes = (id: string) => templateOf(id)?.estimatedDuration ?? 0;
  const [shortest] = week
    .filter((own) => partOf(own) === "easy" && !isScheduledRaceRunDay(own))
    .map((own) => plainEasy(own.templateId))
    .sort((a, b) => minutes(a) - minutes(b));
  const instead = easyInPlaceOf(run.templateId);
  const templateId =
    shortest &&
    (isRunWalkTemplateId(shortest) || minutes(shortest) <= minutes(instead))
      ? shortest
      : instead;
  return {
    id: generateScheduledRunId(
      { dayIndex: run.dayIndex, templateId },
      run.weekKey ?? ""
    ),
    weekKey: run.weekKey,
    date: run.date,
    dayIndex: run.dayIndex,
    templateId,
    type: templateOf(templateId)?.type ?? "easy",
    completed: false,
    status: "planned",
  };
}

/**
 * A week laid again without the long run and the faster sessions already
 * done in it. The new layout has a run for every run of the plan's week, so
 * Saturday's 24 km long run, once run, was asked for again on Sunday when
 * the running days changed. Each one done is one of the new week's: the one
 * the layout has on a day no longer laid, else a run of its kind, the same
 * session and the nearest day first, which comes out. Its day is left free,
 * or takes an easy run where the week would otherwise ask for fewer runs
 * than the `toDo` it stands in for. An easy run done takes none out, and
 * nothing takes out a race.
 */
function withoutDoneSessions(
  laid: readonly ScheduledRunDay[],
  week: {
    /** The whole week as the plan makes it. */
    generated: readonly ScheduledRunDay[];
    done: readonly ScheduledRunDay[];
    /** How many runs were still to do on the days laid again. */
    toDo: number;
  }
): ScheduledRunDay[] {
  // Sunday's long run done on Monday (D4) was last week's.
  const done = week.done.filter((run) => !run.carried);
  const out: ScheduledRunDay[] = [];
  for (const part of ["long", "faster"] as const) {
    const ofPart = (run: ScheduledRunDay) =>
      partOf(run) === part && !isScheduledRaceRunDay(run);
    // A run laid on the day of one done is what that day's run fills.
    const open = laid.filter(
      (run) => ofPart(run) && !done.some((own) => own.date === run.date)
    );
    const again = done.filter(ofPart);
    const over =
      again.length - (week.generated.filter(ofPart).length - open.length);
    for (const run of again.slice(0, Math.max(0, over))) {
      const isOther = (other: ScheduledRunDay) =>
        other.templateId === run.templateId ? 0 : 1;
      const [match] = open
        .filter((other) => !out.includes(other))
        .sort(
          (a, b) =>
            isOther(a) - isOther(b) || daysBetween(a, run) - daysBetween(b, run)
        );
      if (match) out.push(match);
    }
  }
  if (out.length === 0) return [...laid];
  const short = Math.max(0, week.toDo - (laid.length - out.length));
  // The latest first, furthest from what was done.
  const easy = new Set(inDateOrder(out).reverse().slice(0, short));
  return laid.flatMap((run) =>
    easy.has(run)
      ? [easyOnDayOf(run, week.generated)]
      : out.includes(run)
        ? []
        : [run]
  );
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
  isDone: (run: ScheduledRunDay) => boolean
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
  const take = (run: ScheduledRunDay, part: ReturnType<typeof partOf>) => {
    if (placed.has(run) || laid.filter(isToDo).length - out.size <= toDo)
      return;
    const isOther = (other: ScheduledRunDay) =>
      other.templateId === run.templateId ? 0 : 1;
    const [match] = canGo
      .filter((other) => !out.has(other) && partOf(other) === part)
      .sort(
        (a, b) =>
          isOther(a) - isOther(b) || daysBetween(a, run) - daysBetween(b, run)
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

/** The week a plan is laid over. */
export interface KeptWeek extends DoneRuns {
  runDays: readonly ScheduledRunDay[];
  /** The plan is a new one: of the week before it, only the runs taken out
   *  of a crowded week, and the sessions already done, count
   *  (`keptInFirstWeek`). */
  isNewPlan?: boolean;
}

/**
 * The generated week from today on, with the sessions the runner has already
 * resolved or changed by hand kept in it. A moved session reserves its
 * original slot as well as its date, so rebuilding cannot quietly add its old
 * slot back as extra training. A long run or a faster session already done
 * this week is not asked for again (`withoutDoneSessions`).
 *
 * The race is the plan's own. No kept run takes its day: a race put a day
 * sooner, onto a run swapped, skipped or moved, left a plan with no race in
 * it. Nor is one still to do kept for after it, or a race kept on the date it
 * was moved from: marked as not started and then given a new date, it had
 * the week read as out of date on every opening until Monday.
 */
export function preserveEditedRunDays(
  { runDays: previous, manualCompletions, recentRuns, isNewPlan }: KeptWeek,
  /** The whole week as the plan makes it, the days before today included. */
  generated: readonly ScheduledRunDay[],
  today: string
): ScheduledRunDay[] {
  const isAhead = (run: ScheduledRunDay) => !run.date || run.date >= today;
  const isDone = doneTest(previous, { manualCompletions, recentRuns }, today);
  const raceDay = generated.find(isScheduledRaceRunDay)?.date;
  const givesWay = (run: ScheduledRunDay) =>
    isScheduledRaceRunDay(run)
      ? run.date !== raceDay
      : !!raceDay &&
        !!run.date &&
        (run.date === raceDay || (run.date > raceDay && !isDone(run)));
  const retained = previous.filter((run) =>
    isNotThisWeek(run)
      ? !isAhead(run)
      : !isNewPlan &&
        (!isAhead(run) ||
          (!givesWay(run) &&
            (getScheduledRunStatus(run) !== "planned" ||
              !!run.userOverride ||
              !!run.movedFromDate ||
              isDone(run))))
  );
  const taken = new Set(retained.map((run) => run.date));
  const left = new Set(retained.map((run) => run.movedFromDate));
  const kept = new Set(retained);
  const replaced = previous.filter((run) => !kept.has(run));
  const laid = withoutDoneSessions(
    generated.filter(
      (run) =>
        isAhead(run) &&
        !(run.date && taken.has(run.date)) &&
        // A run moved off race day leaves the day to the race.
        (isScheduledRaceRunDay(run) || !(run.date && left.has(run.date)))
    ),
    {
      generated,
      done: previous.filter(isDone),
      toDo: replaced.filter(
        (run) =>
          isAhead(run) &&
          getScheduledRunStatus(run) === "planned" &&
          !isDone(run)
      ).length,
    }
  );
  return inDateOrder([
    ...withCutRunsOut(
      previous.filter((run) => !kept.has(run) || isNotThisWeek(run)),
      laid,
      today,
      isDone
    ),
    ...retained,
  ]);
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
  return kept
    ? preserveEditedRunDays(kept, generated, today)
    : generated.filter((run) => !run.date || run.date >= today);
}

/** What the first week of a race plan keeps of the plan before it: a
 *  continuing plan's days, and of any other only the runs taken out of a
 *  crowded week (D1) and what `recentRuns` say is done of it. What someone
 *  said of this week holds whichever race it is for: moving it by more than
 *  a month put the runs back. */
export function keptInFirstWeek(
  existing:
    | {
        runDays?: readonly ScheduledRunDay[];
        manualCompletions?: Record<string, ManualCompletion>;
      }
    | null
    | undefined,
  continued: RunPlan | undefined,
  recentRuns: readonly DatedRun[] | null | undefined
): KeptWeek {
  return {
    runDays: existing?.runDays ?? [],
    manualCompletions: existing?.manualCompletions,
    recentRuns,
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
  const nextWeek = localDateString(
    addLocalDays(parseLocalDate(week.weekStart), 7)
  );
  const isOfNextWeek = (run: ScheduledRunDay) =>
    !!run.date && run.date >= nextWeek && run.weekKey !== week.weekStart;
  const keptOf = (isInWeek: (run: ScheduledRunDay) => boolean) =>
    kept && { ...kept, runDays: kept.runDays.filter(isInWeek) };
  // This week's kept days only, as the rollover's own rebuild keeps. A plan
  // saved before its week rolled kept last week's runs beside this week's,
  // and the plan's week was then read from the first of them: the count
  // stayed a week ahead for good, and lifts went into taper or race week
  // weeks early (engine audit, 30 November 2026, K2).
  const runDays = planWeekFromToday(
    generated,
    today,
    keptOf(
      (run) => (!run.date || run.date >= week.weekStart) && !isOfNextWeek(run)
    )
  );
  // A lead-in holds only the days from today, so an empty one is a week
  // with none of its run days left too.
  if (runDays.length > 0 || (generated.length === 0 && !plan.leadInWeek))
    return { plan, runDays, weekStart: week.weekStart };
  const next = generate({ currentDate: nextWeek, weekStart: nextWeek });
  // A plan made at the weekend is in next week already. One run of it
  // changed was all a second save left of its first week.
  return {
    plan: next,
    runDays: planWeekFromToday(
      next.weeks[0] ?? [],
      nextWeek,
      keptOf(isOfNextWeek)
    ),
    weekStart: nextWeek,
  };
}

/**
 * A week rebuilt by a change to its layout (Run19): the days already gone
 * stay as they were, and the rebuilt week runs from today. Unlike the
 * plan's save (`planWeekFromToday`), nothing still to do is kept: the new
 * layout decides those days, and the person's swaps follow them by weekday.
 * A run already done stays on its day, and its long run or faster session is
 * not asked for again (`withoutDoneSessions`). What they took out of a
 * crowded week stays out (`withCutRunsOut`). A day from another week isn't
 * this week's.
 */
export function rebuiltWeekFromToday(
  previous: { runDays?: readonly ScheduledRunDay[] } & DoneRuns,
  rebuilt: readonly ScheduledRunDay[],
  today: string,
  weekStart: string
): ScheduledRunDay[] {
  const weekEnd = localDateString(addLocalDays(parseLocalDate(weekStart), 7));
  const week = (previous.runDays ?? []).filter(
    (run) => run.date && run.date >= weekStart && run.date < weekEnd
  );
  const isAhead = (run: ScheduledRunDay) => !run.date || run.date >= today;
  const isDone = doneTest(week, previous, today);
  const kept = week.filter((run) => !isAhead(run) || isDone(run));
  const keptDays = new Set(kept.map((run) => run.date));
  const laid = withoutDoneSessions(
    rebuilt.filter((run) => isAhead(run) && !keptDays.has(run.date)),
    {
      generated: rebuilt,
      done: week.filter(isDone),
      toDo: week.filter(
        (run) =>
          isAhead(run) &&
          getScheduledRunStatus(run) === "planned" &&
          !isDone(run)
      ).length,
    }
  );
  return inDateOrder([...kept, ...withCutRunsOut(week, laid, today, isDone)]);
}
