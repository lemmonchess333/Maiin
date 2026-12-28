/**
 * A target under what the body uses at rest, said quietly, with a slower
 * pace one tap away. Losing 0.5 kg a week takes 550 kcal off the day, which
 * is more than a quiet day's moving about, so someone who trains little can
 * be given such a target by the pace they picked, and nothing said so.
 *
 * WHAT IT IS. A comparison of the app's own numbers: the everyday target,
 * on its own and with a seventh of the plan's ordinary week taken off where
 * training is a real part of the day, against resting burn (Mifflin-St
 * Jeor). The rule is `foodAfterTraining.ts`'s, the race build's too. Not a
 * finding about a person, and not a line anyone has to stay above: eating
 * under resting burn for a while is ordinary while losing weight, more so at
 * a higher body weight. So it is a fact and an offer, and the target has no
 * floor at resting burn. The floor it has (`MIN_TARGET_CALORIES`, 1,200)
 * stands. A floor at resting burn would refuse 0.5 kg a week to most people
 * who sit for work.
 *
 * WHO SEES IT. Someone losing weight at a pace they can slow, whose resting
 * burn is known: weight, height and age stored. With no sex given the lower
 * of the two sums is used, so the line is true either way. At a BMI of 35
 * or more only for a target on the 1,200 floor or more than a tenth under
 * rest (Tropos heuristics): resting burn is high there, a target a little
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
import type { GoalWeightPersistPayload } from "./goalWeightPlan";
import { targetLeavesLittle } from "./foodAfterTraining";
import {
  CUT_PACES_KG,
  cutAtRate,
  cutRateKg,
  lossPerWeek,
} from "./raceBuildCut";
import type { PlannedTraining } from "./trainingActivityLevel";
import type { BodyWeightUnit } from "./weightUnits";

export interface LowTargetOffer {
  /** What leaves less than rest: the target, or the training on top. */
  why: "rest" | "training" | "logged";
  /** Unsigned kg a week, now and as offered. */
  from: number;
  to: number;
  nextTarget: number;
  payload: GoalWeightPersistPayload;
}

/**
 * The slower pace for someone whose target, or what their training leaves
 * of it, is under what they use at rest, or null. The nearest pace that
 * clears resting burn, or the slowest there is where none does. Null at the
 * slowest pace, for a target the person typed, which no pace moves, and
 * where the floor leaves both targets the same.
 */
export function lowTargetOffer(input: {
  profile: UserProfile;
  /** The target of an ordinary day (`everydayTarget`). */
  target: number;
  /** The target is the learned one. */
  learned: boolean;
  /** The plan's ordinary week, or null with no plan to read. */
  planned: PlannedTraining | null;
  logged?: PlannedTraining | null;
}): LowTargetOffer | null {
  const { profile, target, learned, planned, logged } = input;
  const from = cutRateKg(profile);
  const why = targetLeavesLittle(profile, target, planned, logged);
  if (from === null || why === null) return null;
  let found: LowTargetOffer | null = null;
  for (const to of CUT_PACES_KG) {
    if (to >= from) continue;
    const change = cutAtRate(profile, to, learned);
    if (!change || change.nextTarget <= target) continue;
    found = { why, from, to, ...change };
    if (!targetLeavesLittle(profile, change.nextTarget, planned, logged)) break;
  }
  return found;
}

/** The words, on Food and in Settings, Nutrition alike. */
export const LOW_TARGET_FACTS = {
  rest: "Your daily target is less than your body uses at rest, by our estimate.",
  logged:
    "After the training you logged last week, your daily target leaves less than your body uses at rest, by our estimate.",
  training:
    "After your planned training, your daily target leaves less than your body uses at rest, by our estimate.",
} as const;

export function lowTargetWords(
  offer: Pick<LowTargetOffer, "to" | "why">,
  unit: BodyWeightUnit
) {
  return {
    line: `${LOW_TARGET_FACTS[offer.why]} Losing weight more slowly gives you more to eat.`,
    accept: `Lose ${lossPerWeek(offer.to, unit)} a week`,
    keep: "Keep this pace",
  };
}
