/**
 * The activity level a plan's own training asks for (G1).
 *
 * The daily target is the resting burn times one of five multipliers
 * (`tdee.ts`), and it is flat: training is inside it, never added on the
 * day (Nutr1). That is only true when the multiplier counts the training.
 * It was set from the lift days alone, so everyone who only runs was
 * "light": a woman of 62 kg was given 1,822 kcal whether she ran 25 or
 * 81 km a week, and at 81 km the running takes about 740 of them a day.
 *
 * So the level comes from the plan's ordinary week (`plannedTraining.ts`):
 *
 *   a day's need = rest × 1.2 + (the week's running + its lifting) / 7
 *
 * matched to the nearest of the five multipliers. The day outside training
 * is taken as a desk day (1.2), because the steps offer reads the rest of
 * it (`stepActivity.ts`). Running is priced by its distance and lifting by
 * its minutes, with the figures the app shows for a finished session
 * (`workoutBurn.ts`): about 1.04 kcal a kilo a kilometre, and 4.5 MET.
 *
 * Energy, not days: three lifts and three runs counted as six training
 * days would overshoot the need by 600 to 800 kcal.
 *
 * NEVER BELOW THE LIFT DAYS' LEVEL. Someone who lifts keeps the level their
 * lift days gave them before. The same sum says that level is high for four
 * lift days and more, but lowering lifters' food is its own decision and
 * this is not it.
 *
 * Matching to the nearest multiplier and the 1.2 day are Tropos heuristics.
 * The multipliers are the usual ones for Mifflin-St Jeor.
 */
import { ACTIVITY_MULTIPLIERS, restingBurn, type ActivityLevel } from "./tdee";
import { profileAge } from "./age";
import {
  distanceIn,
  distanceUnitLabel,
  type DistanceUnit,
} from "./distanceUnits";
import type { Sex } from "./sex";
import { ACTIVITY_LEVEL_ORDER, type ActivityOfferWords } from "./stepActivity";
import { estimateLiftBurn, estimateRunBurn } from "./workoutBurn";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

/** The higher of two levels. */
export function higherLevel(a: ActivityLevel, b: ActivityLevel): ActivityLevel {
  return ACTIVITY_LEVEL_ORDER.indexOf(a) >= ACTIVITY_LEVEL_ORDER.indexOf(b)
    ? a
    : b;
}

/** A plan's ordinary week (`plannedTraining.ts`). */
export interface PlannedTraining {
  /** Runs in the week, and the km they come to. */
  runs: number;
  runKm: number;
  liftDays: number;
  /** The length the lifts are fitted to; null takes an hour. */
  sessionMinutes: number | null;
  /** The plan holds a race's last weeks alone, so there was no ordinary week
   *  to read: enough for setup's first target, not to ask for a new one. */
  lastWeeksOnly?: true;
}

export interface TrainingBody {
  weightKg: number;
  heightCm: number;
  age: number;
  /** Absent for someone who did not say: the midpoint, as the target's. */
  sex?: Sex | null;
}

export interface TrainingWeek {
  liftDays: number;
  sessionMinutes?: number | null;
  weeklyRunKm: number;
}

/** The minutes a lift with no stored length is counted at. */
const DEFAULT_SESSION_MINUTES = 60;

/** The level the lift days alone give, which nothing here goes below. */
export function activityLevelForLiftDays(liftDays: number): ActivityLevel {
  if (liftDays >= 6) return "very_active";
  return liftDays >= 4 ? "moderate" : "light";
}

/** What a day of this training week needs, kcal: rest, a desk day's
 *  moving about, and a seventh of the week's training. */
export function dailyNeedForTraining(
  body: TrainingBody,
  week: TrainingWeek
): number {
  const rest = restingBurn(body.weightKg, body.heightCm, body.age, body.sex);
  const running = estimateRunBurn({
    distanceKm: week.weeklyRunKm,
    bodyweightKg: body.weightKg,
  });
  const lifting =
    Math.max(0, week.liftDays) *
    estimateLiftBurn({
      durationMinutes: week.sessionMinutes || DEFAULT_SESSION_MINUTES,
      // No load planned here: the middle of the lift METs (4.5).
      tonnageKg: 0,
      bodyweightKg: body.weightKg,
      completedSetCount: 0,
    });
  return Math.round(
    rest * ACTIVITY_MULTIPLIERS.sedentary + (running + lifting) / 7
  );
}

/** The level whose multiplier is nearest `multiple`. */
function nearestLevel(multiple: number): ActivityLevel {
  return ACTIVITY_LEVEL_ORDER.reduce((best, level) =>
    Math.abs(ACTIVITY_MULTIPLIERS[level] - multiple) <
    Math.abs(ACTIVITY_MULTIPLIERS[best] - multiple)
      ? level
      : best
  );
}

/** The week's need as a multiple of rest; NaN where there is no body. */
function needMultiple(body: TrainingBody, week: TrainingWeek): number {
  const rest = restingBurn(body.weightKg, body.heightCm, body.age, body.sex);
  return rest > 0 ? dailyNeedForTraining(body, week) / rest : NaN;
}

