import { Card } from "@/components/ui/Card";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";
import AdaptiveWarmupBar from "./AdaptiveWarmupBar";
import WarmupWeighIn from "./WarmupWeighIn";

/**
 * How far along the learned target is, at the foot of today's food, where
 * the target itself arrives once it is ready (`FoodProOffer`).
 *
 * It stood between the wheel and the week. It is drawn on today alone, so
 * every step to another day moved the week, the macros and the diary 38px,
 * and it kept a second meal off the first screen.
 */
export default function MetabolismCard({
  targets,
}: {
  targets: EffectiveTargets;
}) {
  if (!targets.showWarmup) return null;
  const short = targets.warmupNeed;
  return (
    <Card tone="flat" padded={false} className="px-4 py-3">
      <AdaptiveWarmupBar
        fraction={targets.warmupFraction}
        stalled={targets.adaptiveStalled}
        need={short}
        action={
          (short === "firstWeighIn" || short === "weighIns") && (
            <WarmupWeighIn />
          )
        }
      />
    </Card>
  );
}
