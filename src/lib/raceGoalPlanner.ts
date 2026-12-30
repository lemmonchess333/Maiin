import { easyWeeksPreviewLine, notLoggedLine } from "@/lib/easyWeeksAfterRace";
import {
  isEasingWeek,
  raceBehindPlan,
  raceNotLogged,
} from "@/features/program/recoveryRace";
import {
  longRunKmHeld,
  type RunningBaseline,
} from "@/features/program/runningBaseline";
import {
  plannedRunMinutes,
  type RunTimeLimits,
} from "@/features/program/runTimeLimits";
import { runDaysHoldLine, wholeWeeksOf } from "./runDaysForNow";
import { statedPaceSPerKm } from "@/lib/sizingPace";
import { isTimedLongRun } from "@/lib/returnRunWhy";
import {
  isRunWalkTemplateId,
  RUN_TEMPLATES,
  TIME_ON_FEET_LONG_MINUTES,
} from "@/lib/workoutTemplates";
import {
  newRunnerLongestRunMinutes,
  runWalkTemplateIdForWeek,
} from "@/features/program/newRunner";
import { readReturn } from "@/features/program/layoffDetection";
import {
  continuingRacePlan,
  continuedBlockWeeks,
  keptInFirstWeek,
  raceWeekFromToday,
} from "@/features/program/racePlanContinuation";
import type {
  ProgramState,
  RaceDistance,
  ScheduledRunDay,
} from "@/features/program/programTypes";
/**
 * Race Goal Planner — pure derivation of the pre-save preview shown in the
 * Programme Settings race-prep editor (see RaceGoalPlanner.tsx).
 *
 * The editor used to take a distance + target date and save with only a
 * future-date check. This helper answers, BEFORE save, what that date means
 * for the plan: how many weeks out, whether that's healthy / compressed /
 * too-tight for the distance, the first-week phase, the weekly structure the
 * engine will build, and post-race recovery.
 *
 * SINGLE SOURCE OF TRUTH — every number here is read from the SAME engine the
 * save commits. `planBuilder.buildRunPlan` calls `generateRacePlanV2` with
 * `weekStart = localWeekKey(parseLocalDate(currentDate))` and the same
 * `currentDate`; this helper mirrors that derivation exactly, so the preview's
 * weeks / compressed / belowFloor match the saved plan. The status is taken
 * straight from the engine's own `compressed` / `belowFloor` booleans rather
 * than a parallel re-classification.
 *
 * No medical warnings, no performance promises (Run9 / design system).
 */
import { planWeekSchedule, type ScheduleDay } from "./scheduleUtils";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "./dateHelpers";
import {
  recoveryWeeksForDistance,
  firstBuildWeek,
  getRaceMinWeeks,
  getRaceFloorWeeks,
  getRacePhaseLabel,
  isUltraDistance,
  sizesLongRunsInTime,
  raceOutOfReach,
} from "@/features/program/runPlanTiming";
import {
  DEFAULT_RUN_TUNING,
  generateRacePlanV2,
  type RunTuning,
} from "@/features/program/runScheduler";
import {
  tuningEffectOf,
  type TuningEffect,
} from "@/features/program/tuningEffect";
import { raceDistanceLabel } from "./runProgrammeViewModel";
import {
  ROLLING_GOAL_NAMES,
  rollingGoalForRace,
} from "@/features/program/rollingPlan";
import {
  goalPaceHeldBack,
  marathonDurabilityRange,
  paceTableFromFitness,
  raceTargetBand,
  vdotFromRace,
  type RaceTargetBand,
  type RunFitnessInput,
} from "./runPaces";
import { finishTimeLabel, paceMinSec } from "./runLabels";
import { formatDuration } from "@/utils/formatters";
import {
  distanceIn,
  distanceUnitLabel,
  paceUnitLabel,
  type DistanceUnit,
} from "./distanceUnits";

export type { RaceDistance };

const DISTANCE_METERS: Record<RaceDistance, number> = {
  "5k": 5000,
  "10k": 10000,
  half: 21097.5,
  marathon: 42195,
  "50k": 50000,
  "50mi": 80467,
  "100k": 100000,
};

/** Pgm7 A7: a race plan needs at least two run days a week. A plan that
 *  already has fewer keeps them (Pgm5: no silent rebuild); a new one starts
 *  at two. */
export const MIN_RACE_RUN_DAYS = 2;
/** Pgm7 A7: a marathon's setup recommends three. */
export const MARATHON_RUN_DAYS = 3;
/** Run26 (2): an ultra's setup recommends four, so the build's weekend can
 *  hold the long run and its back-to-back, with a quality day and an easy
 *  day in the week besides. A Tropos heuristic, from the weeks the engine
 *  builds (`BACK_TO_BACK_WEEKS` in runScheduler.ts). */
export const ULTRA_RUN_DAYS = 4;

/**
 * The line under a race plan's run-days control, or null when the count
 * suits the race. Fewer days are offered more days, a shorter race or a
 * later date (A7).
 */
export function raceRunDaysNote(
  distance: RaceDistance,
  runDays: number
): string | null {
  if (runDays < MIN_RACE_RUN_DAYS)
    return "A race plan needs at least two runs a week. Add a day when you can.";
  if (distance === "marathon" && runDays < MARATHON_RUN_DAYS)
    return "A marathon plan works best on three runs a week. Add a day, or choose a half marathon or a later date.";
  if (isUltraDistance(distance) && runDays < ULTRA_RUN_DAYS)
    return "An ultra plan works best on four runs a week, with both weekend days free for the long runs. Add a day, or choose a shorter race.";
  return null;
}

/**
 * Pgm8 (R14c): the pace a new runner's race is timed at, seconds per km.
 * 7:00 /km is the middle of the 30 to 40 minutes a first 5K usually takes
 * (running-evidence §6.5 A). A Tropos heuristic. The templates' own minutes
 * assume about 5:36 /km, a pace for runners in general (`runDose.ts` says
 * why a slower runner can't be told them), so a new runner's race isn't
 * timed from them. One pace for every distance times the longer races a
 * little short, so the note below errs towards saying nothing.
 */
