import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useDismissOnce } from "@/hooks/useDismissOnce";
import { haptic } from "@/lib/haptic";
import {
  STARTER_GOAL_NAME,
  starterDoneKey,
} from "@/features/program/starterProgress";
import StarterNextGoals from "./StarterNextGoals";

/**
 * Run9's reopening (call 6): the starter goal reached. A plain Done, and
 * what comes next offered once, with no plan made by itself: Build to 5K
 * or Keep fit, plans with no race date (Run24 (3)), or a 5K at a race or on
 * your own. Each opens Run plan with it chosen, to save. The same card on
 * Home and Train, one dismissal for both, per account on this device and
 * per goal (keyed by the day it began), so a later goal gets its own.
 * Taking an offer dismisses it too. The caller decides the goal is reached
 * (`starterGoalReached`). A caller that needs to know whether it is
 * showing (Train, which holds back its race prompt meanwhile) passes the
 * answer it holds for the same key.
 */
export default function StarterDoneCard({
  startedOn,
  navigate,
  answer,
}: {
  /** The goal's start day, which keys the dismissal. */
  startedOn: string;
  navigate: (path: string) => void;
  /** The caller's `useDismissOnce(starterDoneKey(startedOn))`, when it
   *  needs it too; left out, the card holds its own. */
  answer?: { dismissed: boolean; dismiss: () => void };
}) {
  const own = useDismissOnce(starterDoneKey(startedOn));
  const { dismissed, dismiss } = answer ?? own;
  if (dismissed) return null;
  return (
    <Card tone="flat" className="space-y-3 rounded-xl">
      <div>
        <p className="text-sm font-bold text-running-strong">Done</p>
        <p className="text-base font-bold text-foreground">
          {STARTER_GOAL_NAME}
        </p>
        <p className="text-sm text-muted-foreground">
          Next, if you like: a plan with no race date, or a 5K.
        </p>
      </div>
      <StarterNextGoals
        onSelect={(path) => {
          dismiss();
          navigate(path);
        }}
      />
      <Button
        variant="ghost"
        fullWidth
        className="text-muted-foreground"
        onClick={() => {
          haptic();
          dismiss();
        }}
      >
        Not now
      </Button>
    </Card>
  );
}
