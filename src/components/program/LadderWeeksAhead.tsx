/**
 * "The weeks ahead" on the run and walk ladder (`ladderAhead`): the stage and
 * what the next one waits on, in place of the plan's weeks, and the way to
 * move a race the stages run past.
 */
import { useNavigate } from "react-router-dom";
import Button from "@/components/ui/Button";
import InlineNumerals from "@/components/ui/InlineNumerals";
import type { LadderAhead } from "@/features/program/ladderAhead";
import { haptic } from "@/lib/haptic";
import { MOVE_RACE_PATH } from "./NearRaceSheet";

export default function LadderWeeksAhead({ ahead }: { ahead: LadderAhead }) {
  const navigate = useNavigate();
  return (
    <div className="space-y-2 text-sm text-muted-foreground">
      <p>
        <span className="font-semibold text-foreground">
          <InlineNumerals>{ahead.stage}</InlineNumerals>
        </span>
        . {ahead.body}
      </p>
      {ahead.pastRace && (
        <>
          <p>{ahead.pastRace}</p>
          <Button
            variant="secondary"
            fullWidth
            onClick={() => {
              haptic();
              navigate(MOVE_RACE_PATH, {
                state: { backTo: "/program", backLabel: "Train" },
              });
            }}
          >
            Move my race
          </Button>
        </>
      )}
    </div>
  );
}
