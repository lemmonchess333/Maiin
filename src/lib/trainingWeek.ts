/**
 * The training week: what was done and what was planned, Monday to Sunday,
 * from the day the account began.
 *
 * Every count of a week's sessions reads it (App1 Q14: "every weekly
 * count comes from one module"), so no two screens can count one week
 * two ways:
 *
 *   - Home's "This week" (`weekSummary.ts`), both finish screens' "Your
 *     week so far" and the run finish screen's plan row (`useWeekPulse`),
 *     and the weekly review (`useWeeklyReview`): `trainingWeek`, through
 *     the week's layout wherever its days are drawn too (`liftsBesideDays`);
 *   - a free run's hero line ("12.4 km this week", `homeHero.ts`), the
 *     Following feed's week card (`personalTrajectory.ts`), the weekly
 *     challenge's own lifts (`myWeekLifts.ts`) and Train's free-running
 *     week (`ProgrammeRunSection`): `weekDone`;
 *   - a weekly running goal's runs and minutes (`nonRaceGoal.ts`):
 *     `weekRunsThatCount`;
 *   - an anniversary's 50th and 100th session (`anniversaries.ts`):
 *     `countedSessions`, the sessions the week's done counts count, ever;
 *   - the league's planned sessions: `functions/lib/leaguePlanned.js`, a
 *     server copy pinned by leaguePlanned.cross.test.ts, but for one rule
 *     of its own: a run taken out of a crowded week stays in it, and so do
 *     the lifts of an illness, or a tap would raise a score among strangers
 *     (D1, D2). The league's done
 *     count (`functions/lib/weekTally.js`) counts recorded sessions only,
 *     and weekTally.cross.test.ts pins it to `weekDone` for them.
 *
 * A food day is the same kind of rule, in `foodDay.ts`.
 * `oneWeekCountGuard.test.ts` fails on a new counter written elsewhere.
 *
 *   lifts done     sessions saved for a day in the week, planned or not:
 *                  a session on a rest day happened
 *   lifts planned  the schedule's lift days from the start day; none when
 *                  the schedule plans no lifting. Race week counts only
 *                  what it asks for (TrainWk1, the owner's call (b)): read
 *                  in the plan's own week, on a day of race week or one of
 *                  a race's rest days, the lifts the plan has skipped are
 *                  the ones the app rested before the race, and are not
 *                  planned (`liftsAsked`). Nor are the lifting days an
 *                  illness held off (D2, `offOn`)
 *   runs done      runs that count (`isVolumeEligible`, the rule every run
 *                  total uses, so a run saved anyway counts nowhere) on a
 *                  day in the week, and planned runs marked done by hand on
 *                  a day with no such run
 *   runs planned   the plan's run days in the week, from the start day,
 *                  and for a week the plan has rolled past, its run days
 *                  as it ended (`runWeekHistory`), so Monday's review says
 *                  what Sunday's Home said. A run the person took out of a
 *                  crowded week is not one the week plans (D1,
 *                  `isNotThisWeek`). A free runner's plan has none,
 *                  so their week is done-only (Run9a, Rev1): there is no
 *                  target to count against
 *   km             the runs that count
 *
 * A run belongs to the day it started (Lift3, `SavedRun.day`). A planned
 * run sits on the date the plan holds it on, so a run moved to another day
 * is planned, and done, on that day.
 */
import type {
  ManualCompletion,
  ProgramState,
  RunPlan,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import { isRaceRestDay } from "@/features/program/raceRest";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  weekPosition,
} from "./dateHelpers";
import { isLegacyCompleted, isNotThisWeek } from "./scheduledRunStatus";
import { beforeStart, scheduledDaysSinceStart, startDayKey } from "./startDay";
import { resolveRunDayForDate, weekScheduleFor } from "./trainingResolver";
import { offOn } from "./runPause";
import { isVolumeEligible, type RunRecord } from "./runStatsEligibility";
import { weekDays, weekRunsThatCount, type WeekRun } from "./weekRuns";

