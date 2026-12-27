/**
 * What a daily target leaves a body beside its training, against what it
 * uses at rest: the one rule behind Food's two questions about a pace that
 * is too fast, the race build's (`raceBuildCut.ts`) and the quiet line's
 * (`lowTarget.ts`), so one never offers what the other then calls too low.
 *
 * Resting burn stands in for the energy a body needs beside its training:
 * sport science counts it per kg of lean mass, which the app does not know
 * (IOC consensus on low energy availability, 2023, doi
 * 10.1136/bjsports-2023-106994; abstract read by search only). A comparison
 * of the app's own numbers, never a finding about a person.
 */
import type { UserProfile } from "./auth";
import { profileAge } from "./age";
import { MIN_TARGET_CALORIES } from "./macroConstants";
import { ACTIVITY_MULTIPLIERS, restingBurn } from "./tdee";
import type { PlannedTraining } from "./trainingActivityLevel";
import { estimateLiftBurn, estimateRunBurn } from "./workoutBurn";

/** The least the training takes, as a share of resting burn, before it is
 *  what leaves the day short: as much as a desk day's moving about (the
 *  sedentary multiplier's 0.2). Under it a cut of 0.5 kg a week, 550 kcal a
 *  day, is the reason on its own. About 29 km a week at 62 kg and 30 km at
 *  80 kg, or three lifts of an hour with 14 km. A Tropos heuristic. */
const MIN_TRAINING_SHARE = ACTIVITY_MULTIPLIERS.sedentary - 1;

/** Whether `trainingKcal` a day leaves `target` under `rest`, and is itself
 *  a real part of the day. */
export const trainingLeavesLittle = (
  rest: number,
  target: number,
  trainingKcal: number
): boolean =>
  trainingKcal >= rest * MIN_TRAINING_SHARE && target - trainingKcal < rest;

/** A seventh of the plan's ordinary week, kcal, priced as a finished session
 *  is (`workoutBurn.ts`); an hour a lift where no length is stored. */
export function dailyTrainingKcal(
  weightKg: number,
  planned: PlannedTraining
): number {
  const lift = estimateLiftBurn({
    durationMinutes: planned.sessionMinutes || 60,
    tonnageKg: 0,
    bodyweightKg: weightKg,
    completedSetCount: 0,
  });
  const running = estimateRunBurn({
    distanceKm: planned.runKm,
    bodyweightKg: weightKg,
  });
  return (planned.liftDays * lift + running) / 7;
}

/** The least a body of these numbers uses at rest in a day, kcal, or null
 *  where they are not all known. With no sex given, the lower of the two
 *  sums, so what is said is true either way. */
export function knownRestingBurn(profile: UserProfile): number | null {
  const age = profileAge(profile);
  const { weightKg, heightCm, sex } = profile;
  if (
    !weightKg ||
    !heightCm ||
    age === undefined ||
    !Number.isFinite(weightKg) ||
    !Number.isFinite(heightCm) ||
    weightKg <= 0 ||
    heightCm <= 0
  )
    return null;
  const rest = restingBurn(weightKg, heightCm, age, sex ?? "female");
  return Number.isFinite(rest) && rest > 0 ? rest : null;
}

/** From here up resting burn is high and a target a little under it is
 *  ordinary at these paces, so only one well under counts: a Tropos
 *  heuristic. */
const HIGH_BMI = 35;
/** Well under: more than a tenth below rest. A Tropos heuristic. */
const WELL_UNDER = 0.9;

/**
 * Whether `target` leaves this person less than they use at rest: on its own
 * ("rest"), or after planned ("training") or completed ("logged") work.
 * Check each independently so a logged session is never counted twice. Null
 * where it does not, or where that cannot be known.
 */
export function targetLeavesLittle(
  profile: UserProfile,
  target: number,
  planned: PlannedTraining | null,
  logged?: PlannedTraining | null
): "rest" | "training" | "logged" | null {
  if (!Number.isFinite(target) || target <= 0) return null;
  const rest = knownRestingBurn(profile);
  if (rest === null) return null;
  const metres = (profile.heightCm ?? 0) / 100;
  if ((profile.weightKg ?? 0) / (metres * metres) >= HIGH_BMI)
    return target < rest &&
      (target <= MIN_TARGET_CALORIES || target < rest * WELL_UNDER)
      ? "rest"
      : null;
  if (target < rest) return "rest";
  const under = (week: PlannedTraining | null | undefined) =>
    week &&
    trainingLeavesLittle(
      rest,
      target,
      dailyTrainingKcal(profile.weightKg!, week)
    );
  if (under(planned)) return "training";
  return under(logged) ? "logged" : null;
}
