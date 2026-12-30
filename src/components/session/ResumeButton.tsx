import { ArrowRight, Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { haptic } from "@/lib/haptic";
import type { SessionInProgress } from "@/lib/sessionsInFlight";
import { standing, standingWords } from "@/lib/sessionStanding";
import { unlockSpeech } from "@/lib/speechUnlock";

/** Back into a session under way: Resume, Finish once every set is ticked,
 *  or Review for a run that has ended. `tinted` is for the second card on a
 *  screen whose one filled button is another's (DESIGN_GUIDE §14m rule 21). */
export default function ResumeButton({
  session,
  tinted = false,
  onResume,
}: {
  session: SessionInProgress;
  tinted?: boolean;
  onResume: () => void;
}) {
  const isRun = session.sport === "run";
  const going = standing(session) === "going";
  const { action } = standingWords(session);
  return (
    <Button
      variant={
        isRun
          ? tinted
            ? "sport-tinted"
            : "sport"
          : tinted
            ? "lifting-tinted"
            : "primary"
      }
      aria-label={`${action.split(" ")[0]} ${session.name}`}
      leftIcon={
        going ? (
          <Play className="size-4 fill-current" />
        ) : (
          <ArrowRight className="size-4" />
        )
      }
      className="pointer-events-auto shrink-0"
      onClick={() => {
        // A run carries on as its page opens, so its voice cues are
        // unlocked inside this tap, as Start's are.
        if (isRun && going) unlockSpeech();
        haptic();
        onResume();
      }}
    >
      {action}
    </Button>
  );
}