// The week's days and its runs that count live in weekRuns.ts, which reads no
// plan, so a module the profile type reaches (nonRaceGoal.ts) can use them
// without an import cycle back to auth.tsx through trainingResolver.
export { weekDays, weekRunsThatCount, type WeekRun };

export interface WeekCount {
  done: number;
  /** Null when nothing is planned: the count is done-only. */
  planned: number | null;
}

export interface TrainingWeek {
  /** The week's Monday, "yyyy-MM-dd". */
  weekKey: string;
  lifts: WeekCount;
  runs: WeekCount & {
    /** Kilometres the runs that count covered, to one decimal. */
    km: number;
  };
}

export interface TrainingWeekInput {
  /** The week's Monday, "yyyy-MM-dd". */
  weekKey: string;
  /** The schedule's fields, and when the account began. */
  profile:
    | (NonNullable<Parameters<typeof weekScheduleFor>[0]> & {
        createdAt?: unknown;
      })
    | null
    | undefined;
  programState:
    | {
        runDays?: ScheduledRunDay[];
        manualCompletions?: Record<string, ManualCompletion>;
        /** The week's lifts, read for the ones skipped in race week. */
        workouts?: readonly { completed?: boolean; skipped?: boolean }[];
        raceWeek?: ProgramState["raceWeek"];
        runPlan?: Pick<RunPlan, "mode" | "raceGoal" | "pause"> | null;
        /** The days the plan held off (`offOn`). */
        runsOff?: ProgramState["runsOff"];
        /** The week the plan's lifts are for: its marks are that week's. */
        liftWeekKey?: string;
        /** Run weeks as they ended, read for a week the plan has rolled
         *  past (`runWeekOf`). */
        runWeekHistory?: ReadonlyArray<{
          weekKey: string;
          runDays: ScheduledRunDay[];
          manualCompletions?: Record<string, ManualCompletion>;
        }>;
        weekHistory?: ReadonlyArray<{
          weekKey?: string;
          restedLifts?: number;
          workouts: ReadonlyArray<unknown>;
        }>;
      }
    | null
    | undefined;
  /** Saved lift sessions, by the day each belongs to. */
  workouts: readonly { date: string }[];
  runs: readonly WeekRun[];
  /**
   * When the week is read. An older plan's undated run days belong to the
   * week the plan was generated for, which is this one; and the plan's
   * skipped lifts are race week's rested ones only on a day of its week.
   */
  now?: Date;
}

/**
 * The saved sessions a count of sessions counts: every saved lift (a
 * session on a rest day happened), and every run that counts
 * (`isVolumeEligible`, so a run saved anyway counts nowhere). The week's
 * done counts are these, in its seven days; an anniversary's 50th and
 * 100th session are these, ever (App1 Q58).
 */
export function countedSessions<
  W extends { date: string },
  R extends RunRecord,
>(
  workouts: readonly W[],
  runs: readonly R[]
): { lifts: readonly W[]; runs: R[] } {
  return { lifts: workouts, runs: runs.filter((run) => isVolumeEligible(run)) };
}

/** The week's sessions done, and the distance its runs covered. */
export interface WeekDone {
  lifts: number;
  runs: number;
  /** Metres the runs that count covered. */
  metres: number;
}

/** What `weekDone` reads: the week and its sessions, and the plan, whose
 *  runs marked done by hand count too. Without a plan, only what was
 *  recorded counts. */
export type WeekDoneInput = Omit<
  TrainingWeekInput,
  "profile" | "programState"
> & {
  profile?: TrainingWeekInput["profile"];
  programState?: TrainingWeekInput["programState"];
};

