/**
 * Losing weight through a race build (G2): when next week's running takes
 * the day's food under what the body uses at rest, Food offers to slow the
 * cut until the race, and offers the old pace back afterwards.
 *
 * WHAT IS COMPARED. The everyday target, less a seventh of next week's
 * planned running, against resting burn (Mifflin-St Jeor). Resting burn
 * stands in for the energy a body needs beside its training: sport science
 * counts it per kg of lean mass, which the app does not know (IOC consensus
 * on low energy availability, 2023, doi 10.1136/bjsports-2023-106994;
 * abstract read by search only). A comparison, never a finding about a
 * person: the words name the running and the food and nothing about health.
 *
 * WHO IS ASKED. Someone losing faster than `SLOWED_RATE_KG` whose race build
 * is a real part of their day (`MIN_RUNNING_SHARE`). That last part is
 * ours: a cut of 0.5 kg a week takes 550 kcal a day, which is more than the
 * day's moving about for nearly everybody, so the sum alone also came out
 * short for someone running 12 km a week for a 5K, where the running is
 * not the reason.
 *
 * Pure: the profile, the target and next week's running in, the offer out.
 */
import type { UserProfile } from "./auth";
import { addLocalDays, localDateString, parseLocalDate } from "./dateHelpers";
import {
  attestedWeeklyRateKg,
  buildGoalWeightPersistPayload,
  type GoalWeightPersistPayload,
} from "./goalWeightPlan";
import { getNutritionPhase } from "./nutritionPhase";
import type { ActivityOfferWords } from "./stepActivity";
import { POST_RACE_EXCLUDE_DAYS } from "./taperNutrition";
import { ACTIVITY_MULTIPLIERS, restingBurn } from "./tdee";
import { bodyOf } from "./trainingActivityLevel";
import { bodyWeightRateUnit, kgToLb, type BodyWeightUnit } from "./weightUnits";
import { estimateRunBurn } from "./workoutBurn";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import type { PlanPhase } from "@/features/program/planShapeLayout";

/** The pace a slowed cut loses at: the slowest Settings, Nutrition has. */
export const SLOWED_RATE_KG = 0.25;

/** The least the running takes, as a share of resting burn, before it is
 *  what leaves the day short: as much as a desk day's moving about (the
 *  sedentary multiplier's 0.2). About 29 km a week at 62 kg and 30 km at
 *  80 kg. A Tropos heuristic. */
const MIN_RUNNING_SHARE = ACTIVITY_MULTIPLIERS.sedentary - 1;

/** Next week as the plan holds it (`nextRunWeek`). */
export interface NextRunWeek {
  runKm: number;
  phase: PlanPhase | null;
}

/** `users/{uid}/settings/raceCut`: what was answered. */
export interface RaceCutAnswers {
  /** The race and rate "Keep it" was tapped on (`keptKey`). */
  kept?: unknown;
  /** The kg a week the person was losing before they slowed it. Null once
   *  the offer to go back is answered. */
  slowedFrom?: unknown;
  /** The race it was slowed for, "YYYY-MM-DD". */
  race?: unknown;
}

export interface RaceCutOffer {
  kind: "slow" | "resume";
  /** Unsigned kg a week, now and as offered. */
  from: number;
  to: number;
  race: string;
  nextTarget: number;
  payload: GoalWeightPersistPayload;
}

/** "Keep it" stands for this race at this rate: a faster cut, or another
 *  race, is asked about again. */
export const keptKey = (race: string, rateKg: number) => `${race}:${rateKg}`;

/** The race ahead on `today`, "YYYY-MM-DD", or null. */
export function raceAhead(profile: UserProfile, today: string): string | null {
  const date = profile.raceGoal?.targetDate;
  return profile.runMode === "race_prep" && date && date >= today ? date : null;
}

/** The kg a week being lost, or null: not losing, or a target the person
 *  typed, which no rate moves. */
export function cutRateKg(profile: UserProfile): number | null {
  if (profile.customCalorieTarget) return null;
  const rate = attestedWeeklyRateKg(profile);
  return rate !== null && rate < 0 ? -rate : null;
}

/** Whether `runKm` in a week leaves the day's food under resting burn, and
 *  is itself a real part of the day (`MIN_RUNNING_SHARE`). */
export function runningLeavesLittle(
  profile: UserProfile,
  target: number,
  runKm: number
): boolean {
  const { weightKg, heightCm, age, sex } = bodyOf(profile);
  const rest = restingBurn(weightKg, heightCm, age, sex);
  const running =
    estimateRunBurn({ distanceKm: runKm, bodyweightKg: weightKg }) / 7;
  return running >= rest * MIN_RUNNING_SHARE && target - running < rest;
}

/** The save that loses `rateKg` a week, or null where it would also end
 *  the cut (the goal-reached prompt's question, not this one's). */
