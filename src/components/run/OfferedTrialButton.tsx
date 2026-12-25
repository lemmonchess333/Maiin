import Button from "@/components/ui/Button";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import { haptic } from "@/lib/haptic";
import { offeredTrial } from "@/lib/offeredTrial";

/** B7: swaps the time trial an easy run offers onto its day, and back
 *  (`offeredTrial`). Nothing on any other run. */
export default function OfferedTrialButton({
  run,
  onSwap,
  disabled = false,
}: {
  run: ScheduledRunDay | null | undefined;
  onSwap: (runDayId: string, templateId: string) => void;
  disabled?: boolean;
}) {
  const offer = offeredTrial(run);
  if (!offer || !run?.id) return null;
  const { id } = run;
  return (
    <Button
      variant="secondary"
      fullWidth
      disabled={disabled}
      onClick={() => {
        haptic("select");
        onSwap(id, offer.swapTo);
      }}
    >
      {offer.label}
    </Button>
  );
}
