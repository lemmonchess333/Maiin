/**
 * What the plan is doing about something that hurts, or an illness (D2), and
 * the way to say how it is. One banner on Train, on Your plan and over a rest
 * day, until the person says it is better.
 */
import type { ReactNode } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import { PAUSE_CHECK, pauseStatusOn, type RunPause } from "@/lib/runPause";

export default function RunPauseBanner({
  pause,
  today,
  description,
  onAsk,
}: {
  pause: RunPause;
  /** Local "YYYY-MM-DD". */
  today: string;
  /** In place of the pause's own line. */
  description?: ReactNode;
  /** Opens the Adjust this week sheet. */
  onAsk: () => void;
}) {
  const { title, body } = pauseStatusOn(pause, today);
  return (
    <Banner
      variant="info"
      title={title}
      description={description ?? body}
      action={
        <Button
          variant="sport-tinted"
          onClick={() => {
            haptic();
            onAsk();
          }}
        >
          {PAUSE_CHECK.question}
        </Button>
      }
    />
  );
}