/**
 * The plan's runs for a week and the ones marked done by hand: the plan's
 * own, or for a week it has rolled past, the week as it ended
 * (`runWeekHistory`, kept by the rollover). Read from the plan alone, the
 * review's Monday count of last week found the new week's run days: Sunday's
 * "2 of 3 runs" became "2 runs", and a run marked done by hand went
 * uncounted (engine audit, 30 November 2026, C6). A mark made after the
 * rollover, on a day the plan still names, counts too. An undated run day
 * belongs to the week its run days are for.
 */
function runWeekOf(
  weekKey: string,
  programState: TrainingWeekInput["programState"],
  now: Date
): {
  runDays: ScheduledRunDay[] | undefined;
  planWeekKey: string;
  manual: Record<string, ManualCompletion>;
} {
  const manual = programState?.manualCompletions ?? {};
  const ended = programState?.runWeekHistory?.find(
    (week) => week.weekKey === weekKey
  );
  return ended
    ? {
        runDays: ended.runDays,
        planWeekKey: ended.weekKey,
        manual: { ...ended.manualCompletions, ...manual },
      }
    : {
        runDays: programState?.runDays,
        planWeekKey: localWeekKey(now),
        manual,
      };
}

/** The plan's runs in the week: each day from the start day that the plan
 *  holds a run on. */
function plannedRunDays(
  days: readonly string[],
  runWeek: ReturnType<typeof runWeekOf>,
  startKey: string | null
): { date: string; runDay: ScheduledRunDay }[] {
  const planned: { date: string; runDay: ScheduledRunDay }[] = [];
  for (const date of days) {
    if (beforeStart(date, startKey)) continue;
    const runDay = resolveRunDayForDate(
      date,
      runWeek.runDays,
      runWeek.planWeekKey
    );
    if (runDay) planned.push({ date, runDay });
  }
  return planned;
}

function countDone(
  days: readonly string[],
  workouts: readonly { date: string }[],
  runs: readonly WeekRun[],
  plannedRuns: readonly { date: string; runDay: ScheduledRunDay }[],
  manual: Record<string, ManualCompletion>
): WeekDone {
  const inWeek = (day: string) => day >= days[0] && day <= days[6];
  const sessions = countedSessions(
    workouts.filter((w) => inWeek(w.date)),
    runs.filter((run) => inWeek(run.day))
  );
  const counted = sessions.runs;
  const doneByHand = runsDoneByHand(plannedRuns, manual, counted).length;
  return {
    lifts: sessions.lifts.length,
    runs: counted.length + doneByHand,
    metres: counted.reduce((sum, run) => sum + (run.distance ?? 0), 0),
  };
}

/**
 * The planned runs marked done by hand, by their id or by a status from
 * before the marks, on a day with no run that counts: a run the week
 * counts without a run behind it. A run the day before, on a day the plan
 * held none, stands for the mark, which is not counted again: someone who
 * ran a day early and marked the planned day done ran once, where the
 * week counted twice (engine audit, 30 November 2026, C2). The day before,
 * as the claim map takes a run the day after; the run itself is never
 * claimed for the day early by the app (PR-J-Q1 P1), only counted once.
 * Nor is a mark that names the run it was paired with ("Count Monday's run
 * for this", Eng2 call 2) while that run is one the week counts.
 */
function runsDoneByHand(
  plannedRuns: readonly { date: string; runDay: ScheduledRunDay }[],
  manual: Record<string, ManualCompletion>,
  counted: readonly WeekRun[]
): { date: string; runDay: ScheduledRunDay }[] {
  const daysWithARun = new Set(counted.map((run) => run.day));
  const countedIds = new Set(counted.map((run) => run.id));
  const plannedDays = new Set(plannedRuns.map(({ date }) => date));
  const ranTheDayBefore = (date: string) => {
    const before = localDateString(addLocalDays(parseLocalDate(date), -1));
    return daysWithARun.has(before) && !plannedDays.has(before);
  };
  const pairedWithACountedRun = (mark: ManualCompletion | undefined) =>
    !!mark?.savedRunId && countedIds.has(mark.savedRunId);
  return plannedRuns.filter(
    ({ date, runDay }) =>
      ((runDay.id !== undefined &&
        !!manual[runDay.id] &&
        !pairedWithACountedRun(manual[runDay.id])) ||
        isLegacyCompleted(runDay.status)) &&
      !daysWithARun.has(date) &&
      !ranTheDayBefore(date)
  );
}

