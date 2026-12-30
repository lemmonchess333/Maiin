import { toast } from "@/lib/toast";
import { TOAST_DURATION_MS } from "@/lib/toastDurations";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import {
  buildMaintenancePayload,
  type GoalWeightProfileInputs,
} from "@/lib/goalWeightPlan";
import { mirrorProgramGoal } from "@/lib/resolveProgramGoalMirror";
import type { UserProfile, UpdateProfileResult } from "@/lib/auth";

/**
 * The one "Switch to maintenance", for Home's goal-reached sheet and the
 * weight page. It saves what Settings would (`buildMaintenancePayload`), then
 * the programState copy of the goal, which the lift rep scheme and header
 * read. A target the person typed is left alone, so it says that instead of
 * calling it maintenance. Throws when it did not save, once it has said so, so a sheet can stay
 * open to try again.
 */
export async function switchToMaintenance({
  uid,
  profile,
  updateProfile,
}: {
  uid: string;
  profile: GoalWeightProfileInputs;
  updateProfile: (
    patch: Partial<UserProfile>,
    options?: { throwOnError?: boolean }
  ) => Promise<UpdateProfileResult>;
}): Promise<void> {
  const payload = buildMaintenancePayload(profile);
  // Asked with throwOnError, so auth's own toast stays quiet and this one
  // speaks.
  try {
    if (!payload) throw new Error("no current weight to anchor maintenance");
    await updateProfile(payload, { throwOnError: true });
  } catch (err) {
    toast.error("Couldn’t switch to maintenance. Try again.");
    throw err;
  }
  await mirrorProgramGoal(uid, payload.program.goal);
  const own = profile.customCalorieTarget;
  if (own)
    toast.success(
      `Your plan is at maintenance. The ${formatCalories(own)} ${CALORIE_UNIT} target you set stays until you change it in Settings.`,
      // Two sentences to read, as an error has.
      { duration: TOAST_DURATION_MS.error }
    );
  else toast.success("Maintenance calories set.");
}