const NEW_RUNNER_RACE_PACE_S_PER_KM = 420;
/** C3: how much longer than that the slower half of new runners take, for
 *  the span the note gives: a 5K in 35 to 45 minutes (§6.5 A's upper end and
 *  a little over), a marathon in 5 to 6 hours. A Tropos heuristic. */
const NEW_RUNNER_RACE_SPREAD = 1.25;

/** What a race takes a new runner, as a span: to five minutes under two
 *  hours, a quarter of an hour under four and the hour above, since nobody
 *  knows a first marathon closer. */
function newRunnerRaceSpan(raceMinutes: number): string {
  const longest = raceMinutes * NEW_RUNNER_RACE_SPREAD;
  if (raceMinutes >= 240)
    return `${Math.round(raceMinutes / 60)} to ${Math.round(longest / 60)} hours`;
  const step = raceMinutes >= 120 ? 15 : 5;
  const at = (minutes: number) => Math.round(minutes / step) * step;
  return longest < 60
    ? `${at(raceMinutes)} to ${at(longest)} min`
    : `${formatDuration(at(raceMinutes) * 60)} to ${formatDuration(at(longest) * 60)}`;
}

/** A race's name inside a sentence, as the Realign toast has them. */
const RACE_IN_A_SENTENCE: Record<RaceDistance, string> = {
  "5k": "5K",
  "10k": "10K",
  half: "half marathon",
  marathon: "marathon",
  "50k": "50K",
  "50mi": "50-mile race",
  "100k": "100K",
};

/** A span of minutes to the nearest five: "35 min", "2 h", "2 h 30 min". */
function aboutTime(minutes: number): string {
  return formatDuration(Math.round(minutes / 5) * 5 * 60);
}

/**
 * Pgm8 (R14c): the line under a race date when someone new to running has
 * picked a race their plan can't build to, or null. Can't build to is a
 * Tropos heuristic: the race would take them more than twice the longest
 * run the plan reaches before race week. In the run-walk weeks that is the
 * week's session's longest run; after them the most a new runner's run
 * builds to (`newRunnerLongestRunMinutes`), which only rises, so the week
 * before race week holds it, or this week when the race is this week and no
 * week comes before it; or the plan's own longest run before race week
 * where it is longer (`longestRunMinutes`), as a long run is once the
 * window is over (`newRunnerHoldsLongRun`). Each of the plan's runs is the
 * longest of its kind within it, and a taper week's sit below it. The race
 * is timed at `NEW_RUNNER_RACE_PACE_S_PER_KM`, and said as a span
 * (`newRunnerRaceSpan`). The line suggests walk breaks or a later date. It
 * never holds up the plan.
 *
 * Null for anyone who isn't new to running (`newRunnerUntil` null), and
 * without a race date of today or later.
 */
export function newRunnerRaceNote(input: {
  distance: RaceDistance;
  /** Local "YYYY-MM-DD"; "" when no date chosen yet. */
  targetDate: string;
  /** Local "YYYY-MM-DD", today. */
  currentDate: string;
  /** The day a new runner's first weeks end (`newRunnerUntil`). */
  newRunnerUntil?: string | null;
  /** The longest continuous run the plan holds before race week, in
   *  minutes (`longestRunBeforeRace`); none when not known. */
  longestRunMinutes?: number | null;
}): string | null {
  const { distance, targetDate, currentDate } = input;
  const until = input.newRunnerUntil;
  if (!until || !targetDate || targetDate < currentDate) return null;
  const raceWeek = localWeekKey(parseLocalDate(targetDate));
  const weekBefore = localDateString(
    addLocalDays(parseLocalDate(raceWeek), -7)
  );
  const thisWeek = localWeekKey(parseLocalDate(currentDate));
  const week = weekBefore > thisWeek ? weekBefore : thisWeek;
  const runWalk = runWalkTemplateIdForWeek(week, until) !== null;
  const longestRun = Math.max(
    newRunnerLongestRunMinutes(week, until) ?? 0,
    runWalk ? 0 : (input.longestRunMinutes ?? 0)
  );
  const raceMinutes =
    (DISTANCE_METERS[distance] / 1000) * (NEW_RUNNER_RACE_PACE_S_PER_KM / 60);
  if (raceMinutes <= 2 * longestRun) return null;
  const plan = runWalk
    ? "Your plan is still run-walk by then"
    : `Your plan builds to about ${aboutTime(longestRun)} of running by then`;
  return `${plan}, and a ${RACE_IN_A_SENTENCE[distance]} takes about ${newRunnerRaceSpan(raceMinutes)}. Walk breaks are fine in a race. Plan them before you need them, or choose a later date.`;
}

/**
 * The longest continuous run a new runner's plan holds before race week,
 * in minutes at `paceSPerKm`: its run-walk sessions, whose minutes are
 * mostly walking, and the race left out. For `newRunnerRaceNote`.
 */
function longestRunBeforeRace(
  weeks: readonly ScheduledRunDay[][],
  paceSPerKm: number
): number {
  let longest = 0;
  for (const week of weeks.slice(0, -1))
    for (const run of week)
      if (run.type !== "race" && !isRunWalkTemplateId(run.templateId))
        longest = Math.max(longest, runMinutesOf(run, paceSPerKm));
  return longest;
}

/** A run's minutes at the pace the plan plans with. */
function runMinutesOf(run: ScheduledRunDay, easyPaceSPerKm?: number | null) {
  const template = RUN_TEMPLATES.find((t) => t.id === run.templateId);
  return template ? plannedRunMinutes(template, easyPaceSPerKm) : 0;
}

/** The longest run a plan's weeks build to before race week, and how it
 *  reads: a long run by its distance, an easy run by its minutes. */
