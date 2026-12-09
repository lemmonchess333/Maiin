import { useAuth } from "@/lib/auth";
import { useSnoozeDismiss } from "@/hooks/useSnoozeDismiss";

/** "Not now" hides the card for this long, per account on this device. */
const PERSONAL_TARGET_SNOOZE_DAYS = 30;
const PERSONAL_TARGET_SNOOZE_KEY = "tropos-personal-target-snooze";

/**
 * "Not now" for the card: a month, per account on this device. The page's
 * Pro offer (`FoodProOffer`) reads it, since a snoozed card hands its
 * place to the next offer.
 */
export function usePersonalTargetSnooze() {
  const { user } = useAuth();
  return useSnoozeDismiss(
    `${PERSONAL_TARGET_SNOOZE_KEY}:${user?.uid ?? "anon"}`,
    PERSONAL_TARGET_SNOOZE_DAYS
  );
}
