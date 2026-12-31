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
 * LIFTERS KEEP THEIR LIFT DAYS' LEVEL, WITH ONE STEP OFF AT SIX DAYS. The
 * sum above also says that level is about 230 kcal a day high at four lift
 * days and 690 at six, and on its own it is not good enough evidence to take
 * food away with. Its day outside training is 1.2, and measured days are
 * busier: over 890 adults the middle one was 1.63 times rest, a quarter were
 * under 1.49 and a tenth under 1.40 (doubly labelled water; SACN, Dietary
 * Reference Values for Energy, 2011, table 10, read in full). So a day of
 * 1.63 is taken instead (`ORDINARY_DAY`), with the week's lifting and
 * running on top, each once:
 *
 *   - four lift days of an hour come to about 1.72 and are given 1.55, so
 *     nothing comes off;
 *   - six come to about 1.77 and were given 1.9, so the level is the nearest
 *     one, 1.725: about 240 kcal a day less at 62 kg and 310 at 80 kg;
 *   - six and a few km of running, or six of an hour and a half, do reach
 *     1.9 and keep it.
 *
 * How sure: the middle half of those adults spans 1.49 to 1.78, about 500
 * kcal a day at 80 kg, and no lifters were measured in a study we found. The
 * learned target corrects either way, for Pro only, so an account that has
 * the higher level is asked and not moved (`usePlanLevelOffer`).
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
import {
  ACTIVITY_LEVEL_ORDER,
  ACTIVITY_SHORT_NAMES,
  type ActivityOfferWords,
} from "./stepActivity";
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

/** A whole day for an adult who is up and about, as a multiple of rest: the
 *  middle of 890 measured ones (SACN 2011, above). Some of them trained, so
 *  it is a full day, not a quiet one. */
const ORDINARY_DAY = 1.63;

/** The most the lift days alone give: a lifter's level is this, or a step
 *  under it where their week does not reach it (`levelAt`). */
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

/** An ordinary day with this week's training on top, as a multiple of rest.
 *  An hour of lifting takes the place of an hour at rest, so that hour's one
 *  MET comes off its cost (4.5, `workoutBurn.ts`; the Compendium of Physical
 *  Activities 2024 has 3.5 for sets of 8 to 15 and 6.0 for hard lifting). */
function ordinaryDayMultiple(body: TrainingBody, week: TrainingWeek): number {
  const rest = restingBurn(body.weightKg, body.heightCm, body.age, body.sex);
  const running = estimateRunBurn({
    distanceKm: week.weeklyRunKm,
    bodyweightKg: body.weightKg,
  });
  const liftMinutes =
    Math.max(0, week.liftDays) *
    (week.sessionMinutes || DEFAULT_SESSION_MINUTES);
  const lifting =
    estimateLiftBurn({
      durationMinutes: liftMinutes,
      tonnageKg: 0,
      bodyweightKg: body.weightKg,
      completedSetCount: 0,
    }) -
    (liftMinutes / 60) * body.weightKg;
  return ORDINARY_DAY + (running + lifting) / 7 / rest;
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

/** The level for a week: the multiplier nearest its need, and for a lifter
 *  never below the lift days' own level, itself brought down to what an
 *  ordinary day with the week's training reaches. `shift` moves both sums,
 *  for a need near the line between two levels. */
function levelAt(
  body: TrainingBody,
  week: TrainingWeek,
  shift = 0
): ActivityLevel {
  const liftDays = activityLevelForLiftDays(week.liftDays);
  const multiple = needMultiple(body, week);
  if (!Number.isFinite(multiple)) return liftDays;
  const reached = nearestLevel(ordinaryDayMultiple(body, week) + shift);
  const floor =
    higherLevel(liftDays, reached) === liftDays ? reached : liftDays;
  return higherLevel(nearestLevel(multiple + shift), floor);
}

/** The activity level for a plan's week (`levelAt`). */
export function activityLevelForTraining(
  input: TrainingBody & TrainingWeek
): ActivityLevel {
  return levelAt(input, input);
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
  const eased = levelAt(
    bodyOf(profile),
    weekOf(planned),
    up ? -LEVEL_MARGIN : LEVEL_MARGIN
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
  offer: { planned: PlannedTraining; from: ActivityLevel; to: ActivityLevel },
  targets: { now: number; next: number },
  unit: DistanceUnit
): ActivityOfferWords {
  const { planned, from, to } = offer;
  const running =
    planned.runs > 0 && planned.runKm >= 1
      ? aboutDistance(planned.runKm, unit)
      : null;
  const lifting = planned.liftDays > 0 ? count(planned.liftDays, "lift") : null;
  const week = [running, lifting].filter(Boolean).join(" and ");
  const down = targets.next < targets.now;
  const answers = {
    accept: `Use ${formatCalories(targets.next)}`,
    keep: `Keep ${formatCalories(targets.now)}`,
  };
  // Occupation is not collected, so leave room for it in the decision.
  const caveat = down
    ? "Keep your current target if you’re on your feet at work or your weight is on track."
    : null;
  // The level the lift days alone give, still the stored one: the plan has
  // not changed, how the app counts it has. The six-day lifter's.
  if (lifting && down && from === activityLevelForLiftDays(planned.liftDays))
    return {
      heading: "A new estimate for your week",
      line: `Your plan has ${week} a week${planned.sessionMinutes ? ` at ${planned.sessionMinutes} min per lift` : ""}. Our ${ACTIVITY_SHORT_NAMES[to]} estimate is ${formatCalories(targets.next)} ${CALORIE_UNIT} a day, ${formatCalories(targets.now - targets.next)} less.`,
      target: null,
      caveat,
      ...answers,
      evenly: true,
    };
  return {
    heading: week
      ? `Your plan now has ${week} a week.`
      : "Your plan now has no lifts or runs.",
    line: `Eat ${formatCalories(targets.next)} ${CALORIE_UNIT} a day?`,
    target: null,
    caveat,
    ...answers,
    ...(down ? { evenly: true as const } : {}),
  };
}
