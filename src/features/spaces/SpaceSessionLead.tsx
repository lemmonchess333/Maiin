/**
 * The session a post carries, in its Space's card on the Feed: its figure
 * at the left and its route or lift at the right, laid out as the feed's
 * own cards lead (`ActivityCard`), one size down, since the post is one
 * part of the card.
 */
import { cn } from "@/lib/utils";
import MiniMuscleFigure, {
  hasMuscleFigure,
} from "@/components/social/MiniMuscleFigure";
import RouteScene from "@/components/social/RouteScene";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { distanceUnitLabel } from "@/lib/distanceUnits";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import { distanceValue, paceLabel } from "@/lib/runLabels";
import { formatClock, joinFacts } from "@/utils/formatters";
import type { SpacePostActivitySnapshot } from "./spaceTypes";

interface Figure {
  value: string;
  unit?: string;
}

function countOf(activity: SpacePostActivitySnapshot): Figure | null {
  const n = activity.exerciseCount ?? 0;
  if (n <= 0) return null;
  const word = activity.circuit ? "move" : "exercise";
  return { value: String(n), unit: n === 1 ? word : `${word}s` };
}

export default function SpaceSessionLead({
  activity,
}: {
  activity: SpacePostActivitySnapshot;
}) {
  const unit = useDistanceUnit();
  const liftUnit = useLiftUnit();
  const isRun = activity.type === "run";

  let figure: Figure | null;
  let facts = "";
  if (isRun) {
    const { distance = 0, avgPace = 0, duration = 0 } = activity;
    const time = duration > 0 ? formatClock(duration) : null;
    figure =
      distance > 0
        ? {
            value: distanceValue(distance, unit, 2),
            unit: distanceUnitLabel(unit),
          }
        : time
          ? { value: time }
          : null;
    facts = joinFacts([
      avgPace > 0 && paceLabel(avgPace, unit),
      distance > 0 && time,
    ]);
  } else {
    const volume = activity.totalVolume ?? 0;
    const count = countOf(activity);
    figure =
      volume > 0
        ? {
            value: Math.round(liftVolumeIn(volume, liftUnit)).toLocaleString(),
            unit: `${liftUnitLabel(liftUnit)} lifted`,
          }
        : count;
    if (volume > 0 && count) facts = `${count.value} ${count.unit}`;
  }

  const route =
    isRun && (activity.routePreview?.length ?? 0) > 1
      ? activity.routePreview
      : undefined;
  const drawing =
    !isRun && activity.leadExerciseId
      ? getFormArtCutout(activity.leadExerciseId)
      : null;
  const muscles = activity.muscleGroups ?? [];
  const art = route ? (
    <RouteScene preview={route} layout="beside" />
  ) : drawing ? (
    <img
      src={formArtCutoutUrl(drawing)}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
      loading="lazy"
      data-lead-drawing=""
      className="exercise-drawing pointer-events-none h-full w-auto max-w-full object-contain object-right-bottom"
    />
  ) : !isRun && hasMuscleFigure(muscles) ? (
    <MiniMuscleFigure categories={muscles} className="h-full w-auto" />
  ) : null;
  if (!figure && !art) return null;

  return (
    <div className="@container">
      <div className="flex items-end gap-3">
        {figure && (
          <div className={cn("min-w-0", route ? "shrink-0" : "flex-1")}>
            <p
              data-lead-figure=""
              className={cn(
                "flex flex-wrap items-baseline gap-x-1.5 text-3xl @max-[14em]:text-2xl font-extrabold font-figure",
                isRun ? "text-running" : "text-lifting"
              )}
            >
              <span className="whitespace-nowrap">{figure.value}</span>
              {figure.unit && (
                <>
                  {" "}
                  <span className="font-sans text-base font-semibold text-muted-foreground">
                    {figure.unit}
                  </span>
                </>
              )}
            </p>
            {facts && <p className="text-sm text-muted-foreground">{facts}</p>}
          </div>
        )}
        {/* On a card too narrow for both, as at large text, the picture
            goes and the figure has the width, as on the feed's cards. */}
        {art && (
          <div
            className={cn(
              "flex h-[88px] justify-end",
              route ? "min-w-0 flex-1" : "max-w-[40%] shrink-0",
              figure && "@max-[14em]:hidden"
            )}
          >
            {art}
          </div>
        )}
      </div>
    </div>
  );
}