/**
 * The week's sessions done, counted as `trainingWeek` counts them, for a
 * screen that shows what was done and not the plan beside it.
 */
export function weekDone({
  weekKey,
  profile = null,
  programState = null,
  workouts,
  runs,
  now = new Date(),
}: WeekDoneInput): WeekDone {
  const days = weekDays(weekKey);
  const runWeek = runWeekOf(weekKey, programState, now);
  return countDone(
    days,
    workouts,
    runs,
    plannedRunDays(days, runWeek, startDayKey(profile?.createdAt)),
    runWeek.manual
  );
}

/**
 * The days of the week whose planned run was marked done by hand and is
 * counted so, with no run behind it: the runs a picture of the week's
 * sessions would otherwise be short of.
 */
export function runDaysMarkedDone({
  weekKey,
  profile = null,
  programState = null,
  workouts,
  runs,
  now = new Date(),
}: WeekDoneInput): string[] {
  const days = weekDays(weekKey);
  const runWeek = runWeekOf(weekKey, programState, now);
  const inWeek = runs.filter((run) => run.day >= days[0] && run.day <= days[6]);
  return runsDoneByHand(
    plannedRunDays(days, runWeek, startDayKey(profile?.createdAt)),
    runWeek.manual,
    countedSessions(workouts, inWeek).runs
  ).map(({ date }) => date);
}

export function trainingWeek({
  weekKey,
  profile,
  programState,
  workouts,
  runs,
  now = new Date(),
}: TrainingWeekInput): TrainingWeek {
  const days = weekDays(weekKey);
  const startKey = startDayKey(profile?.createdAt);

  // A lifting day an illness held off is not one the week asks for (D2).
  const schedule = weekScheduleFor(profile).filter(
    ({ day }) =>
      !offOn(
        programState,
        localDateString(
          addLocalDays(parseLocalDate(weekKey), weekPosition(day))
        )
      ).lifts
  );
  const liftDays = scheduledDaysSinceStart(
    schedule,
    ["lift", "both"],
    weekKey,
    startKey
  );
  const runWeek = runWeekOf(weekKey, programState, now);
  const plannedRuns = plannedRunDays(days, runWeek, startKey);
  const done = countDone(days, workouts, runs, plannedRuns, runWeek.manual);

  const liftsPlanned = liftsAsked(liftDays, programState, weekKey, now);
  const runsPlanned = plannedRuns.filter(
    ({ runDay }) => !isNotThisWeek(runDay)
  ).length;
  return {
    weekKey,
    lifts: {
      done: done.lifts,
      planned: liftsPlanned > 0 ? liftsPlanned : null,
    },
    runs: {
      done: done.runs,
      planned: runsPlanned > 0 ? runsPlanned : null,
      km: Math.round(done.metres / 100) / 10,
    },
  };
}

/**
 * The week's lifts as a screen gives them beside its days (`layOutWeek`).
 * An account begun mid-week is asked for its lift days left, and Home still
 * offers it a first workout on a rest day: that one and the lifts laid on
 * the days left were three sessions over a count of two, "Lifts 3 of 2" by
 * Friday. In that week a plan's lift done over the lift days left is one
 * more in the total, up to the plan's own. It stands from then on: read
 * from the lifts done and still to come, it went down a day after a missed
 * one, and "2 of 2" said the week was finished. The league keeps
 * `trainingWeek`'s own total, so a workout on a rest day never asks anyone
 * for more.
 */
