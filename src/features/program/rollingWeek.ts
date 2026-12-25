import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
  wholeWeeksBetween,
} from "@/lib/dateHelpers";
import { carryCompletionsAcrossRegen } from "@/lib/runCompletionCarry";
import { planningEasyPaceSPerKm } from "@/lib/runPaces";
import { getWeeklyRunTarget, type ScheduleDay } from "@/lib/scheduleUtils";
import {
  doneByHand,
  readReturn,
  recentPace,
  withCarriedLongRuns,
  type ComingBack,
  type DatedRun,
  type LayoffClass,
  type PlannedRunsRecord,
} from "./layoffDetection";
import {
  cameThroughStarter,
  keptBeginnerQualityWeek,
  profileNewRunnerUntil,
  runWalkProgressFor,
} from "./newRunner";
import type {
  ManualCompletion,
  RunPlan,
  ScheduledRunDay,
} from "./programTypes";
import { raceWeekFromToday } from "./racePlanContinuation";
import { rebuiltForReturn, returnWeekOf } from "./returnWeek";
import { plannedMinutes } from "./sessionDose";
import type { RollingGoal } from "./rollingPlan";
import {
  DONE_RUNG_SHARE,
  longRunKmHeld,
  type RunningBaseline,
} from "./runningBaseline";
import type { RunTimeLimits } from "./runTimeLimits";
import {
  generateRollingPlan,
  rollingQualityWaits,
  runTuningFromProfile,
  type RunTuning,
} from "./runScheduler";
import { isRollingStepBack } from "./runPlanTiming";
import { tuningEffectOf, type TuningEffect } from "./tuningEffect";

/** A plan with no race date (Run24 (3)) at its week `planWeek`, the week
 *  starting `weekKey`. */
export function rollingRunPlan(
  goal: RollingGoal,
  planWeek: number,
  weekKey: string
): RunPlan {
  return {
    mode: "rolling",
    rollingGoal: goal,
    currentWeek: Math.max(0, Math.trunc(planWeek)),
    rollingWeekKey: weekKey,
  };
}

/** What a plan's weeks take from the runner, whichever site builds them:
 *  Pgm6's knobs, the confirmed easy pace (RUN-EV-08), the time limits, the
 *  starting point and a new runner's first weeks. */
export interface RollingRunner {
  tuning: RunTuning;
  easyPaceSPerKm: number | null;
  runningBaseline: RunningBaseline | null;
  runTimeLimits: RunTimeLimits | null;
  newRunnerUntil: string | null;
  /** Run24 (8): came through the starter goal (`cameThroughStarter`). */
  cameThroughStarter?: boolean;
}

/** The runner as the profile has them; `tuning` when a save is newer than
 *  the profile (`RefreshRunScheduleOverrides.tuning`). */
export function rollingRunnerOf(
  profile: UserProfile,
  tuning?: RunTuning
): RollingRunner {
  return {
    tuning: tuning ?? runTuningFromProfile(profile),
    easyPaceSPerKm: planningEasyPaceSPerKm(profile.runFitness),
    runningBaseline: profile.runningBaseline ?? null,
    runTimeLimits: profile.runTimeLimits ?? null,
    newRunnerUntil: profileNewRunnerUntil(profile),
    cameThroughStarter: cameThroughStarter(profile),
  };
}

/** The week a plan's runs are laid on, as the profile has it: its days and
 *  how many of them run. The rollover (`nextRunWeek`) and the weeks ahead
 *  (`rollingWeeksFrom`) both read it here, so they build the same weeks. */
export function rollingLayoutOf(profile: UserProfile): {
  weekSchedule: ScheduleDay[];
  weeklyRunDays: number;
} {
  return {
    weekSchedule: profile.weekSchedule ?? [],
    weeklyRunDays: getWeeklyRunTarget(profile) || 3,
  };
}

/**
 * A plan's coming weeks, as the rollover will build each one when the
 * calendar reaches it (`nextRunWeek`): one pass of the generator from week
 * `planWeek`, the week starting `weekStart`, `count` weeks. The generator
 * builds a plan from its first week every time, so one pass and a week at
 * a time give the same weeks for weeks after today
 * (`rollingWeeksAhead.test.ts` holds them to the rollover's). Their runs
 * are not done yet, so a running starting point climbs them by the
 * calendar, from the runs read on `recentRunsAsOf`.
 */
