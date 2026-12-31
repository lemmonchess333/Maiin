import { keepHyphens } from "@/utils/formatters";
import { useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import IconButton from "@/components/ui/IconButton";
import { haptic } from "@/lib/haptic";
import { track } from "@/lib/paywallAnalytics";
import { applyWeeklyCap, capStateToKeep } from "@/lib/adaptiveTarget";
import { knownRestingBurn } from "@/lib/foodAfterTraining";
import { personalTargetWords } from "@/lib/personalTargetWords";
import { useAuth } from "@/lib/auth";
import { isCheckoutTrialEligible } from "@/lib/subscription";
import { DEFAULT_PLAN } from "@/lib/proPlans";
import {
  offersTrial,
  useStoreTrialEligibility,
} from "@/hooks/useStoreTrialEligibility";

/**
 * Food tells a free account its personal target (whole-app grill Q49, Q87)
 * and offers the 7-day trial at that moment (Q71): the target needs about
 * two weeks of meals and weigh-ins, so a trial taken at setup could never
 * show it working, and one taken here starts on it the same day.
 *
 * It is Food's one Pro offer when it is due, today only, at the foot of the
 * page (`FoodProOffer`; owner, 28 November 2026: one Pro prompt a screen,
 * below the main content). It sat under the wheel, between the page's hero
 * and its week. The number is the person's to keep: the card says it
 * whether or not they take Pro, which applies it and keeps it moving.
 * "Not now" hides it for a month.
 */
export default function PersonalTargetCard({
  personalTarget,
  currentTarget,
  proToday,
  trialOffered,
  onDismiss,
}: {
  personalTarget: number;
  /** The target the account follows now (the formula, for a free account). */
  currentTarget: number;
  /** The target Pro would set today, on the way to the personal one. */
  proToday: number;
  /** The account still has its one trial, and the store agrees. */
  trialOffered: boolean;
  onDismiss: () => void;
}) {
  const navigate = useNavigate();
  const words = personalTargetWords(
    personalTarget,
    currentTarget,
    trialOffered,
    proToday
  );
  return (
    <Card as="section" tone="flat" aria-labelledby="personal-target-heading">
      <div className="flex items-start gap-2">
        <h3
          id="personal-target-heading"
          className="flex-1 text-sm font-semibold text-foreground text-pretty"
        >
          Your personal target is ready
        </h3>
        <IconButton
          aria-label="Not now"
          onClick={function () {
            haptic("light");
            onDismiss();
          }}
          className="-mr-2 -mt-2"
          icon={<X className="size-4" aria-hidden="true" />}
        />
      </div>
      <p className="mt-1 text-sm text-foreground text-pretty">
        {keepHyphens(words.line)}
      </p>
      <p className="mt-1 text-xs text-muted-foreground text-pretty">
        {words.pro}
      </p>
      <Button
        fullWidth
        className="mt-3"
        onClick={function () {
          haptic();
          track("paywall_cta_clicked", {
            source: "personal_target",
            featureKey: "adaptive_tdee",
          });
          navigate("/upgrade?from=personal_target");
        }}
      >
        {trialOffered ? "Try Pro free" : "See Pro"}
      </Button>
    </Card>
  );
}

/**
 * The card with what it needs from the account: whether the trial is still
 * on offer (the account's own record and the App Store's answer, as Home's
 * Pro offer asks). Its "Not now" is the caller's (`usePersonalTargetSnooze`).
 */
export function PersonalTargetOffer({
  personalTarget,
  currentTarget,
  onDismiss,
}: {
  personalTarget: number;
  currentTarget: number;
  onDismiss: () => void;
}) {
  const { profile } = useAuth();
  const store = useStoreTrialEligibility();
  return (
    <PersonalTargetCard
      personalTarget={personalTarget}
      currentTarget={currentTarget}
      proToday={
        applyWeeklyCap({
          rawLearned: personalTarget,
          formulaTarget: currentTarget,
          prev: capStateToKeep(
            profile?.adaptiveCapState ?? null,
            profile ? knownRestingBurn(profile) : null
          ),
          now: new Date(),
        }).applied
      }
      trialOffered={offersTrial(
        isCheckoutTrialEligible(profile),
        store,
        DEFAULT_PLAN
      )}
      onDismiss={onDismiss}
    />
  );
}