export function liftsBesideDays(
  lifts: WeekCount,
  {
    weekKey,
    startKey,
    inPlan,
    days,
  }: {
    weekKey: string;
    startKey: string | null;
    /** The plan's lifts for the week, less the ones a race rests. */
    inPlan: number;
    /** The plan's lifts on each of the week's days: done, and every one. */
    days: readonly { liftDay: boolean; done: number; laid: number }[];
  }
): WeekCount {
  const beganMidWeek =
    startKey !== null && startKey > weekKey && startKey <= weekDays(weekKey)[6];
  if (!beganMidWeek || lifts.planned === null) return lifts;
  const sum = (of: (day: (typeof days)[number]) => number) =>
    days.reduce((total, day) => total + of(day), 0);
  const over = sum((day) => Math.max(0, day.done - (day.liftDay ? 1 : 0)));
  return {
    ...lifts,
    planned: Math.max(
      lifts.planned,
      Math.min(inPlan, lifts.planned + over),
      // One under way on a rest day is on its day already.
      sum((day) => day.laid)
    ),
  };
}

/**
 * Whether every run the week missed is one the person set aside: skipped on
 * the day, or cut from a crowded week (D3). The Monday check leaves those
 * out of what the week asked for (`_plannedRunsInWeek` in
 * functions/lib/fellBehindWeek.js), so it asks nothing about them, and the
 * review says a quieter week. False for a week with none skipped, or whose
 * skipped runs were made up on other days.
 */
export function missedOnlySkippedRuns({
  weekKey,
  profile,
  programState,
  workouts,
  runs,
  now = new Date(),
}: TrainingWeekInput): boolean {
  const days = weekDays(weekKey);
  const runWeek = runWeekOf(weekKey, programState, now);
  const planned = plannedRunDays(
    days,
    runWeek,
    startDayKey(profile?.createdAt)
  );
  const kept = planned.filter(({ runDay }) => runDay.status !== "skipped");
  if (kept.length === planned.length) return false;
  const done = countDone(days, workouts, runs, planned, runWeek.manual).runs;
  return done >= kept.length && done < planned.length;
}

/**
 * The week's planned lifts, with race week counting only what it asks for
 * (TrainWk1, the owner's call (b)): a lift the app rests before a race is
 * not planned, so the week is not short of sessions it never asked for.
 *
 * The app rests them by skipping them: race week's rollover keeps one
 * session and skips the rest (`raceWeekSession`), and from two days before
 * a race the sessions not done yet are skipped (`raceRestSkips`). The plan
 * keeps no record of who skipped a lift, so on a day of race week, or on
 * one of a race's rest days, every lift skipped and not done is one the
 * app rested, as `layOutWeek`'s Rest before your race group reads them.
 * Only the plan's own week holds those marks: a week read on another day
 * (last week's review), or a plan not yet rolled over to the week (its
 * `liftWeekKey` another week's, as on a Monday before the rollover),
 * counts its lift days. What race week keeps is the plan's lifts not
 * rested, never more than the week's lift days.
 */
function liftsAsked(
  liftDays: number,
  programState: TrainingWeekInput["programState"],
  weekKey: string,
  now: Date
): number {
  if (
    liftDays <= 0 ||
    weekKey !== localWeekKey(now) ||
    programState?.liftWeekKey !== weekKey
  ) {
    if (liftDays > 0) {
      const archived = programState?.weekHistory?.find(
        (h) => h.weekKey === weekKey
      );
      if (archived?.restedLifts && archived.restedLifts > 0) {
        return Math.max(
          0,
          Math.min(liftDays, archived.workouts.length - archived.restedLifts)
        );
      }
    }
    return liftDays;
  }
  if (
    programState?.raceWeek !== "race" &&
    !isRaceRestDay(programState?.runPlan, localDateString(now))
  )
    return liftDays;
  const lifts = programState?.workouts ?? [];
  const rested = lifts.filter((day) => day.skipped && !day.completed).length;
  return rested > 0 ? Math.min(liftDays, lifts.length - rested) : liftDays;
}