export function rollingWeeksFrom(input: {
  profile: UserProfile;
  goal: RollingGoal;
  planWeek: number;
  /** A Monday after `recentRunsAsOf`'s week. */
  weekStart: string;
  count: number;
  recentLayoff: LayoffClass;
  recentRuns: readonly DatedRun[] | null;
  recentRunsAsOf: string;
  /** Eng1 call 14: the day a new runner's first weeks end as the plan has
   *  moved it (`planNewRunnerUntil`); absent, the calendar's. */
  newRunnerUntil?: string | null;
  /** A3: the day their build counts from (`planNewRunnerBuildFrom`). */
  newRunnerBuildFrom?: string | null;
  /** Run24 (8): the plan's first quality week (`RunPlan.qualityFrom`). */
  qualityFrom?: string | null;
  /** A2: the return the runs show (`readReturn`). */
  comingBack?: ComingBack | null;
  returnRuns?: readonly DatedRun[] | null;
}): ScheduledRunDay[][] {
  const runner = rollingRunnerOf(input.profile);
  return generateRollingPlan({
    goal: input.goal,
    ...rollingLayoutOf(input.profile),
    currentDate: input.weekStart,
    weekStart: input.weekStart,
    planWeek: input.planWeek,
    weeks: input.count,
    recentLayoff: input.recentLayoff,
    tuning: runner.tuning,
    easyPaceSPerKm: runner.easyPaceSPerKm,
    runningBaseline: runner.runningBaseline,
    runTimeLimits: runner.runTimeLimits,
    newRunnerUntil:
      input.newRunnerUntil === undefined
        ? runner.newRunnerUntil
        : input.newRunnerUntil,
    newRunnerBuildFrom: input.newRunnerBuildFrom,
    cameThroughStarter: runner.cameThroughStarter === true,
    qualityFrom: input.qualityFrom ?? null,
    recentRuns: input.recentRuns,
    recentRunsAsOf: input.recentRunsAsOf,
    comingBack: input.comingBack,
    returnRuns: input.returnRuns,
  });
}

/** The weeks a tuning choice is weighed over: three of the plan's four-week
 *  cycles, so every session of a goal's rotation comes round. */
const TUNING_WEEKS = 12;

/**
 * B8: what each of Pgm6's choices does to a plan with no race date, over its
 * next twelve weeks from `planWeek` (`tuningEffectOf`).
 */
export function rollingTuningEffect(input: {
  runner: RollingRunner;
  goal: RollingGoal;
  planWeek: number;
  weekSchedule: ScheduleDay[];
  weeklyRunDays: number;
  /** Run24 (8): the plan's first quality week (`RunPlan.qualityFrom`). */
  qualityFrom?: string | null;
  /** Local "YYYY-MM-DD", today. */
  today: string;
  recentLayoff: LayoffClass;
  recentRuns: readonly DatedRun[] | null;
  /** A long run's kilometres in the reader's unit ("10 km"). */
  distance: (km: number) => string;
}): TuningEffect {
  const { runner } = input;
  return tuningEffectOf({
    tuning: runner.tuning,
    weeksAt: (tuning) =>
      generateRollingPlan({
        ...runner,
        goal: input.goal,
        tuning,
        weekSchedule: input.weekSchedule,
        weeklyRunDays: input.weeklyRunDays,
        currentDate: input.today,
        weekStart: localWeekKey(parseLocalDate(input.today)),
        planWeek: input.planWeek,
        qualityFrom: input.qualityFrom ?? null,
        weeks: TUNING_WEEKS,
        recentLayoff: input.recentLayoff,
        recentRuns: input.recentRuns,
      }),
    hasRaceDate: false,
    shortRunway: false,
    keepsLongRun:
      input.goal === "keep_fit" &&
      runner.runningBaseline?.experience === "regular",
    runDays: input.weeklyRunDays,
    longestRun: (weeks) => {
      const km = Math.max(0, ...weeks.map(longRunKmOf));
      return km > 0 ? input.distance(km) : null;
    },
  });
}

/** How far setup reads the plan it is about to save: past the climb of the
 *  smallest starting point's runs. */
const SETUP_WEEKS = 16;

/** The plan the run plan editor is about to save, with no race date: its
 *  weeks from the one `weekStart` starts, each one whole. */
