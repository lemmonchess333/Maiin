/**
 * The pace a target gives where the lowest target Tropos sets, not the
 * pace picked, decides it. Someone who burns 1,560 kcal and picks 0.75 kg a
 * week is given 1,200 kcal, which loses 0.33: setup promised the 0.75, and
 * Settings said on day one that their body had changed.
 */
import type { CapState } from "./adaptiveTarget";
import {
  buildKeptGoalPayload,
  type GoalWeightPlan,
  type GoalWeightProfileInputs,
} from "./goalWeightPlan";
import {
  floorLearnedTarget,
  KCAL_PER_KG,
  MIN_TARGET_CALORIES,
} from "./macroConstants";
import type { TDEEResult } from "./tdee";
import { bodyWeightRateUnit, kgToLb, type BodyWeightUnit } from "./weightUnits";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

/** Closer than this the two paces are the same in the words below, which
 *  say a pace to 0.1 kg. */
const SAME_PACE_KG = 0.05;

/** The kg a week the target loses, 0 or more, where the floor holds it above
 *  the pace picked; null where the pace is what the target gives. */
export function paceAtFloor(
  plan: Pick<GoalWeightPlan, "dailyOffset">,
  target: Pick<TDEEResult, "deficit">
): number | null {
  if (plan.dailyOffset >= 0) return null;
  const perWeek = (kcal: number) => (-kcal * 7) / KCAL_PER_KG;
  const loses = Math.max(0, perWeek(target.deficit));
  return perWeek(plan.dailyOffset) - loses < SAME_PACE_KG ? null : loses;
}

/** The same for a learned target, held up against the burn it was learned
 *  with. */
export function learnedPaceAtFloor(
  plan: Pick<GoalWeightPlan, "dailyOffset">,
  burn: number
): number | null {
  return paceAtFloor(plan, {
    deficit: floorLearnedTarget(burn + plan.dailyOffset) - burn,
  });
}

/** The same for the plan as it is saved, wherever a pace is said away from
 *  the control that sets it. Null with a target the person typed, which no
 *  pace moves. */
export function savedPaceAtFloor(
  profile: GoalWeightProfileInputs,
  /** The target in use is the learned one. */
  learned: boolean
): number | null {
  if (profile.customCalorieTarget) return null;
  const { plan, tdee } = buildKeptGoalPayload(profile);
  const burn = learned
    ? (profile.adaptiveCapState as CapState | null | undefined)?.maintenance
    : undefined;
  return burn ? learnedPaceAtFloor(plan, burn) : paceAtFloor(plan, tdee);
}

/** "0.3 kg", "0.7 lb"; null for a pace too slow to have a figure. */
export function flooredPaceLabel(
  kgPerWeek: number,
  unit: BodyWeightUnit
): string | null {
  if (kgPerWeek < SAME_PACE_KG) return null;
  return bodyWeightRateUnit(unit) === "lb"
    ? `${kgToLb(kgPerWeek).toFixed(1)} lb`
    : `${kgPerWeek.toFixed(1)} kg`;
}

/** What setup and Settings say under the pace control, and Progress under
 *  the rate it holds the trend to. */
export function flooredPaceLine(
  kgPerWeek: number,
  unit: BodyWeightUnit
): string {
  const label = flooredPaceLabel(kgPerWeek, unit);
  const lowest = `${formatCalories(MIN_TARGET_CALORIES)} ${CALORIE_UNIT}`;
  return label
    ? `${lowest} is the lowest target Tropos sets, so expect about ${label} a week.`
    : `Tropos sets no deficit below ${lowest}, so this holds your weight steady.`;
}