function longestBeforeRace(
  weeks: readonly ScheduledRunDay[][],
  easyPaceSPerKm: number | null | undefined,
  unit: DistanceUnit,
  /** Said in minutes, at the rung of the time ladder its minutes hold: to
   *  set it beside a plan whose long runs are by time (C1). */
  byTime = false
): { minutes: number; inTime: boolean; reads: string } | null {
  let longest: ScheduledRunDay | null = null;
  for (const week of weeks.slice(0, -1))
    for (const run of week)
      if (
        run.type !== "race" &&
        (!longest ||
          runMinutesOf(run, easyPaceSPerKm) >
            runMinutesOf(longest, easyPaceSPerKm))
      )
        longest = run;
  if (!longest) return null;
  const template = RUN_TEMPLATES.find((t) => t.id === longest.templateId);
  const km = template?.type === "long" ? template.config?.targetDistanceKm : 0;
  const asPlanned = runMinutesOf(longest, easyPaceSPerKm);
  const minutes =
    byTime && km
      ? (TIME_ON_FEET_LONG_MINUTES.filter((m) => m <= asPlanned).at(-1) ??
        asPlanned)
      : asPlanned;
  // Run26 (2): a long run sized in time on feet reads as its time.
  const inTime = byTime || template?.config?.timeOnFeet === true;
  return {
    minutes,
    inTime,
    reads:
      km && !byTime
        ? `${Math.round(distanceIn(km * 1000, unit))} ${distanceUnitLabel(unit)}`
        : inTime
          ? aboutTime(minutes)
          : `${Math.round(minutes)} min`,
  };
}

/** A distance in the reader's unit, to one decimal where it has one. */
function distanceWords(km: number, unit: DistanceUnit): string {
  const n = Math.round(distanceIn(km * 1000, unit) * 10) / 10;
  return `${Number.isInteger(n) ? n : n.toFixed(1)} ${distanceUnitLabel(unit)}`;
}

/** How long a race is, in the reader's unit: "21.1 km", "13.1 mi". Its name
 *  ("Half", "10K") stays what the race is called. */
export function raceLength(distance: RaceDistance, unit: DistanceUnit): string {
  return distanceWords(DISTANCE_METERS[distance] / 1000, unit);
}

/**
 * What a race plan's weeks before race week hold (deep dive D8), for the
 * status line to say in place of what a compressed plan does in general:
 * "the long runs build in fewer weeks, with bigger jumps" was said of a
 * marathon plan that held no long run at all. The longest long run (0 with
 * none), whether the long run climbs to it (a long run longer than the
 * first), and how many tempo and interval sessions.
 */
function weeksHold(weeks: readonly (readonly ScheduledRunDay[])[]): {
  /** What it counts for against the race's distance: a long run by time
   *  (C1) counts too (`longRunKmHeld`). */
  longestKm: number;
  /** Run26 (2): a plan sizing its long runs in time on feet has them in
   *  minutes, and no kilometres; and one by time while no pace is known
   *  (C1) is told in minutes. 0 for a plan in kilometres. */
  longestMinutes: number;
  climbs: boolean;
  quality: number;
} {
  const before = weeks.slice(0, -1).flat();
  const long = before.filter(
    (run) => run.type === "long" || isTimedLongRun(run)
  );
  const longKm = long.map(longRunKmHeld).filter((km) => km > 0);
  const longMinutes = long
    .map((run) => {
      const template = RUN_TEMPLATES.find((t) => t.id === run.templateId);
      return template?.config?.timeOnFeet || isTimedLongRun(run)
        ? (template?.estimatedDuration ?? 0)
        : 0;
    })
    .filter((minutes) => minutes > 0);
  const sizes = longMinutes.length > 0 ? longMinutes : longKm;
  return {
    longestKm: longKm.length > 0 ? Math.max(...longKm) : 0,
    longestMinutes: longMinutes.length > 0 ? Math.max(...longMinutes) : 0,
    climbs: sizes.some((size) => size > sizes[0]),
    quality: before.filter(
      (run) => run.type === "tempo" || run.type === "intervals"
    ).length,
  };
}

/**
 * C: whether a plan built from the person's running starting point can climb
 * to the long run the race's own plan reaches in the weeks left. The plan
 * from the starting point (`weeks`) against the same plan without one
 * (`raceWeeks`): each one's longest run before race week. The starting point
 * climbs a rung a week (`runningClimb`), so from a short longest run a race
 * not far off arrives before the long run has climbed to the race's. Null
 * when it gets there, or there is no starting point to climb from.
 */
export function runwayFromStart(
  weeks: readonly ScheduledRunDay[][],
  raceWeeks: () => readonly ScheduledRunDay[][],
  easyPaceSPerKm: number | null | undefined,
  unit: DistanceUnit
): { reaches: string; raceNeeds: string } | null {
  const reaches = longestBeforeRace(weeks, easyPaceSPerKm, unit);
  if (!reaches) return null;
  const needs = longestBeforeRace(
    raceWeeks(),
    easyPaceSPerKm,
    unit,
    weeks.some((week) => week.some(isTimedLongRun))
  );
  if (!needs || reaches.minutes >= needs.minutes) return null;
  return { reaches: reaches.reads, raceNeeds: needs.reads };
}

/**
 * Five states, not four. `below-floor` (finish-safely) is DISTINCT from
 * `compressed`: below the taper-safe floor, compress-to-keep-date stops being
 * the safe default and the plan becomes mostly-easy "finish safely". `empty`
 * and `invalid` are UI-only states the engine never sees.
 */
export type RacePlannerStatus =
  "empty" | "invalid" | "healthy" | "compressed" | "below-floor";

