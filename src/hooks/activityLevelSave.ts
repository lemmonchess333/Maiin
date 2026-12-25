import type { UpdateProfileResult, UserProfile } from "@/lib/auth";
import type { ActivityLevel } from "@/lib/tdee";
import { toast } from "@/lib/toast";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

/** What a goal-weight save (`buildGoalWeightPersistPayload`) overwrote, for
 *  Undo: the fields as they were stored, rather than worked out again, so
 *  Undo puts back exactly what was. The retired carbs and fat targets and
 *  start weight (App1 Q24) are not written, so not put back. */
export function goalFieldsBefore(
  before: UserProfile,
  saved: Partial<UserProfile>
): Partial<UserProfile> {
  return {
    // The learned target, when the change moved it with the goal's offset
    // (`learnedTargetForGoal`: a legacy unsigned rate re-signed by the save).
    ...(saved.adaptiveCapState && {
      adaptiveCapState: before.adaptiveCapState ?? null,
    }),
    goalWeightKg: before.goalWeightKg,
    weeklyRateKg: before.weeklyRateKg,
    // The plan's two keys, so an older document's retired start weight is
    // not written back (App1 Q24).
    program: before.program && {
      goal: before.program.goal,
      currentPhase: before.program.currentPhase,
    },
    targetCalories: before.targetCalories,
    targetProtein: before.targetProtein,
  };
}

function restorePatch(
  before: UserProfile,
  from: ActivityLevel,
  saved: Partial<UserProfile>
): Partial<UserProfile> {
  return {
    ...goalFieldsBefore(before, saved),
    activityLevel: before.activityLevel ?? from,
    activityLevelSource: before.activityLevelSource ?? "plan",
  };
}

/**
 * Save an activity level an offer named, with an Undo on the toast: the
 * one save behind the steps' offer and the plan's. The toast names the
 * target, which is what the offer asked about. False when it did not save,
 * which `updateProfile` says itself.
 */
export async function saveActivityLevel(change: {
  before: UserProfile;
  from: ActivityLevel;
  payload: Partial<UserProfile> & { targetCalories: number };
  updateProfile: (data: Partial<UserProfile>) => Promise<UpdateProfileResult>;
  /** Undo is a "Keep" of the level put back. */
  onUndone: () => Promise<unknown>;
}): Promise<boolean> {
  const { before, from, payload, updateProfile, onUndone } = change;
  const kcal = (n: number) => `${formatCalories(n)} ${CALORIE_UNIT}`;
  const saved = await updateProfile(payload);
  if (!saved.ok) return false;
  const undo = async () => {
    const back = await updateProfile(restorePatch(before, from, payload));
    if (!back.ok) return;
    await onUndone();
    toast.success(
      before.targetCalories
        ? `Daily target back to ${kcal(before.targetCalories)}`
        : "Daily target put back"
    );
  };
  toast.success(`Daily target set to ${kcal(payload.targetCalories)}`, {
    action: { label: "Undo", onClick: () => void undo() },
  });
  return true;
}
