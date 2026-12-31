/**
 * What Pro's jobs would do for this person, in their own numbers (owner, 24
 * December 2026): their target and where their logs point it, their longest
 * lift chart, their week of a race plan, a training day beside a rest day.
 *
 * Every figure is worked out by the code that does the job for a Pro
 * account, so the offer cannot promise a number Pro would not give. Where
 * the app has nothing of the person's yet the example is null and the
 * picture is a sample, named as one.
 */
import {
  applyWeeklyCap,
  capStateToKeep,
  resolveAdaptiveTarget,
  type CapState,
} from "@/lib/adaptiveTarget";
import { addLocalDays, localDateString } from "@/lib/dateHelpers";
import {
  classifyDayIntensity,
  tierFromDayType,
  type DayIntensity,
} from "@/lib/dayIntensity";
import { knownRestingBurn } from "@/lib/foodAfterTraining";
import { learnedGoalOffset } from "@/lib/goalWeightPlan";
import { liftProgress, type TopSet } from "@/lib/liftProgress";
import { getAdjustedTargets, programForNutrition } from "@/lib/phaseNutrition";
import { isProRaceDistance, proRaceName } from "@/lib/racePlanAccess";
import { isAdaptiveExcludedDate } from "@/lib/taperNutrition";
import type { ProJob } from "@/components/paywall/proIncludesCopy";
import type { ProgramState } from "@/features/program/programTypes";
import type { UserProfile } from "@/lib/auth";
import type { Workout } from "@/lib/savedWorkouts";

/** How far back a free account's charts reach: 3 months, the "3M" range
 *  (`historyAccess.ts`). */
export const FREE_CHART_DAYS = 90;

/** How far back the lift example reads: the year Pro's "1Y" range draws. */
export const LIFT_EXAMPLE_DAYS = 365;

/** Sessions a lift needs from before the free 3 months for its line to
 *  show anything Pro would add. */
const LIFT_EXAMPLE_OLDER_SESSIONS = 3;

export interface TargetExample {
  /** The target they follow now, from the formula. */
  now: number;
  /** Where their meals and weigh-ins point, once there are enough of both;
   *  null before that. */
  personal: number | null;
  /** The target each week from this one until it arrives, as Pro would move
   *  it (`applyWeeklyCap`), at most four. Empty before there is a personal
   *  target. */
  weeks: number[];
  /** 0 to 1: how much of what it needs is logged. */
  gathered: number;
}

export function targetExample({
  profile,
  intakeByDay,
  weighIns,
  loaded,
  now,
}: {
  profile: UserProfile | null | undefined;
  intakeByDay: { dateKey: string; kcal: number }[];
  weighIns: { dateKey: string; weightKg: number }[];
  loaded: boolean;
  now: Date;
}): TargetExample | null {
  const formula = profile?.targetCalories;
  if (!profile || !formula || profile.customCalorieTarget) return null;
  const counts = (row: { dateKey: string }) =>
    !isAdaptiveExcludedDate(row.dateKey, profile);
  // Read as a free account's is, so nothing is applied or kept.
  const { view } = resolveAdaptiveTarget({
    hasUser: true,
    isPro: false,
    isManualOverride: false,
    formulaTarget: formula,
    goalOffset: learnedGoalOffset(profile),
    restingBurn: knownRestingBurn(profile),
    intakeByDay: intakeByDay.filter(counts),
    weighIns: weighIns.filter(counts),
    loaded,
    capPrev: null,
    now,
    latched: 0,
  });
  return {
    now: formula,
    personal: view.personalTarget,
    weeks:
      view.personalTarget === null
        ? []
        : weeksToPersonal(
            formula,
            view.personalTarget,
            capStateToKeep(
              profile.adaptiveCapState ?? null,
              knownRestingBurn(profile)
            ),
            now
          ),
    gathered: view.warmupFraction,
  };
}

/** The target week by week as the weekly cap would move it. `capPrev` is
 *  where Pro left it for someone who had Pro before: it stays on the
 *  profile, and Pro picks up from there (`useAdaptiveTdee`), not from the
 *  formula. */
function weeksToPersonal(
  from: number,
  to: number,
  capPrev: CapState | null,
  now: Date
): number[] {
  const weeks: number[] = [];
  let prev = capPrev;
  for (let week = 0; week < 4; week += 1) {
    const step = applyWeeklyCap({
      rawLearned: to,
      formulaTarget: from,
      prev,
      now: addLocalDays(now, week * 7),
    });
    weeks.push(step.applied);
    if (step.applied === Math.round(to)) break;
    prev = step.capState;
  }
  return weeks;
}

