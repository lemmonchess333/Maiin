import { useAuth, useUid } from "@/lib/auth";
import { levelCoversPlan } from "@/lib/trainingActivityLevel";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { usePlannedTraining } from "@/hooks/usePlannedTraining";
import { useTrainingFuelData } from "@/hooks/useTrainingFuelData";
import type { EffectiveTargets } from "@/hooks/useEffectiveTargets";

/**
 * Whether the daily target holds the training under "Activity today" (G1).
 * The target is flat, with training inside it (Nutr1), and that is said
 * only where it is true: a learned target follows what the person burns,
 * and the formula's holds the plan when its activity level covers the
 * plan's ordinary week. A number the person typed is theirs, and nothing
 * here knows what they counted in it.
 */
export default function TrainingInTargetLine({
  targets,
}: {
  targets: Pick<EffectiveTargets, "adaptiveSource">;
}) {
  const { profile } = useAuth();
  const uid = useUid();
  const today = useLocalDateKey();
  const typed = !!profile?.customCalorieTarget;
  const learned = targets.adaptiveSource === "learned";
  const reads = !typed && !learned;
  const { program } = useTrainingFuelData(reads ? uid : null, today);
  const { planned, pending } = usePlannedTraining(
    reads ? profile : null,
    program,
    today
  );
  const words = typed
    ? "What you burn is not added to the target you set."
    : learned
      ? "Your target already includes your training."
      : pending
        ? null
        : !profile || !planned
          ? "What you burn is not added to your target."
          : levelCoversPlan(
                profile.activityLevel ?? "moderate",
                profile,
                planned
              )
            ? "Your target already includes your planned training."
            : "Your target is set for less training than this.";
  return (
    <p className="min-h-[1lh] text-xs text-muted-foreground leading-relaxed pt-1">
      {words}
    </p>
  );
}
