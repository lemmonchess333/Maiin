import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { cutRateKg, raceCutWords } from "@/lib/raceBuildCut";
import { resolveBodyWeightUnit } from "@/lib/weightUnits";
import { useRaceCutOffer } from "@/hooks/useRaceCutOffer";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import LowTargetLine from "./LowTargetLine";
import StepActivityOfferCard from "./StepActivityOfferCard";

/**
 * Food's line for someone losing weight through a race build (G2): next
 * week's running leaves little, slow the cut until the race, and after it
 * the offer to go back. Nothing is read for anyone not losing weight.
 * Where the race asks nothing, the line for a target under what the person
 * uses at rest (`LowTargetLine`). `children` is what stands here with
 * nothing to ask, once that is known.
 */
export default function RaceCutOffer({
  targets,
  children,
}: {
  targets: EffectiveTargets;
  children?: ReactNode;
}) {
  const { profile } = useAuth();
  return profile && cutRateKg(profile) !== null ? (
    <RaceCutOfferReader targets={targets}>{children}</RaceCutOfferReader>
  ) : (
    children
  );
}

function RaceCutOfferReader({
  targets,
  children,
}: {
  targets: EffectiveTargets;
  children?: ReactNode;
}) {
  const { profile } = useAuth();
  const { offer, reading, owns, accept, keep } = useRaceCutOffer(targets);
  if (reading) return null;
  if (!offer)
    return owns ? (
      children
    ) : (
      <LowTargetLine targets={targets}>{children}</LowTargetLine>
    );
  return (
    <StepActivityOfferCard
      key={offer.kind}
      words={raceCutWords(
        offer,
        resolveBodyWeightUnit(profile?.preferredWeightUnit)
      )}
      onAccept={accept}
      onKeep={keep}
    />
  );
}