export interface MacroExample {
  training: { carbs: number; fat: number };
  rest: { carbs: number; fat: number };
}

/**
 * Their hardest training day beside a rest day, at the same calories. Null
 * where Pro would move nothing: with no fat to spare above the floor, which
 * is many people losing weight, every day has the same split.
 *
 * The day comes from the coming week of the plan, or from a plain lift day
 * where the plan is not read yet.
 */
export function trainingDayMacros(
  profile: UserProfile | null | undefined,
  program?: ProgramState | null,
  today: Date = new Date()
): MacroExample | null {
  if (!profile?.targetCalories && !profile?.customCalorieTarget) return null;
  const plan = programForNutrition(program, profile);
  const at = (tier: DayIntensity) =>
    getAdjustedTargets(profile, "lift", plan, tier);
  const rest = at("REST");
  const tiers: DayIntensity[] = plan
    ? Array.from({ length: 7 }, (_, i) =>
        classifyDayIntensity({
          date: addLocalDays(today, i),
          program: plan,
          weekSchedule:
            profile.weekSchedule?.length === 7
              ? profile.weekSchedule
              : undefined,
        })
      )
    : [tierFromDayType("lift")];
  const training = tiers
    .map(at)
    .reduce((best, day) => (day.carbs > best.carbs ? day : best), rest);
  if (training.carbs <= rest.carbs) return null;
  return {
    training: { carbs: training.carbs, fat: training.fat },
    rest: { carbs: rest.carbs, fat: rest.fat },
  };
}

/** Whether any training day of theirs could shift, as Food's own gate works
 *  it out for the day. The hardest day has the lowest fat floor, so if it
 *  would not move, none would. */
export function macrosCouldShift(
  profile: UserProfile | null | undefined
): boolean {
  if (!profile?.targetCalories && !profile?.customCalorieTarget) return false;
  const carbs = (tier: DayIntensity) =>
    getAdjustedTargets(profile, "lift", undefined, tier).carbs;
  return carbs("HARD") > carbs("REST");
}

export interface LiftExample {
  name: string;
  first: TopSet;
  latest: TopSet;
  points: { day: string; value: number }[];
  /** The first day a free account's chart shows. */
  freeFrom: string;
}

/** The first of their main lifts (`liftProgress`'s order) with a line that
 *  starts before the free 3 months. Null when none does. */
export function liftExample(
  workouts: readonly Workout[],
  today: Date
): LiftExample | null {
  const freeFrom = localDateString(addLocalDays(today, -FREE_CHART_DAYS));
  const row = liftProgress(workouts, {
    sinceKey: localDateString(addLocalDays(today, -LIFT_EXAMPLE_DAYS)),
    today,
  }).find(
    (lift) =>
      lift.days.filter((day) => day < freeFrom).length >=
      LIFT_EXAMPLE_OLDER_SESSIONS
  );
  if (!row) return null;
  return {
    name: row.name,
    first: row.first,
    latest: row.latest,
    points: row.series.map((value, i) => ({ day: row.days[i], value })),
    freeFrom,
  };
}

export interface RaceExample {
  /** "half marathon". */
  race: string;
  eventName: string | null;
  targetDate: string | null;
  /** From 1. */
  week: number;
  totalWeeks: number;
}

/** Where they are in a race plan that Pro carries on past week 1. */
export function raceExample(
  profile: UserProfile | null | undefined,
  program: ProgramState | null | undefined
): RaceExample | null {
  const plan = program?.runPlan;
  const goal = profile?.raceGoal ?? plan?.raceGoal;
  if (plan?.mode !== "race_prep" || !plan.totalWeeks) return null;
  if (!isProRaceDistance(goal?.distance)) return null;
  return {
    race: proRaceName(goal.distance),
    eventName: goal.eventName?.trim() || null,
    targetDate: goal.targetDate ?? null,
    week: Math.min(plan.totalWeeks, (plan.currentWeek ?? 0) + 1),
    totalWeeks: plan.totalWeeks,
  };
}

/** Everything the offer can draw from this person's own data. */
export interface ProExamples {
  target: TargetExample | null;
  macros: MacroExample | null;
  lift: LiftExample | null;
  race: RaceExample | null;
  /** The jobs whose example is still being read. Until it is in, the offer
   *  holds the picture's place: a sample drawn first was swapped for the
   *  person's own a moment later, and moved the page. */
  reading: ReadonlySet<ProJob>;
}

export const NO_EXAMPLES: ProExamples = {
  target: null,
  macros: null,
  lift: null,
  race: null,
  reading: new Set(),
};
