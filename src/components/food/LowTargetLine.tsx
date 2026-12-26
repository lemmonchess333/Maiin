import type { ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import { lowTargetWords } from "@/lib/lowTarget";
import { resolveBodyWeightUnit } from "@/lib/weightUnits";
import { useLowTargetOffer } from "@/hooks/useLowTargetOffer";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import { Button } from "@/components/ui/Button";
import Card from "@/components/ui/Card";

/**
 * Food's quiet line for a target under what the person uses at rest
 * (`lowTarget.ts`): the fact, the slower pace, and "Keep this pace", which
 * takes the line away for good at that pace, here and in Settings. It stands
 * under the diary with the other offers (§14ay), on their card, with no
 * heading and no colour: a fact, not a warning. `children` is what stands
 * here with nothing to say, once that is known.
 */
export default function LowTargetLine({
  targets,
  children,
}: {
  targets: EffectiveTargets;
  children?: ReactNode;
}) {
  const { profile } = useAuth();
  const { offer, reading, accept, keep } = useLowTargetOffer(targets);
  if (reading) return null;
  if (!offer) return children;
  const words = lowTargetWords(
    offer,
    resolveBodyWeightUnit(profile?.preferredWeightUnit)
  );
  return (
    <Card tone="flat">
      <p className="text-sm text-muted-foreground text-pretty">{words.line}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          variant="ghost"
          className="flex-auto min-w-[min(8rem,100%)]"
          onClick={() => {
            haptic("light");
            void keep();
          }}
        >
          {words.keep}
        </Button>
        <Button
          variant="secondary"
          className="flex-auto min-w-[min(8rem,100%)]"
          onClick={() => {
            haptic("medium");
            void accept();
          }}
        >
          {words.accept}
        </Button>
      </div>
    </Card>
  );
}
