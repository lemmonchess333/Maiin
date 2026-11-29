import FoodProHint from "./FoodProHint";
import { PersonalTargetOffer } from "./PersonalTargetCard";
import { usePersonalTargetSnooze } from "@/hooks/usePersonalTargetSnooze";
import { foodProPrompt } from "@/lib/foodProPrompt";

/**
 * The offer, drawn at the foot of the page under the diary and its water
 * row. Mounted for every account: it draws nothing for Pro, where no
 * personal target is offered and photo logging is not gated.
 */
export default function FoodProOffer({
  isToday,
  personalTarget,
  currentTarget,
  scan,
  photoLineWaits,
}: {
  isToday: boolean;
  /** The adapting target worked out for a free account; null until ready,
   *  and for Pro, whose target already adapts. */
  personalTarget: number | null;
  currentTarget: number;
  /** The image-AI allowance for the account's tier (`useScanUsage`). */
  scan: { limit: number; isUnlimited: boolean; loading: boolean };
  /** The composer's first-visit hint goes first (FV2). */
  photoLineWaits: boolean;
}) {
  const targetSnooze = usePersonalTargetSnooze();
  const which = foodProPrompt({
    personalTargetDue:
      isToday && personalTarget != null && !targetSnooze.snoozed,
    photoLineDue:
      !photoLineWaits && !scan.loading && !scan.isUnlimited && scan.limit === 0,
  });
  if (which === "personal-target" && personalTarget != null) {
    return (
      <PersonalTargetOffer
        personalTarget={personalTarget}
        currentTarget={currentTarget}
        onDismiss={targetSnooze.snooze}
      />
    );
  }
  if (which === "photo-logging") {
    return (
      <FoodProHint
        limit={scan.limit}
        isUnlimited={scan.isUnlimited}
        loading={scan.loading}
      />
    );
  }
  return null;
}