export interface RaceGoalPlannerInput {
  distance: RaceDistance;
  /** Run26 (2): the race's total climb, whole metres; none is 0. */
  climbM?: number;
  /** Local "YYYY-MM-DD"; "" when no date chosen yet. */
  targetDate: string;
  /** Local "YYYY-MM-DD" — injected for determinism, never read from wall clock here. */
  currentDate: string;
  liftDays: number;
  weeklyRunDays: number;
  /** Pgm6 knobs — the preview must run the SAME tuning the save will
   *  commit, or the previewed week structure drifts from the plan.
   *  Optional (absent → standard) for non-editor callers. */
  tuning?: RunTuning;
  runningBaseline?: RunningBaseline | null;
  runTimeLimits?: RunTimeLimits | null;
  easyPaceSPerKm?: number | null;
  existingState?: ProgramState | null;
  recentLayoff?: import("@/features/program/layoffDetection").LayoffClass;
  /** The recent saved runs, as the save passes them
   *  (`PlanBuilderInput.recentRuns`). */
  recentRuns?:
    readonly import("@/features/program/layoffDetection").DatedRun[] | null;
  /** Run20 (5): as the save passes it (`PlanBuilderInput.newRunnerUntil`),
   *  so the preview shows the weeks the save writes. */
  newRunnerUntil?: string | null;
  /** Run24 (8): as the save passes it
   *  (`PlanBuilderInput.cameThroughStarter`). */
  cameThroughStarter?: boolean;
  weekSchedule?: ScheduleDay[];
  /** Their sore areas, which decide a new week's long run day
   *  (`planWeekSchedule`). */
  injuries?: readonly string[];
  /** The unit the runway line gives distances in; km when omitted. */
  distanceUnit?: DistanceUnit;
}

const FIRST_TRIAL = "time_trial_3k";

export interface RaceGoalPlannerState {
  status: RacePlannerStatus;
  /** Natural (unclamped) weeks until the race, for display. 0 on race day. */
  weeksOut: number;
  /** Calendar days until the race, for display. 0 on race day. */
  daysOut: number;
  /** Ideal build length for this distance (5k=4, 10k=6, half=8, marathon=12). */
  idealWeeks: number;
  /** Taper-safe floor for this distance (5k=2, 10k=2, half=3, marathon=4). */
  floorWeeks: number;
  /** "5K" | "10K" | "Half Marathon" | "Marathon". */
  distanceLabel: string;
  /** Phase of week 0 ("Base" for healthy plans). "" for empty/invalid. */
  firstWeekPhase: string;
  /** Run days the plan will build (= the engine's first-week run count). */
  recommendedRunDays: number;
  /** Lift+run days that share a calendar day (liftDays + runDays - 7). */
  doubleDays: number;
  /** Hard runs (long/tempo/intervals/race) the engine flags as clashing with a lift day, in week 0. */
  hardClashDays: number;
  timeLimitedRuns: number;
  firstWeekMinutes: number;
  /** The first week runs as run-walk: a new runner's first weeks (Run20
   *  (5)), which no fit shortens. */
  runWalkWeeks: boolean;
  /** Pgm8 (R14c): for a new runner whose plan can't build to the race, the
   *  line that says so (`newRunnerRaceNote`); null otherwise. */
  newRunnerNote: string | null;
  /** The plan can't build from the running starting point to the long run
   *  the race's plan reaches in the weeks left (`runwayFromStart`): the
   *  longest run each builds to before race week. Null when it can. */
  shortOfRace: { reaches: string; raceNeeds: string } | null;
  /** B5: the line that says the run days can't hold the week they run now
   *  (`runDaysHoldLine`); null where they can. */
  runDaysHold: string | null;
  /** The plan's weeks before race week, the first whole one first: what a
   *  usual week of it holds (`runDaysForNowLine`). */
  wholeWeeks: readonly (readonly ScheduledRunDay[])[];
  /** The plan's week that holds the 3 km time trial a runner with no paces
   *  sets them from; null where it holds none. */
  firstTrialWeek: number | null;
  /** Post-race easy weeks (5k=1, 10k=2, half=3, marathon=4). */
  recoveryWeeks: number;
  compressed: boolean;
  belowFloor: boolean;
  statusTitle: string;
  statusDescription: string;
  /** Status-aware save CTA; "" for empty/invalid (editor keeps "Fix race date"). */
  ctaLabel: string;
}

/** A race plan as the save builds it from these inputs: the SAME engine and
 *  derivation, for the preview and for what each tuning choice changes. */
function racePlanOf(input: RaceGoalPlannerInput) {
  const { distance, targetDate, currentDate, liftDays, weeklyRunDays } = input;
  const climb =
    input.climbM && input.climbM > 0 ? { climbM: input.climbM } : {};
  const now = parseLocalDate(currentDate);
  const weekSchedule = planWeekSchedule(
    liftDays,
    weeklyRunDays,
    input.weekSchedule,
    // Run26 (2): as the plan it previews (`buildPlan`) holds it.
    isUltraDistance(distance),
    input.injuries
  );
  const continued = continuingRacePlan(
    input.existingState?.runPlan,
    { distance, targetDate },
    input.currentDate
  );
  // The easy weeks after a marathon or longer, as the save builds them.
  const race = { distance, targetDate };
  const raceBehind = raceBehindPlan(
    input.existingState,
    race,
    input.currentDate,
    input.recentRuns
  );
  // A2: a return's easier weeks, as the save builds them.
  const coming = readReturn(
    input.recentRuns ?? null,
    // Settings preview the same returning-runner guard used by the save.
    // Calendar-only callers deliberately retain the no-history fallback.
    input.recentLayoff ?? "none",
    input.currentDate,
    input.existingState
  );
  const generateFrom = (
    from: { currentDate: string; weekStart: string },
    runningBaseline: RunningBaseline | null | undefined,
    easyPaceSPerKm = input.easyPaceSPerKm
  ) =>
    generateRacePlanV2({
      weekSchedule,
      raceGoal: { distance, targetDate, ...climb },
      weeklyRunDays,
      currentDate: from.currentDate,
      weekStart: from.weekStart,
      tuning: input.tuning,
      runningBaseline,
      runTimeLimits: input.runTimeLimits,
      easyPaceSPerKm,
      newRunnerUntil: input.newRunnerUntil,
      cameThroughStarter: input.cameThroughStarter === true,
      planTotalWeeks: continued?.totalWeeks,
      leadInWeek: continued?.leadInWeek,
      blockInputs: continued?.blockInputs,
      shortBase: continued?.shortBase,
      recentRuns: input.recentRuns,
      raceBehind,
      ...coming,
    });
  // The week the save plans (Run19): from today, over a continuing plan's
  // kept days, or next week's runs when none of this week's run days is
  // left (`raceWeekFromToday`).
  const generated = raceWeekFromToday(
    (from) => generateFrom(from, input.runningBaseline),
    { currentDate, weekStart: localWeekKey(now) },
    currentDate,
    keptInFirstWeek(input.existingState, continued)
  );
  return {
    continued,
    coming,
    generateFrom,
    generated,
    weekSchedule,
    race,
    raceBehind,
  };
}

