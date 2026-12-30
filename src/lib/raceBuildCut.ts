/**
 * Losing weight through a race build (G2): when next week's running takes
 * the day's food under what the body uses at rest, Food offers to slow the
 * cut until the race, and offers the old pace back afterwards.
 *
 * WHAT IS COMPARED. The everyday target, less a seventh of next week's
 * planned running, against resting burn (Mifflin-St Jeor):
 * `foodAfterTraining.ts`, which says what the comparison stands on. A
 * comparison, never a finding about a person: the words name the running and
 * the food and nothing about health.
 *
 * WHO IS ASKED. Someone losing faster than `SLOWED_RATE_KG` whose race build
 * is a real part of their day (`MIN_TRAINING_SHARE`). That last part is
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
import { flooredPaceLabel, savedPaceAtFloor } from "./paceAtFloor";
import { POST_RACE_EXCLUDE_DAYS } from "./taperNutrition";
import { targetLeavesLittle, trainingLeavesLittle } from "./foodAfterTraining";
import { restingBurn } from "./tdee";
import { bodyOf, type PlannedTraining } from "./trainingActivityLevel";
import { bodyWeightRateUnit, kgToLb, type BodyWeightUnit } from "./weightUnits";
import { estimateRunBurn } from "./workoutBurn";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import type { PlanPhase } from "@/features/program/planShapeLayout";

/** The pace a slowed cut loses at: the slowest Settings, Nutrition has. */
export const SLOWED_RATE_KG = 0.25;

/** The paces Settings, Nutrition has, fastest first. */
export const CUT_PACES_KG = [0.75, 0.5, SLOWED_RATE_KG] as const;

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
  /** Going back, the pace the cut had, where the one offered is slower. */
  was?: number;
  /** What the cut loses where the lowest target decides it, not `from`. */
  loses?: number;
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
 *  is itself a real part of the day (`trainingLeavesLittle`). */
export function runningLeavesLittle(
  profile: UserProfile,
  target: number,
  runKm: number
): boolean {
  const { weightKg, heightCm, age, sex } = bodyOf(profile);
  const rest = restingBurn(weightKg, heightCm, age, sex);
  const running =
    estimateRunBurn({ distanceKm: runKm, bodyweightKg: weightKg }) / 7;
  return trainingLeavesLittle(rest, target, running);
}

/** The save that loses `rateKg` a week, or null where it would also end
 *  the cut (the goal-reached prompt's question, not this one's). */
export function cutAtRate(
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
  const change = cutAtRate(profile, SLOWED_RATE_KG, learned);
  // One the calorie floor swallows is no help.
  if (!change || change.nextTarget <= target) return null;
  const loses = savedPaceAtFloor(profile, learned);
  return {
    kind: "slow",
    from,
    to: SLOWED_RATE_KG,
    race,
    ...(loses !== null ? { loses } : {}),
    ...change,
  };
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
 * It is the old pace or, where that would leave less than the body uses at
 * rest beside the plan the person has now, the fastest one that does not.
 * With none, nothing is offered: the quiet line (`lowTarget.ts`) would call
 * it too low the moment it was taken.
 *
 * Never while something hurts or they are ill (D2, `RunPlan.pause`): Tropos
 * does not ask someone to eat less then. It asks once they say they are
 * better.
 */
export function resumeCutOffer(
  input: RaceCutInput & {
    answers: RaceCutAnswers;
    planned: PlannedTraining | null;
    logged?: PlannedTraining | null;
    /** A pause is on the run plan, whatever became of the race. */
    paused: boolean;
  }
): RaceCutOffer | null {
  const { profile, target, learned, today, answers, planned } = input;
  if (input.paused) return null;
  const { slowedFrom: was } = answers;
  const run = profile.raceGoal?.targetDate;
  const race = run && run < today ? run : answers.race;
  if (typeof was !== "number" || typeof race !== "string") return null;
  if (was <= SLOWED_RATE_KG || cutRateKg(profile) !== SLOWED_RATE_KG)
    return null;
  if (raceAhead(profile, today)) return null;
  const weekAfter = localDateString(
    addLocalDays(parseLocalDate(race), POST_RACE_EXCLUDE_DAYS)
  );
  if (today >= race && today <= weekAfter) return null;
  for (const to of [was, ...CUT_PACES_KG.filter((pace) => pace < was)]) {
    if (to <= SLOWED_RATE_KG) break;
    const change = cutAtRate(profile, to, learned);
    if (!change || change.nextTarget >= target) continue;
    if (targetLeavesLittle(profile, change.nextTarget, planned, input.logged))
      continue;
    return {
      kind: "resume",
      from: SLOWED_RATE_KG,
      to,
      race,
      ...(to < was ? { was } : {}),
      ...change,
    };
  }
  return null;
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
  const floored =
    offer.loses === undefined ? null : flooredPaceLabel(offer.loses, unit);
  return offer.kind === "slow"
    ? {
        heading: "Your daily target is low for next week’s running.",
        line: "Lose weight more slowly until the race?",
        target: `You would eat ${kcal} and lose ${next} a week in place of ${floored ? `about ${floored}` : now}.`,
        caveat: null,
        accept: "Slow it down",
        keep: "Keep it",
      }
    : {
        heading: "You slowed your weight loss for the race.",
        line: offer.was
          ? `You were losing ${lossPerWeek(offer.was, unit)} a week. Lose ${next} a week now?`
          : `Go back to losing ${next} a week?`,
        target: `You would eat ${kcal}.`,
        caveat: null,
        accept: offer.was ? `Lose ${next} a week` : "Go back",
        keep: `Stay at ${now}`,
      };
}