export const rollingEditorWeeks = (
  input: Omit<Parameters<typeof rollingTuningEffect>[0], "distance">
): ScheduledRunDay[][] => {
  const weekStart = localWeekKey(parseLocalDate(input.today));
  const { runner, today, ...rest } = input;
  return generateRollingPlan({
    ...runner,
    ...rest,
    currentDate: weekStart,
    weekStart,
    qualityFrom: input.qualityFrom ?? null,
    weeks: SETUP_WEEKS,
    recentRunsAsOf: today,
  });
};

/** A plan with no race date as setup is about to save it: its first weeks,
 *  each one whole, whatever day of the week it is made on. */
export const rollingSetupWeeks = (
  profile: UserProfile,
  goal: RollingGoal,
  today: string
): ScheduledRunDay[][] =>
  rollingWeeksFrom({
    profile,
    goal,
    planWeek: 0,
    weekStart: localWeekKey(parseLocalDate(today)),
    count: SETUP_WEEKS,
    recentLayoff: "none",
    recentRuns: null,
    recentRunsAsOf: today,
  });

/** How far into a goal's weeks a switch looks for the runner's level: past
 *  every goal's climb to its horizon. */
const LEVEL_SEARCH_WEEKS = 30;

/** The longest long run a week holds, in km; 0 when it holds none. One by
 *  time counts too (`longRunKmHeld`). */
export const longRunKmOf = (week: readonly ScheduledRunDay[]): number =>
  Math.max(0, ...week.map(longRunKmHeld));

/**
 * The week of `goal`'s plan a runner switching to it from another goal
 * with no race date starts at (Eng2 call 1): the first of its weeks, not a
 * lighter one, at the longest long run of its own no longer than the one
 * the plan they leave holds, so the new goal starts where they are, not at
 * its opening; at its own peak when the run held is past it.
 * At week 16 every switch went back to the opening: a 12 km long run to
 * 6 km, about 40% less a week (engine audit, 30 November 2026, running 8).
 *
 * Each week is read as the goal plans it, before any hold to the runs done;
 * the plan built from the week found keeps that hold, which only lowers
 * it. A runner back from a break, whose plan holds at its opening, starts
 * there (0), as a runner with no long run to carry does.
 */
export function rollingWeekAtLevel(input: {
  runner: RollingRunner;
  goal: RollingGoal;
  /** The long run the plan left holds now, in km. */
  longKm: number;
  weekSchedule: ScheduleDay[];
  weeklyRunDays: number;
  weekStart: string;
  recentLayoff: LayoffClass;
}): number {
  if (!(input.longKm > 0) || input.recentLayoff === "detrained") return 0;
  const { runner } = input;
  let found = 0;
  let foundKm = 0;
  for (let week = 0; week <= LEVEL_SEARCH_WEEKS; week++) {
    if (isRollingStepBack(week)) continue;
    const [planned = []] = generateRollingPlan({
      goal: input.goal,
      weekSchedule: input.weekSchedule,
      weeklyRunDays: input.weeklyRunDays,
      currentDate: input.weekStart,
      weekStart: input.weekStart,
      planWeek: week,
      recentLayoff: input.recentLayoff,
      tuning: runner.tuning,
      easyPaceSPerKm: runner.easyPaceSPerKm,
      runningBaseline: runner.runningBaseline,
      runTimeLimits: runner.runTimeLimits,
      newRunnerUntil: runner.newRunnerUntil,
      cameThroughStarter: runner.cameThroughStarter === true,
      recentRuns: null,
      longRunsInKm: true,
    });
    const longKm = longRunKmOf(planned);
    if (longKm > input.longKm) break;
    // The first week at each level: a goal whose peak is under the long run
    // held holds that peak week after week, and its first is where it is.
    if (longKm > foundKm) {
      found = week;
      foundKm = longKm;
    }
  }
  return found;
}

/**
 * A plan with no race date's week (Run24 (3), deep dive D7), built as a
 * race plan's is by `regenerateRacePlan`: what varies by site is passed,
 * and the runner's tuning, confirmed easy pace, time limits, starting point
 * and a new runner's first weeks come in one `runner`, so no site leaves
 * one out.
 *
 * With `plannedFrom` (a plan made, changed or caught up partway through a
 * week), no run is planned before that day and this week's days already
 * gone stay as `prior` has them; a week with none of its run days left
 * starts on next week's instead (Run19, as `raceWeekFromToday`): one week
 * on in a plan already running, and at its first week in a plan made now
 * (`fresh`), whose empty week was never one of its weeks. Without it, the
 * whole week is built, and a done or moved run in `prior` keeps its status
 * by date.
 */
