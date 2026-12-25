import { Footprints } from "lucide-react";
import { Card } from "@/components/ui/Card";
import SectionLabel from "@/components/ui/SectionLabel";
import {
  STARTER_GOAL_NAME,
  type StarterProgress,
} from "@/features/program/starterProgress";
import { resolveRunCoverPhoto } from "@/lib/planPhotos";

/**
 * Run9's starter goal on Train: opens on the starter goal's editorial
 * photograph to match `RaceCockpitCard` and `RollingPlanCard`, then states
 * where the goal stands in stages rather than a date, since a stage not done
 * repeats and the end moves.
 */
export default function StarterGoalCard({
  progress,
}: {
  progress: StarterProgress;
}) {
  const completed = progress.runsThisStage ?? progress.runsThisWeek;
  const weekDone = completed >= progress.runsForTheWeek;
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
          <Footprints className="size-3.5" aria-hidden="true" />
          {STARTER_GOAL_NAME}
        </SectionLabel>
        <p className="text-xl font-extrabold tracking-tight leading-tight text-stage-foreground">
          {progress.weekLabel} · {progress.toGoLabel}
        </p>
      </div>
      {weekDone ? (
        <p className="text-sm text-muted-foreground">
          {progress.reached
            ? "You’ve done it."
            : "This stage is complete. The next one starts on Monday."}
        </p>
      ) : progress.repeated ? (
        <p className="text-sm text-muted-foreground">
          This stage again: {Math.max(0, progress.runsForTheWeek - completed)}{" "}
          more run{progress.runsForTheWeek - completed === 1 ? "" : "s"} on
          separate days to move on.
        </p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        Leave a rest day between runs. Completed runs count across weeks.
      </p>
    </Card>
  );
}
