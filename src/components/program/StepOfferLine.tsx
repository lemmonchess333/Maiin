import { Button } from "@/components/ui/Button";
import {
  offeredStep,
  type StepLimits,
  type WeekStepOffer,
} from "@/features/program/bodyweightSteps";
import type { ProgramExercise } from "@/features/program/programTypes";

/**
 * The offer a push-up or a pull-up shows on the session after one that was
 * too hard, or that reached the top of its range (H5): the step below or
 * above it that this person can do, and one tap to do that today. The plan
 * never swaps a lift on its own (Lift4 (2)); Finish asks whether to keep it,
 * as after any swap.
 */
export default function StepOfferLine({
  exercise,
  limits,
  weekOffers,
  onDay,
  onTake,
}: {
  exercise: Pick<ProgramExercise, "exerciseId" | "stepOffer">;
  limits: StepLimits;
  weekOffers?: readonly WeekStepOffer[];
  /** The day's other lifts: a session doesn't hold one twice. */
  onDay?: readonly string[];
  onTake: (exerciseId: string) => void;
}) {
  const step = offeredStep(exercise, limits, weekOffers, onDay);
  if (!step) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-sm text-muted-foreground">
      <p className="min-w-0 flex-1 basis-48">{step.line}</p>
      <Button
        variant="secondary"
        className="text-sm"
        onClick={() => onTake(step.exerciseId)}
      >
        Swap to {step.name}
      </Button>
    </div>
  );
}
