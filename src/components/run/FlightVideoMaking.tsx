import type { Ref } from "react";
import { Button } from "@/components/ui/Button";

/** A video of the flight on its way, and the way to stop it. */
export default function FlightVideoMaking({
  percent,
  cancelRef,
  onCancel,
}: {
  percent: number;
  cancelRef?: Ref<HTMLButtonElement>;
  onCancel: () => void;
}) {
  return (
    <div className="flex w-full flex-wrap items-center gap-[8px]">
      <p
        role="status"
        data-testid="flyover-export-progress"
        className="min-w-0 flex-1 text-base text-stage-foreground"
      >
        Making your video{" "}
        <span className="font-mono font-semibold tabular-nums">{percent}%</span>
      </p>
      <Button
        ref={cancelRef}
        variant="ghost"
        onClick={onCancel}
        className="pointer-events-auto bg-stage-foreground/15 text-stage-foreground hover:bg-stage-foreground/25"
      >
        Cancel
      </Button>
    </div>
  );
}
