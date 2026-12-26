import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { resolveDistanceUnit } from "@/lib/distanceUnits";
import { planLevelOfferWords } from "@/lib/trainingActivityLevel";
import { usePlanLevelOffer } from "@/hooks/usePlanLevelOffer";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import StepActivityOfferCard from "./StepActivityOfferCard";

/**
 * The plan's offer to move the daily target (G1), where the activity level
 * sets it: not for a learned target, which already follows what the person
 * burns, not for a number they typed, and not in a race taper, whose target
 * is its own for those days. `children` is what stands here with nothing to
 * ask, and nothing does until that is known: another offer drawn first was
 * swapped for this one as a thumb went to it.
 */
export default function PlanLevelOffer({
  targets,
  children,
}: {
  targets: EffectiveTargets;
  children?: ReactNode;
}) {
  const { profile } = useAuth();
  const applies =
    !!profile &&
    !profile.customCalorieTarget &&
    targets.adaptiveSource !== "learned" &&
    !targets.taperActive;
  return applies ? (
    <PlanLevelOfferReader currentTarget={targets.everydayTarget}>
      {children}
    </PlanLevelOfferReader>
  ) : (
    children
  );
}

function PlanLevelOfferReader({
  currentTarget,
  children,
}: {
  currentTarget: number;
  children?: ReactNode;
}) {
  const { profile } = useAuth();
  const { offer, reading, accept, keep } = usePlanLevelOffer(currentTarget);
  if (reading) return null;
  if (!offer) return children;
  return (
    <StepActivityOfferCard
      words={planLevelOfferWords(
        offer.planned,
        { now: currentTarget, next: offer.nextTarget },
        resolveDistanceUnit(profile?.preferredDistanceUnit)
      )}
      onAccept={accept}
      onKeep={keep}
    />
  );
}