/** The activity level for a plan's week: the multiplier nearest its need,
 *  and never below the lift days' own level. */
export function activityLevelForTraining(
  input: TrainingBody & TrainingWeek
): ActivityLevel {
  const floor = activityLevelForLiftDays(input.liftDays);
  const multiple = needMultiple(input, input);
  return Number.isFinite(multiple)
    ? higherLevel(nearestLevel(multiple), floor)
    : floor;
}

/** How far past the halfway mark between two multipliers the need must be
 *  before a stored level is said to be wrong: 0.01 of rest, what two or
 *  three kilos of body weight move it. A Tropos heuristic. Without it a kilo
 *  lost would ask a person sitting on the line to change level, and a kilo
 *  gained to change back. */
const LEVEL_MARGIN = 0.01;

/** The profile's fields a plan's level is worked out from. */
export interface PlanLevelProfile {
  weightKg?: number | null;
  heightCm?: number | null;
  birthYear?: number | null;
  age?: number | null;
  sex?: Sex | null;
}

/** The body the target itself is worked out for, with the same stand-ins
 *  (`buildActivityLevelPersistPayload`). */
export function bodyOf(profile: PlanLevelProfile): TrainingBody {
  return {
    weightKg: profile.weightKg || 70,
    heightCm: profile.heightCm ?? 170,
    age: profileAge(profile) ?? 25,
    sex: profile.sex,
  };
}

const weekOf = (planned: PlannedTraining): TrainingWeek => ({
  liftDays: planned.liftDays,
  sessionMinutes: planned.sessionMinutes,
  weeklyRunKm: planned.runKm,
});

/** The level this person's plan works out at. */
export function activityLevelForPlan(
  profile: PlanLevelProfile,
  planned: PlannedTraining
): ActivityLevel {
  return activityLevelForTraining({ ...bodyOf(profile), ...weekOf(planned) });
}

/**
 * The level the plan asks for in place of `stored`, or null where the
 * stored one holds the plan's training. A need within `LEVEL_MARGIN` of the
 * line between the two leaves the stored level alone.
 */
export function planLevelMove(
  stored: ActivityLevel,
  profile: PlanLevelProfile,
  planned: PlannedTraining
): ActivityLevel | null {
  const to = activityLevelForPlan(profile, planned);
  if (to === stored) return null;
  const up = higherLevel(to, stored) === to;
  const multiple = needMultiple(bodyOf(profile), weekOf(planned));
  const eased = higherLevel(
    nearestLevel(multiple + (up ? -LEVEL_MARGIN : LEVEL_MARGIN)),
    activityLevelForLiftDays(planned.liftDays)
  );
  return eased === stored ? null : to;
}

/** Whether a target at `stored` holds the training the plan asks for. */
export function levelCoversPlan(
  stored: ActivityLevel,
  profile: PlanLevelProfile,
  planned: PlannedTraining
): boolean {
  const move = planLevelMove(stored, profile, planned);
  return move === null || higherLevel(move, stored) === stored;
}

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** "about 45 km", in the reader's unit, to the whole one. The two stay on
 *  one line. */
function aboutDistance(km: number, unit: DistanceUnit): string {
  return `about ${Math.round(distanceIn(km * 1000, unit))}\u00a0${distanceUnitLabel(unit)}`;
}

/** The training a level was set for: "5 runs a week, about 45 km",
 *  "3 lifts and 3 runs a week, about 25 km", "4 lifts a week". Null for a
 *  plan with neither. */
export function plannedTrainingPhrase(
  planned: PlannedTraining,
  unit: DistanceUnit
): string | null {
  const parts = [
    ...(planned.liftDays > 0 ? [count(planned.liftDays, "lift")] : []),
    ...(planned.runs > 0 ? [count(planned.runs, "run")] : []),
  ];
  if (parts.length === 0) return null;
  const week = `${parts.join(" and ")} a week`;
  return planned.runs > 0 && planned.runKm >= 1
    ? `${week}, ${aboutDistance(planned.runKm, unit)}`
    : week;
}

/** The offer's words: what the plan holds now, and the two targets. */
export function planLevelOfferWords(
  planned: PlannedTraining,
  targets: { now: number; next: number },
  unit: DistanceUnit
): ActivityOfferWords {
  const running =
    planned.runs > 0 && planned.runKm >= 1
      ? aboutDistance(planned.runKm, unit)
      : null;
  const lifting = planned.liftDays > 0 ? count(planned.liftDays, "lift") : null;
  const week = [running, lifting].filter(Boolean).join(" and ");
  return {
    heading: week
      ? `Your plan now has ${week} a week.`
      : "Your plan now has no lifts or runs.",
    line: `Eat ${formatCalories(targets.next)} ${CALORIE_UNIT} a day?`,
    target: null,
    caveat: null,
    accept: `Use ${formatCalories(targets.next)}`,
    keep: `Keep ${formatCalories(targets.now)}`,
  };
}