export function regenerateRollingPlan(input: {
  runner: RollingRunner;
  goal: RollingGoal;
  /** The plan's week `weekStart` is: 0 for a plan made now. */
  planWeek: number;
  /** A plan made now: when this week has no run day left, the plan's first
   *  week is next week's, still `planWeek`. */
  fresh?: boolean;
  weekSchedule: ScheduleDay[];
  weeklyRunDays: number;
  currentDate: string;
  weekStart: string;
  /** Required, as on `regenerateRacePlan`: a site that forgot it would
   *  climb a returning runner's plan as if they had never stopped. */
  recentLayoff: LayoffClass;
  recentRuns: readonly DatedRun[] | null;
  recentRunsAsOf?: string;
  /** Required, as on `regenerateRacePlan`: the programme as it stands. */
  record: PlannedRunsRecord | null;
  prior?: {
    runDays: readonly ScheduledRunDay[];
    manualCompletions?: Record<string, ManualCompletion>;
  };
  plannedFrom?: string;
  /** Eng1 call 14: the plan's run-walk ladder as it stands
   *  (`RunPlan.runWalk`), moved on here by the weeks done; absent on a plan
   *  made now, which begins it at the calendar's day. */
  runWalk?: unknown;
  /** Run24 (8): the plan's first quality week as it stands
   *  (`RunPlan.qualityFrom`), kept unless the runs show an earlier one. */
  qualityFrom?: unknown;
}): {
  runDays: ScheduledRunDay[];
  runPlan: RunPlan;
  manualCompletions?: Record<string, ManualCompletion>;
} {
  const { runner } = input;
  const recentRuns = withCarriedLongRuns(input.recentRuns, input.record);
  /* Eng1 call 14: a new runner's run-walk ladder moves on the weeks they
     do, as a race block's does (`runWalkProgressFor`). */
  const runWalk = runWalkProgressFor({
    stored: input.runWalk,
    calendarUntil: runner.newRunnerUntil,
    weekKey: localWeekKey(parseLocalDate(input.weekStart)),
    runsReadOn: input.recentRunsAsOf ?? input.currentDate,
    runs: recentRuns,
    runDays: input.weeklyRunDays,
  });
  /** The plan's week of the Monday `from`: one week on for each week
   *  moved, except in a plan made now, which starts where it is built. */
  const planWeekOf = (from: string) =>
    input.planWeek +
    (input.fresh ? 0 : wholeWeeksBetween(input.weekStart, from));
  /* Run24 (8): the first week the plan may hold quality, kept on the plan
     once the runs have shown it, so a read that fails, or a window of the
     latest 20 runs whose 40-minute run has left it, doesn't take quality
     back out or start the ladders again (engine audit, 1 December 2026,
     H11). Read for a plan whose quality waits, below. */
  const qualityFrom = keptBeginnerQualityWeek(input.qualityFrom, recentRuns);
  const runsReadOn = input.recentRunsAsOf ?? input.currentDate;
  /** The return from a break the runs show, which the week is built for. */
  const coming = readReturn(
    recentRuns,
    input.recentLayoff,
    runsReadOn,
    input.record
  );
  const { comingBack } = coming;
  const generate = (from: { currentDate: string; weekStart: string }) => ({
    weeks: generateRollingPlan({
      goal: input.goal,
      weekSchedule: input.weekSchedule,
      weeklyRunDays: input.weeklyRunDays,
      currentDate: from.currentDate,
      weekStart: from.weekStart,
      planWeek: planWeekOf(from.weekStart),
      tuning: runner.tuning,
      easyPaceSPerKm: runner.easyPaceSPerKm,
      runningBaseline: runner.runningBaseline,
      runTimeLimits: runner.runTimeLimits,
      newRunnerUntil: runWalk?.until ?? null,
      newRunnerBuildFrom: runWalk?.buildFrom,
      cameThroughStarter: runner.cameThroughStarter === true,
      qualityFrom,
      recentRuns,
      recentRunsAsOf: input.recentRunsAsOf,
      ...coming,
    }),
  });
  let runDays: ScheduledRunDay[];
  let weekStart = input.weekStart;
  let manualCompletions: Record<string, ManualCompletion> | undefined;
  if (input.plannedFrom) {
    let plan: ReturnType<typeof generate>;
    ({ runDays, weekStart, plan } = raceWeekFromToday(
      generate,
      { currentDate: input.currentDate, weekStart: input.weekStart },
      input.plannedFrom,
      input.prior && {
        // This week's days: a week the rollover left behind isn't this one.
        runDays: input.prior.runDays.filter(
          (day) => !day.date || day.date >= input.weekStart
        ),
        manualCompletions: input.prior.manualCompletions,
      }
    ));
    // The days kept keep their ids, so their completions stay keyed to them.
    if (input.prior)
      manualCompletions = input.prior.manualCompletions ?? undefined;
    // Coming back, what a rebuilt week makes of the days kept.
    if (input.prior && comingBack)
      runDays = rebuiltForReturn(runDays, {
        generated: plan.weeks[0] ?? [],
        previous: input.prior.runDays,
        comingBack,
        today: input.plannedFrom,
        weekKey: weekStart,
      });
  } else {
    runDays =
      generate({ currentDate: input.currentDate, weekStart }).weeks[0] ?? [];
    if (input.prior) {
      const carried = carryCompletionsAcrossRegen(
        [...input.prior.runDays],
        runDays,
        input.prior.manualCompletions
      );
      runDays = carried.runDays;
      manualCompletions = carried.manualCompletions;
    }
  }
  const qualityWaits = rollingQualityWaits({
    weekStart,
    planWeek: planWeekOf(weekStart),
    newRunnerUntil: runWalk?.until ?? null,
    cameThroughStarter: runner.cameThroughStarter === true,
  });
  // C1: what a long run's card times it at, kept when a read fails.
  const runsPaceSPerKm =
    (recentRuns && recentPace(recentRuns, runsReadOn)) ??
    input.record?.runPlan?.runsPaceSPerKm;
  const marked = doneByHand(recentRuns, runsReadOn, input.record);
  /** B7: from the return's second week, whether the week is as long as the
   *  plan's own had there been no break (`ComingBack.planWeek`). */
  const planWeek =
    !!comingBack &&
    (returnWeekOf(comingBack, weekStart)?.week ?? 1) > 1 &&
    (() => {
      const pace = runner.easyPaceSPerKm;
      const own = generateRollingPlan({
        goal: input.goal,
        ...runner,
        weekSchedule: input.weekSchedule,
        weeklyRunDays: input.weeklyRunDays,
        currentDate: weekStart,
        weekStart,
        planWeek: planWeekOf(weekStart),
        newRunnerUntil: runWalk?.until ?? null,
        newRunnerBuildFrom: runWalk?.buildFrom,
        qualityFrom,
        recentLayoff: "none",
        comingBack: null,
        // The runs up to the break, read as they stood on its first day.
        recentRuns:
          recentRuns?.filter(
            (run) => !!run.date && run.date <= comingBack.lastRun
          ) ?? null,
        recentRunsAsOf: localDateString(
          addLocalDays(parseLocalDate(comingBack.lastRun), 1)
        ),
        returnRuns: null,
      })[0];
      const long = (week: readonly ScheduledRunDay[]) =>
        plannedMinutes(
          week.filter((run) => run.type === "long"),
          pace
        );
      return (
        plannedMinutes(runDays, pace) >=
          plannedMinutes(own, pace) * DONE_RUNG_SHARE &&
        long(runDays) >= long(own) * DONE_RUNG_SHARE
      );
    })();
  const { planWeek: _was, ...back } = comingBack ?? {};
  return {
    runDays,
    runPlan: {
      ...rollingRunPlan(input.goal, planWeekOf(weekStart), weekStart),
      ...(marked.length > 0 ? { doneByHand: marked } : {}),
      ...(runsPaceSPerKm ? { runsPaceSPerKm } : {}),
      ...(runWalk ? { runWalk } : {}),
      ...(comingBack
        ? {
            comingBack: {
              ...(back as ComingBack),
              ...(planWeek ? { planWeek: true as const } : {}),
            },
          }
        : {}),
      ...(qualityWaits && qualityFrom !== null ? { qualityFrom } : {}),
    },
    ...(manualCompletions ? { manualCompletions } : {}),
  };
}