function atRate(
  profile: UserProfile,
  rateKg: number,
  learned: boolean
): Pick<RaceCutOffer, "payload" | "nextTarget"> | null {
  const currentKg = profile.weightKg;
  const goalKg = profile.goalWeightKg;
  if (!currentKg || !goalKg) return null;
  const { payload, plan } = buildGoalWeightPersistPayload({
    profile,
    currentKg,
    targetKg: goalKg,
    rateKgPerWeek: rateKg,
  });
  if (plan.fitnessGoal !== getNutritionPhase(profile)) return null;
  const nextTarget = learned
    ? payload.adaptiveCapState?.lastApplied
    : payload.targetCalories;
  return typeof nextTarget === "number" ? { payload, nextTarget } : null;
}

export interface RaceCutInput {
  profile: UserProfile;
  /** The target of an ordinary day (`everydayTarget`). */
  target: number;
  /** The target is the learned one. */
  learned: boolean;
  today: string;
}

/**
 * The offer to slow the cut, or null.
 *
 * Race week is left alone, and so is the taper, when every account's target
 * already goes back to maintenance (`resolveTaper`).
 */
export function slowCutOffer(
  input: RaceCutInput & { next: NextRunWeek | null }
): RaceCutOffer | null {
  const { profile, target, learned, today, next } = input;
  const race = raceAhead(profile, today);
  const from = cutRateKg(profile);
  if (!race || !next || from === null || from <= SLOWED_RATE_KG) return null;
  if (next.phase === null || next.phase === "race") return null;
  if (next.phase === "taper") return null;
  if (!runningLeavesLittle(profile, target, next.runKm)) return null;
  const change = atRate(profile, SLOWED_RATE_KG, learned);
  // One the calorie floor swallows is no help.
  if (!change || change.nextTarget <= target) return null;
  return { kind: "slow", from, to: SLOWED_RATE_KG, race, ...change };
}

/**
 * The other half of "until the race": the offer to go back to the pace the
 * cut had, a week after it (`POST_RACE_EXCLUDE_DAYS`, the week the food
 * maths already leaves alone), or at once where the race has gone from the
 * plan. With another race ahead the cut stays slowed until that one, and a
 * pace changed since in Settings is the person's own. The race that counts is
 * the plan's own once it has been run: one moved or added since the cut was
 * slowed was asked about the morning after it.
 *
 * Never while something hurts or they are ill (D2, `RunPlan.pause`): Tropos
 * does not ask someone to eat less then. It asks once they say they are
 * better.
 */
export function resumeCutOffer(
  input: RaceCutInput & {
    answers: RaceCutAnswers;
    /** A pause is on the run plan, whatever became of the race. */
    paused: boolean;
  }
): RaceCutOffer | null {
  const { profile, target, learned, today, answers } = input;
  if (input.paused) return null;
  const { slowedFrom: to } = answers;
  const run = profile.raceGoal?.targetDate;
  const race = run && run < today ? run : answers.race;
  if (typeof to !== "number" || typeof race !== "string") return null;
  if (to <= SLOWED_RATE_KG || cutRateKg(profile) !== SLOWED_RATE_KG)
    return null;
  if (raceAhead(profile, today)) return null;
  const weekAfter = localDateString(
    addLocalDays(parseLocalDate(race), POST_RACE_EXCLUDE_DAYS)
  );
  if (today >= race && today <= weekAfter) return null;
  const change = atRate(profile, to, learned);
  if (!change || change.nextTarget >= target) return null;
  return { kind: "resume", from: SLOWED_RATE_KG, to, race, ...change };
}

/** "0.25 kg", "0.55 lb": a week's loss in the reader's unit. */
export function lossPerWeek(rateKg: number, unit: BodyWeightUnit): string {
  return bodyWeightRateUnit(unit) === "lb"
    ? `${kgToLb(rateKg).toFixed(2)} lb`
    : `${rateKg} kg`;
}

/** The card's words. */
export function raceCutWords(
  offer: RaceCutOffer,
  unit: BodyWeightUnit
): ActivityOfferWords {
  const kcal = `${formatCalories(offer.nextTarget)} ${CALORIE_UNIT} a day`;
  const now = lossPerWeek(offer.from, unit);
  const next = lossPerWeek(offer.to, unit);
  return offer.kind === "slow"
    ? {
        heading: "Your daily target is low for next week’s running.",
        line: "Lose weight more slowly until the race?",
        target: `You would eat ${kcal} and lose ${next} a week in place of ${now}.`,
        caveat: null,
        accept: "Slow it down",
        keep: "Keep it",
      }
    : {
        heading: "You slowed your weight loss for the race.",
        line: `Go back to losing ${next} a week?`,
        target: `You would eat ${kcal}.`,
        caveat: null,
        accept: "Go back",
        keep: `Stay at ${now}`,
      };
}
