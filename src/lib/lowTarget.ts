/**
 * A target under what the body uses at rest, said quietly, with a slower
 * pace one tap away. Losing 0.5 kg a week takes 550 kcal off the day, which
 * is more than a quiet day's moving about, so someone who trains little can
 * be given such a target by the pace they picked, and nothing said so.
 *
 * WHAT IT IS. A comparison of the app's own two numbers, the everyday target
 * and resting burn (Mifflin-St Jeor). Not a finding about a person, and not
 * a line anyone has to stay above: eating under resting burn for a while is
 * ordinary while losing weight, more so at a higher body weight. So it is a
 * fact and an offer, and the target has no floor at resting burn. The floor
 * it has (`MIN_TARGET_CALORIES`, 1,200) stands. A floor at resting burn
 * would refuse 0.5 kg a week to most people who sit for work.
 *
 * WHO SEES IT. Someone losing weight at a pace they can slow, whose resting
 * burn is known: weight, height and age stored. With no sex given the lower
 * of the two sums is used, so the line is true either way. Not at a BMI of
 * 35 or more (a Tropos heuristic): resting burn is high there, a target
 * under it is ordinary at these paces, and the line would be noise. Setup
 * takes nobody under 18 or below a BMI of 18.5 into a deficit already
 * (`age.ts`, `goalWeightPlan.ts`), and the app holds nothing about pregnancy
 * or about someone's history with food, so the words are written for a
 * reader who has either: no calorie figure, no colour, no verdict, and the
 * one thing offered is more food.
 *
 * ONCE. "Keep this pace" is remembered for that pace and any slower one; a
 * faster pace is asked about once more.
 *
 * Pure: the profile and the target in, the offer out.
 */
import type { UserProfile } from "./auth";
import { profileAge } from "./age";
import type { GoalWeightPersistPayload } from "./goalWeightPlan";
import { cutAtRate, cutRateKg, lossPerWeek } from "./raceBuildCut";
import { restingBurn } from "./tdee";
import type { BodyWeightUnit } from "./weightUnits";

/** The slower paces, as Settings, Nutrition has them, fastest first. */
const SLOWER_PACES_KG = [0.5, 0.25] as const;

/** From here up the line is not shown (above): a Tropos heuristic. */
const NOT_ABOUT_BMI = 35;

/** The least a body of these numbers uses at rest in a day, kcal, or null
 *  where they are not all known. */
export function knownRestingBurn(profile: UserProfile): number | null {
  const age = profileAge(profile);
  const { weightKg, heightCm, sex } = profile;
  if (!weightKg || !heightCm || age === undefined) return null;
  return restingBurn(weightKg, heightCm, age, sex ?? "female");
}

/** Whether `target` is under what this person uses at rest, where that is
 *  known and the line is about them. */
export function targetUnderRest(profile: UserProfile, target: number): boolean {
  const rest = knownRestingBurn(profile);
  if (rest === null || target >= rest) return false;
  const metres = (profile.heightCm ?? 0) / 100;
  return (profile.weightKg ?? 0) / (metres * metres) < NOT_ABOUT_BMI;
}

export interface LowTargetOffer {
  /** Unsigned kg a week, now and as offered. */
  from: number;
  to: number;
  nextTarget: number;
  payload: GoalWeightPersistPayload;
}

/**
 * The slower pace for someone whose target is under what they use at rest,
 * or null. The nearest pace that clears resting burn, or the slowest there
 * is where none does. Null at the slowest pace, for a target the person
 * typed, which no pace moves, and where the floor leaves both targets the
 * same.
 */
export function lowTargetOffer(input: {
  profile: UserProfile;
  /** The target of an ordinary day (`everydayTarget`). */
  target: number;
  /** The target is the learned one. */
  learned: boolean;
}): LowTargetOffer | null {
  const { profile, target, learned } = input;
  const from = cutRateKg(profile);
  if (from === null || !targetUnderRest(profile, target)) return null;
  let found: LowTargetOffer | null = null;
  for (const to of SLOWER_PACES_KG) {
    if (to >= from) continue;
    const change = cutAtRate(profile, to, learned);
    if (!change || change.nextTarget <= target) continue;
    found = { from, to, ...change };
    if (!targetUnderRest(profile, change.nextTarget)) break;
  }
  return found;
}

/** The words, on Food and in Settings, Nutrition alike. */
export const LOW_TARGET_FACT =
  "Your daily target is less than your body uses at rest, by our estimate.";

export function lowTargetWords(
  offer: Pick<LowTargetOffer, "to">,
  unit: BodyWeightUnit
) {
  return {
    line: `${LOW_TARGET_FACT} Losing weight more slowly gives you more to eat.`,
    accept: `Lose ${lossPerWeek(offer.to, unit)} a week`,
    keep: "Keep this pace",
  };
}