/**
 * B8: what each of Pgm6's choices does to this race plan
 * (`tuningEffectOf`), each built as the save would build it. Null with no
 * race date to plan to.
 */
export function raceTuningEffect(
  input: RaceGoalPlannerInput
): TuningEffect | null {
  if (!input.targetDate || input.targetDate < input.currentDate) return null;
  const { plan } = racePlanOf(input).generated;
  return tuningEffectOf({
    tuning: input.tuning ?? DEFAULT_RUN_TUNING,
    weeksAt: (tuning) => {
      const { generated } = racePlanOf({ ...input, tuning });
      return [generated.runDays, ...generated.plan.weeks.slice(1)].slice(0, -1);
    },
    hasRaceDate: true,
    shortRunway: plan.compressed && !plan.blockInputs?.readyShort,
    runDays: input.weeklyRunDays,
    distance: (km) => distanceWords(km, input.distanceUnit ?? "km"),
  });
}

/**
 * Compute the planner preview for the current draft inputs. Pure — safe to call
 * from a useMemo on every keystroke.
 */
export function getRaceGoalPlannerState(
  input: RaceGoalPlannerInput
): RaceGoalPlannerState {
  const { distance, targetDate, currentDate, liftDays, weeklyRunDays } = input;
  /* Run26 (2): the race as the plan reads it, its climb with it, and
     whether its long runs are sized in time on feet. */
  const climb =
    input.climbM && input.climbM > 0 ? { climbM: input.climbM } : {};
  const inTime = sizesLongRunsInTime({ distance, ...climb });

  // Distance-only fields are valid in every state (no date needed).
  const distanceLabel = raceDistanceLabel(distance);
  const idealWeeks = getRaceMinWeeks(distance);
  const floorWeeks = getRaceFloorWeeks(distance);
  const recoveryWeeks = recoveryWeeksForDistance(distance);
  const doubleDays = Math.max(0, liftDays + weeklyRunDays - 7);

  const emptyBase: RaceGoalPlannerState = {
    status: "empty",
    weeksOut: 0,
    daysOut: 0,
    idealWeeks,
    floorWeeks,
    distanceLabel,
    firstWeekPhase: "",
    recommendedRunDays: weeklyRunDays,
    doubleDays,
    hardClashDays: 0,
    timeLimitedRuns: 0,
    firstWeekMinutes: 0,
    runWalkWeeks: false,
    newRunnerNote: null,
    shortOfRace: null,
    runDaysHold: null,
    wholeWeeks: [],
    firstTrialWeek: null,
    recoveryWeeks,
    compressed: false,
    belowFloor: false,
    statusTitle: "",
    statusDescription: "Choose your race date to preview the plan.",
    ctaLabel: "",
  };

  // ── State A — no date chosen.
  if (!targetDate) return emptyBase;

  // ── State B — past date (mirrors ProgrammeSettings `raceDateInvalid`:
  // past-or-empty only, so a date == currentDate is VALID and falls through).
  if (targetDate < currentDate) {
    return {
      ...emptyBase,
      status: "invalid",
      statusDescription: "Pick a future race date.",
    };
  }

  // Truthful display values (natural, unclamped). The engine clamps totalWeeks
  // to a floor of 2, so we never surface that as the headline.
  const now = parseLocalDate(currentDate);
  const target = parseLocalDate(targetDate);
  const daysOut = Math.max(
    0,
    Math.round((target.getTime() - now.getTime()) / 86400000)
  );
  const weeksOut = Math.ceil(daysOut / 7);

  const {
    continued,
    coming,
    generateFrom,
    generated,
    weekSchedule,
    race,
    raceBehind,
  } = racePlanOf(input);
  const { plan, runDays: firstWeek, weekStart } = generated;
  // The plan's weekly shape, before today's cut: what a week of it holds.
  // A lead-in holds the days left only, and the weeks after a marathon the
  // recovery's runs and the step back up from them, so the shape is the
  // first week's past them.
  const firstShape = plan.leadInWeek ? 1 : 0;
  const pastEasy = plan.weeks.findIndex(
    (_, i) =>
      i >= firstShape &&
      !isEasingWeek(
        raceBehind,
        race,
        localDateString(addLocalDays(parseLocalDate(weekStart), i * 7))
      )
  );
  const shapeWeek = plan.weeks[pastEasy < 0 ? firstShape : pastEasy] ?? [];
  // C: whether the long run can climb from the starting point to what the
  // race's own plan reaches in the weeks left.
  /** The pace the plan's long runs are sized at: the confirmed one, else
   *  the recent runs', else the longest run's they gave (C1). */
  const sizedAt =
    input.easyPaceSPerKm ??
    plan.blockInputs?.runsPaceSPerKm ??
    statedPaceSPerKm(input.runningBaseline);
  const shortOfRace = runwayFromStart(
    plan.weeks,
    () =>
      generateFrom(
        {
          // As the plan was made: from today, or from next week's Monday
          // when none of this week's run days is left.
          currentDate:
            weekStart === localWeekKey(now) ? currentDate : weekStart,
          weekStart,
        },
        null,
        // The same runner's pace: a slower one's long run stops at the
        // plan's hours in both, which no later race gives time for.
        sizedAt
      ).weeks,
    sizedAt,
    input.distanceUnit ?? "km"
  );
  if (plan.weeks[0]) plan.weeks[0] = firstWeek;

  // Status straight from the engine's own booleans (belowFloor ⊂ compressed).
  const status: RacePlannerStatus = plan.belowFloor
    ? "below-floor"
    : plan.compressed
      ? "compressed"
      : "healthy";

  const inWeek = (key: string) => (run: ScheduledRunDay) =>
    run.date
      ? localWeekKey(parseLocalDate(run.date)) === key
      : !run.weekKey || run.weekKey === key;
  // What is saved for the plan's first week (`raceWeekFromToday`), and a
  // week's shape: a plan made on a Thursday still runs three days a week.
  // After a lead-in the shape is the week after this one, so it is held to
  // its own week: held to this one it was empty, which hid its clashes.
  const week0 = (plan.weeks[0] ?? []).filter(inWeek(weekStart));
  const shape = shapeWeek.filter(
    inWeek(
      plan.leadInWeek
        ? localWeekKey(addLocalDays(parseLocalDate(weekStart), 7))
        : weekStart
    )
  );
  const recommendedRunDays = shape.length || weeklyRunDays;
  const hardClashDays = shape.filter((rd) => rd.clashesWithLift).length;
  const blockWeeks = continuedBlockWeeks(plan.totalWeeks, continued);
  const firstWeekPhase = getRacePhaseLabel(
    blockWeeks - plan.totalWeeks,
    blockWeeks,
    distance,
    plan.shortBase
  );

  // In a sentence: "5K", never "5k".
  const lower = RACE_IN_A_SENTENCE[distance];
  /* Run24 (7): what gives the plan time. A 5K is the shortest race there
     is, so only a later one. */
  const givesItTime =
    distance === "5k"
      ? "A later race gives it time."
      : "A later race or a shorter one gives it time.";
  let statusTitle: string;
  let statusDescription: string;
  let ctaLabel: string;
  // C: the weeks are only half of the runway; the other half is where the
  // long run starts from.
  const shortLine = shortOfRace
    ? `Starting from your running now, the long run builds to about ${shortOfRace.reaches} before race week, where a ${RACE_IN_A_SENTENCE[distance]} plan with these weeks builds to ${shortOfRace.raceNeeds}. ${givesItTime}`
    : null;
  // D8: a plan without the weeks to build says what its weeks hold, and,
  // when the race is out of its reach, that first.
  const unit = input.distanceUnit ?? "km";
  const held = weeksHold(plan.weeks);
  const raceKm = DISTANCE_METERS[distance] / 1000;
  /* The person's own longest run in distance, when a starting point and a
     pace give it. A race they already run as far as is in reach however
     close, as the welcome-back sheet holds (`raceOutOfReach`). */
  const ownLongestKm =
    input.runningBaseline?.longestRunKm ??
    (input.runningBaseline && input.easyPaceSPerKm && input.easyPaceSPerKm > 0
      ? (input.runningBaseline.longestRunMinutes * 60) / input.easyPaceSPerKm
      : null);
  /* A long run sized in time is never weighed against the race's distance:
     no ultra plan's long run comes near it, by design (Run26 (2)). */
  const outOfReach =
    status !== "healthy" &&
    !inTime &&
    !input.newRunnerUntil &&
    (ownLongestKm ?? 0) < raceKm &&
    raceOutOfReach({
      // The farther of the plan's long run and the person's own: a long run
      // they already run counts, as the welcome-back sheet holds.
      longestKm: Math.max(held.longestKm, ownLongestKm ?? 0),
      raceKm,
      // What the same plan builds for this runner with a full block's weeks.
      fullKm: Math.max(
        held.longestKm,
        weeksHold(
          generateRacePlanV2({
            recentLayoff: input.recentLayoff ?? "none",
            weekSchedule,
            raceGoal: {
              distance,
              ...climb,
              targetDate: localDateString(
                addLocalDays(
                  parseLocalDate(localWeekKey(now)),
                  (idealWeeks + 2) * 7 + 6
                )
              ),
            },
            weeklyRunDays,
            currentDate,
            weekStart: localWeekKey(now),
            tuning: input.tuning,
            runningBaseline: input.runningBaseline,
            runTimeLimits: input.runTimeLimits,
            easyPaceSPerKm: input.easyPaceSPerKm,
            recentRuns: input.recentRuns,
          }).weeks
        ).longestKm
      ),
    });
  const qualityLine =
    held.quality === 0
      ? "No tempo or intervals."
      : "Fewer quality sessions than a full plan.";
  const longest =
    held.longestMinutes > 0
      ? aboutTime(held.longestMinutes)
      : distanceWords(held.longestKm, unit);
  const hasLong = held.longestKm > 0 || held.longestMinutes > 0;
  const far = outOfReach
    ? `${ownLongestKm !== null ? `Your longest run now is about ${distanceWords(Math.round(ownLongestKm), unit)}. ` : ""}${hasLong ? `By race day the plan’s long run gets to ${longest}` : "There’s no time for a long run before race day"}, and a ${RACE_IN_A_SENTENCE[distance]} is ${distanceWords(raceKm, unit)}. ${givesItTime}`
    : null;
  const holdLine = hasLong
    ? held.climbs
      ? `The long run builds to ${longest} before race week in fewer weeks than a full plan, with bigger jumps between them. ${qualityLine}`
      : `The longest run before race week is ${longest}. ${qualityLine}`
    : held.quality === 0
      ? "There’s no time for a long run before race day, only easy runs up to the race."
      : `There’s no time for a long run before race day. ${qualityLine}`;
  if (status === "healthy") {
    statusTitle = shortLine ? "Short runway for your running" : "Good runway";
    /* Run24 (1): setup states the peak, in time too where a pace gives it:
       the confirmed one, else the recent runs' the block is sized at
       (`RaceBlockInputs`). */
    const peak = longestBeforeRace(plan.weeks, sizedAt, unit);
    const peakLine =
      peak && hasLong
        ? ` Your longest run will be ${peak.reads}${sizedAt && !peak.inTime ? `, about ${aboutTime(peak.minutes)}` : ""}.`
        : "";
    /* Run24 (2): a regular runner above the plan's base gets a shorter
       base, and setup says where the build starts and why. */
    const buildFrom = plan.shortBase
      ? firstBuildWeek(blockWeeks, distance, true)
      : null;
    const shortBaseLine =
      buildFrom !== null && input.runningBaseline
        ? ` Your build starts in week ${buildFrom + 1}, since you already run ${input.runningBaseline.weeklyMinutes} minutes a week.`
        : "";
    statusDescription =
      shortLine ??
      `Full Base → Build → Taper → Race progression for your ${lower}.${shortBaseLine}${peakLine}`;
    ctaLabel = "Save race plan";
  } else if (
    status === "compressed" &&
    plan.blockInputs?.readyShort &&
    held.quality > 0
  ) {
    // B4: they already run what the full plan would have reached by now. Not
    // where the last race's recovery takes every week before the taper: a
    // half six weeks after a marathon holds no faster run to keep.
    statusTitle = "Short runway";
    statusDescription = `${shortLine ? `${shortLine} ` : ""}${weeksOut} weeks is short, and your running is already where a full ${lower} plan would be by now. The plan keeps its faster runs.`;
    ctaLabel = "Save race plan";
  } else if (status === "compressed") {
    statusTitle = "Short runway";
    // C's line first where it holds (the owner's, 1 November 2026), else
    // the race out of reach.
    const lead = shortLine ?? far;
    statusDescription = lead ? `${lead} ${qualityLine}` : holdLine;
    ctaLabel = "Save compressed plan";
  } else {
    statusTitle = "Very tight";
    /* RUN-EV-05 (owner decision 2026-08-09): the below-floor label is
       "mostly-easy plan" — it names what the plan contains. The old
       "finish-safely" label implied a safety promise the product cannot
       make (the internal `finish_safely` state keys are unchanged;
       renaming persisted vocabulary buys no user value). */
    statusDescription = far
      ? `${far} Tropos can create a mostly-easy plan: easy running only, no quality sessions.`
      : // Run24 (7): the honest sentence and the alternatives first.
        `Too soon for a full ${lower} build. ${givesItTime} Tropos can create a mostly-easy plan: easy running only, no quality sessions.${hasLong ? ` The longest run before race week is ${longest}.` : ""}`;
    ctaLabel = "Save mostly-easy plan";
  }

  // Counted from the plan's first full week, as its weeks are.
  const trialAt = plan.weeks
    .slice(plan.leadInWeek ? 1 : 0)
    .findIndex((week) => week.some((run) => run.templateId === FIRST_TRIAL));
  const timeLimitedRuns = plan.weeks
    .flat()
    .filter((run) => run.timeLimit).length;
  const easyLine =
    easyWeeksPreviewLine(raceBehind, race, input.currentDate) ??
    notLoggedLine(
      raceNotLogged(
        input.existingState,
        race,
        input.currentDate,
        input.recentRuns
      )
    );
  if (easyLine) statusDescription = `${easyLine} ${statusDescription}`;

  return {
    status,
    weeksOut,
    daysOut,
    idealWeeks,
    floorWeeks,
    distanceLabel,
    firstWeekPhase,
    recommendedRunDays,
    doubleDays,
    hardClashDays,
    firstTrialWeek: trialAt < 0 ? null : trialAt + 1,
    wholeWeeks:
      weekStart === localWeekKey(now)
        ? wholeWeeksOf(plan.weeks.slice(0, -1), currentDate)
        : plan.weeks.slice(0, -1),
    timeLimitedRuns,
    firstWeekMinutes: week0.reduce((total, run) => {
      const template = RUN_TEMPLATES.find(
        (candidate) => candidate.id === run.templateId
      );
      return (
        total +
        (template ? plannedRunMinutes(template, input.easyPaceSPerKm) : 0)
      );
    }, 0),
    // From the six weeks, not this week's runs: a week can have none left.
    runWalkWeeks:
      runWalkTemplateIdForWeek(weekStart, input.newRunnerUntil) !== null,
    newRunnerNote: newRunnerRaceNote({
      ...input,
      // The plan's own long run past the window, at the pace it is sized
      // at, else at a new runner's race pace, as the race is timed.
      longestRunMinutes: input.newRunnerUntil
        ? longestRunBeforeRace(
            plan.weeks,
            input.easyPaceSPerKm ??
              plan.blockInputs?.runsPaceSPerKm ??
              NEW_RUNNER_RACE_PACE_S_PER_KM
          )
        : null,
    }),
    shortOfRace,
    runDaysHold:
      plan.belowFloor ||
      timeLimitedRuns > 0 ||
      input.tuning?.volume === "lighter" ||
      (input.recentLayoff ?? "none") !== "none" ||
      coming.comingBack
        ? null
        : runDaysHoldLine({
            runningBaseline: input.runningBaseline,
            runDays: weeklyRunDays,
            weeks: plan.weeks.slice(0, -1),
            easyPaceSPerKm: sizedAt,
          }),
    recoveryWeeks,
    compressed: plan.compressed,
    belowFloor: plan.belowFloor,
    statusTitle: continued ? "Continue your plan" : statusTitle,
    statusDescription: continued
      ? `${easyLine ?? `Your current ${firstWeekPhase.toLowerCase()} phase continues.`} Completed runs and one-off changes are kept.`
      : statusDescription,
    ctaLabel,
  };
}

