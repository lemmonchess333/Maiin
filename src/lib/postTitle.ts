import type { ActivityData } from "@/hooks/useSocialFeed";
import { generatedDayType } from "@/lib/liftDayLabel";

/**
 * What a post's session is called: the name its author gave it, or the
 * workout's or the run's own. A programme lift posts under its day's stored
 * name ("Pull — Lat Focus"); it is named by its type ("Pull"), as the app
 * does where the week is not to hand (Lift19).
 */
export function postTitle(
  activity: ActivityData | null | undefined
): string | undefined {
  const raw = (activity?.activityTitle ||
    activity?.workoutName ||
    activity?.runName) as string | undefined;
  return raw ? (generatedDayType(raw) ?? raw) : undefined;
}
