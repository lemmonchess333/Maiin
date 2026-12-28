import type { UserProfile } from "@/lib/auth";
import type { ActivityLevel } from "@/lib/tdee";
import type { PlannedTraining } from "@/lib/trainingActivityLevel";
import { loggedTrainingWeek, supportsLowerTarget } from "@/lib/targetEvidence";
import { useBodyweightTrend } from "./useBodyweightTrend";
import type { useActivityWeek } from "./useActivityWeek";
import type { useTrainingFuelData } from "./useTrainingFuelData";

/** A late read must never briefly show a lower target. If a read fails,
 *  leave the current target alone. Reuse the diary's loaded sessions. */
export function useTargetReduction(
  lower: { profile: UserProfile; level: ActivityLevel; target: number } | null,
  today: string,
  planned: PlannedTraining | null,
  fuel: ReturnType<typeof useTrainingFuelData>,
  activity: ReturnType<typeof useActivityWeek>
) {
  const weights = useBodyweightTrend(!!lower);
  if (!lower) return { pending: false, allowed: true };
  if (fuel.program?.runPlan?.pause || weights.failed || activity.failed)
    return { pending: false, allowed: false };
  if (
    weights.loading ||
    activity.pending ||
    !fuel.workoutsLoaded ||
    !fuel.runsLoaded
  )
    return { pending: true, allowed: false };
  return {
    pending: false,
    allowed: supportsLowerTarget({
      ...lower,
      today,
      planned,
      logged: loggedTrainingWeek(fuel.sessions, today),
      steps: activity.days,
      weights: weights.points,
    }),
  };
}