/**
 * A2 — the goal-time feasibility verdict. Pure, display-register only.
 *
 * Compares the VDOT the TARGET implies against the VDOT the runner's
 * benchmark implies. Measurement surface → reads the full fitness (the
 * RUN-EV-08 consent gate applies to prescriptions, not to telling the
 * user where they stand). No promises, no physiology claims: the bands
 * are labelled Tropos heuristics, and no verdict is a guarantee either
 * way. Null when there is no target time or no usable benchmark — the
 * planner then simply says nothing.
 */
export interface RaceTargetVerdict {
  /** Banded on the shared scale in runPaces (`raceTargetBand`). */
  band: RaceTargetBand;
  /** Goal pace, s/km — the target time spread over the distance. */
  goalPaceS: number;
  targetVdot: number;
  currentVdot: number;
  /** One honest sentence for the planner preview. */
  line: string;
}

/** A marathon's time to the minute, "3:59": a range isn't known closer. */
const toTheMinute = (seconds: number): string =>
  finishTimeLabel(Math.round(seconds / 60) * 60).replace(/:00$/, "");

export function raceTargetVerdict(input: {
  distance: RaceDistance;
  targetTimeS: number | undefined;
  runFitness: RunFitnessInput | null | undefined;
  /** Display unit for the goal pace quoted in `line`. The feasibility BAND
   *  is computed from VDOT and is unit-free — a goal does not become more
   *  achievable because it is read in miles. */
  unit: DistanceUnit;
  /** Optional 4-week rolling weekly km from recorded running; surfaces a
   *  marathon durability note when short-distance VDOT outpaces aerobic base. */
  avgWeeklyKm?: number | null;
  /** F3: the fitness is from before a break (`pacedFromBeforeBreak`), so it
   *  is not called recent. */
  afterBreak?: boolean;
  /** C3: the minutes a week they said they run, for someone with no recorded
   *  running to read a weekly distance from. */
  statedWeeklyMinutes?: number | null;
}): RaceTargetVerdict | null {
  const { distance, targetTimeS, runFitness, unit, avgWeeklyKm } = input;
  const recordedKm =
    avgWeeklyKm != null && avgWeeklyKm > 0 ? avgWeeklyKm : null;
  // C3: with no runs on record the fitness is the race time they typed.
  const typedRace =
    recordedKm === null && runFitness?.source === "manual"
      ? (Object.keys(DISTANCE_METERS) as RaceDistance[]).find(
          (d) => DISTANCE_METERS[d] === runFitness.benchmark?.distanceM
        )
      : undefined;
  const running = typedRace
    ? `your ${RACE_IN_A_SENTENCE[typedRace]} time`
    : input.afterBreak
      ? "your running before your break"
      : "your recent running";
  if (!targetTimeS || targetTimeS <= 0) return null;
  const meters = DISTANCE_METERS[distance];
  const targetVdot = vdotFromRace(meters, targetTimeS);
  if (targetVdot <= 0) return null;
  const table = paceTableFromFitness(runFitness ?? null);
  if (!table) return null;
  const currentVdot = table.vdot;
  const goalPaceS = targetTimeS / (meters / 1000);
  const gap = targetVdot - currentVdot;
  const band = raceTargetBand(gap);
  const phrase: Record<RaceTargetBand, string> = {
    on_track: typedRace
      ? `${running} points to this`
      : `${running} already implies this shape`,
    within_reach: `within reach of ${running}`,
    stretch: `a stretch beyond ${running}`,
    long_shot: `well beyond what ${running} implies`,
  };
  // A2 feasibility gate: on long_shot the prefill declines to prescribe
  // the goal pace (resolveRaceEnrichment gates on the SAME band scale), and
  // on a half or marathon stretch whose pace is past the runner's
  // threshold (`goalPaceHeldBack`, the gate's own rule), so the verdict
  // says so — the one honest line explaining why sessions keep their
  // fitness-derived paces. A 5K or 10K goal never sets a training pace, so
  // only its long shot says it.
  const enriches = distance === "half" || distance === "marathon";
  const holdNote =
    band === "long_shot" ||
    (enriches && goalPaceHeldBack(currentVdot, targetVdot, goalPaceS))
      ? " Training paces stay on your current fitness until the gap closes."
      : "";
  /* The runs on record, else the minutes they gave, at the middle of their
     easy band: most of a week is run there, and a week's distance is all the
     range reads. */
  const stated =
    recordedKm === null && (input.statedWeeklyMinutes ?? 0) > 0
      ? input.statedWeeklyMinutes!
      : null;
  const weeklyKm =
    recordedKm ??
    (stated === null
      ? null
      : (stated * 60) / ((table.easy[0] + table.easy[1]) / 2));
  const durability =
    distance === "marathon" && weeklyKm !== null
      ? marathonDurabilityRange(runFitness ?? null, weeklyKm)
      : null;
  const range =
    durability && durability.slowS > targetTimeS + 600
      ? `${toTheMinute(durability.fastS)} to ${toTheMinute(durability.slowS)}`
      : null;
  /* A goal inside the range is not told the range is likelier than itself:
     4:00 read "3:59 to 4:24 is more likely". Weighed to the minute, as the
     range reads. */
  const minutesPast =
    Math.round(targetTimeS / 60) - Math.round((durability?.fastS ?? 0) / 60);
  const rangeReads =
    range && durability && minutesPast >= 0
      ? `${range} is likely, and this is ${
          minutesPast * 60 <= (durability.slowS - durability.fastS) / 2
            ? "at the fast end of it"
            : "within it"
        }`
      : range && `${range} is more likely`;
  // The week comes first where it doubts the goal: the race time approved it
  // in one sentence and the week questioned it in the next.
  const week =
    recordedKm !== null
      ? `the ${Math.round(distanceIn(recordedKm * 1000, unit))} ${distanceUnitLabel(unit)} a week you have run lately`
      : `the ${stated} minutes a week you told us`;
  const reading = rangeReads
    ? `at ${week}, ${rangeReads} (a Tropos estimate, not a promise)`
    : `${phrase[band]} (target fitness ${targetVdot.toFixed(1)} vs current ${currentVdot.toFixed(1)}, a Tropos estimate, not a promise)`;
  const line = `Goal pace ${paceMinSec(Math.round(goalPaceS), unit)} ${paceUnitLabel(unit)} · ${reading}.${holdNote}`;
  return {
    band,
    goalPaceS,
    targetVdot: Math.round(targetVdot * 10) / 10,
    currentVdot,
    line,
  };
}

/**
 * Eng1 call 18: what setup says under the race date while none is picked.
 * The race gets its distance's plan with no race date until a date is set
 * (`rollingGoalForRace`); a longer race is told it is a base for it.
 */
export function undatedRaceLine(distance: string): string {
  const goal = ROLLING_GOAL_NAMES[rollingGoalForRace(distance)];
  const forRace =
    distance === "5k" || distance === "10k"
      ? ""
      : `, a base for the ${raceDistanceLabel(distance)
          .toLowerCase()
          .replace(/k$/, "K")}`;
  return `No date yet? Until you set one, your plan is ${goal}${forRace}. Add the date in Run plan when you have it.`;
}
