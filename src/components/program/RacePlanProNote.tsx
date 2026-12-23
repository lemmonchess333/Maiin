import { useAuth } from "@/lib/auth";
import { useProPlanPrices } from "@/hooks/useProPlanPrices";
import { findPlan } from "@/lib/proPlans";
import { isProRaceDistance } from "@/lib/racePlanAccess";

/**
 * Said where a race's distance is chosen (setup, Settings → Run plan): a
 * plan for a half marathon or longer is Pro between its first week and its
 * taper (whole-app grill Q85, Run27 (18)), and what Pro costs, so a free
 * account knows before it builds the plan rather than finding out in week 2.
 * The free week is once per account, so an account that has had it is told a
 * new plan is Pro from its start. Nothing for Pro, a trial, or a 5K or 10K.
 */
export default function RacePlanProNote({
  distance,
  isPro,
  freeWeekUsed = false,
}: {
  distance: string | null | undefined;
  /** Pro or in a trial: nothing to say. */
  isPro: boolean;
  /** `profile.racePlanFreeWeekUsed`: the account's free week of a half,
   *  marathon or ultra plan is behind it. */
  freeWeekUsed?: boolean;
}) {
  if (isPro || !isProRaceDistance(distance)) return null;
  return <Note freeWeekUsed={freeWeekUsed} />;
}

/** Its own component, so the App Store is asked for prices only once there
 *  is something to say. */
function Note({ freeWeekUsed }: { freeWeekUsed: boolean }) {
  const { user } = useAuth();
  const { plans } = useProPlanPrices(user?.uid);
  // On the iPhone the prices are the App Store's own: until they come, and
  // when they cannot be read, the sentence stands without them.
  const yearly = plans && findPlan(plans, "yearly");
  const monthly = plans && findPlan(plans, "monthly");
  const price =
    yearly && monthly
      ? `, ${yearly.price} ${yearly.periodPhrase} or ${monthly.price} ${monthly.periodPhrase}`
      : "";
  return (
    <p className="text-xs text-muted-foreground text-pretty">
      {freeWeekUsed
        ? "You’ve had your free week, so plans for a half marathon or longer are part of Pro"
        : "The first week is free. After that, plans for a half marathon or longer are part of Pro"}
      {price}. The taper, race day and recovery are free. 5K and 10K plans are
      free throughout.
    </p>
  );
}
