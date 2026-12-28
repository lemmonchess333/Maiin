import { Repeat, SlidersHorizontal, Undo2 } from "lucide-react";
import { RunIcon } from "@/components/icons/TroposIcons";
import { Card } from "@/components/ui/Card";
import SectionLabel from "@/components/ui/SectionLabel";
import {
  STARTER_GOAL_NAME,
  type StarterProgress,
} from "@/features/program/starterProgress";
import { STARTER_STAGES } from "@/features/program/starterPlan";
import { resolveRunCoverPhoto } from "@/lib/planPhotos";
import PlanCardRow from "./PlanCardRow";

/** What the stage still takes, in one line. Only a run in full counts
 *  (`countsForLadder`), so the line says "full" and names no run that
 *  didn't. */
function starterStageLine(progress: StarterProgress): string {
  if (progress.reached) return "You’ve done it.";
  if (progress.repeating) return "Next week is this stage again.";
  if (progress.needsYes)
    return "Two runs done. If you ran all of one, say so on that run’s page and the goal is finished.";
  const left = progress.runsForTheStage - progress.runsThisStage;
  if (left <= 0)
    return "This stage is complete. The next one starts on Monday.";
  const last = progress.stage >= STARTER_STAGES;
  const line =
    left === 1
      ? `One more full run, on another day, ${last ? "finishes the goal" : "moves you on"}.`
      : `Two full runs ${last ? "finish the goal" : "move you on"}.`;
  return progress.repeated ? `Same week again. ${line}` : line;
}

/**
 * Run9's starter goal on Train: opens on the starter goal's editorial
 * photograph to match `RaceCockpitCard` and `RollingPlanCard`, then states
 * where the goal stands in stages rather than a date, since a stage not done
 * repeats and the end moves. Its row opens Adjust this week, as the other
 * plans' cards do, so someone new to running can say that something hurts
 * (D2).
 */
export default function StarterGoalCard({
  progress,
  onAdjustWeek,
  repeat,
  paused = false,
}: {
  progress: StarterProgress;
  /** E2: do this week again, on offer after hard runs or one stopped early,
   *  and the way back once asked for. Absent, neither shows. */
  repeat?: ((repeat: boolean) => void) | null;
  /** Opens the Adjust this week sheet. */
  onAdjustWeek: () => void;
  /** The runs are eased or off (D2): the card asks for no more of them. */
  paused?: boolean;
}) {
  const cover = resolveRunCoverPhoto({ starterActive: true });
  return (
    <Card tone="flat" className="overflow-hidden space-y-3">
      <div className="relative isolate -mx-4 -mt-4 flex min-h-[96px] flex-col justify-end gap-0.5 px-4 pb-3 pt-6 text-stage-foreground">
        <img
          src={cover.src}
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
          className="absolute inset-0 -z-10 size-full object-cover"
          style={{ objectPosition: cover.focus }}
        />
        <span aria-hidden="true" className="race-band-scrim -z-10" />
        <SectionLabel
          as="span"
          className="inline-flex items-center gap-1.5 font-bold text-stage-foreground/85"
        >
          <RunIcon className="size-3.5" aria-hidden="true" />
          {STARTER_GOAL_NAME}
        </SectionLabel>
        <p className="text-h3 font-bold text-stage-foreground">
          {progress.weekLabel} · {progress.toGoLabel}
        </p>
      </div>
      {paused ? (
        <p className="text-sm text-muted-foreground">
          {`Stage ${progress.stage} is kept for when you’re better.`}
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {starterStageLine(progress)}
          </p>
          <p className="text-sm text-muted-foreground">
            Leave a rest day between runs. Full runs count across weeks.
          </p>
        </>
      )}
      <div className="-mx-4">
        {repeat && (
          <PlanCardRow
            icon={progress.repeating ? Undo2 : Repeat}
            label={progress.repeating ? "Move on instead" : "Repeat this week"}
            onClick={() => repeat(!progress.repeating)}
          />
        )}
        <PlanCardRow
          icon={SlidersHorizontal}
          label="Adjust this week"
          onClick={onAdjustWeek}
        />
      </div>
    </Card>
  );
}
