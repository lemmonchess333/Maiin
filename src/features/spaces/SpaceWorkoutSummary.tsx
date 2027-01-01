import { X } from "lucide-react";
import { LiftIcon } from "@/components/icons/TroposIcons";
import MiniMuscleFigure, {
  hasMuscleFigure,
} from "@/components/social/MiniMuscleFigure";
import { IconButton } from "@/components/ui/IconButton";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { formArtCutoutUrl, getFormArtCutout } from "@/lib/formArtCutouts";
import { liftUnitLabel, liftVolumeIn } from "@/lib/liftLoad";
import type { SpacePostActivitySnapshot } from "./spaceTypes";

/** Both the draft and the joined feed draw from the public snapshot. */
export default function SpaceWorkoutSummary({
  activity,
  label,
  day,
  onRemove,
}: {
  activity: SpacePostActivitySnapshot;
  label?: string;
  day?: string;
  onRemove?: () => void;
}) {
  const unit = useLiftUnit();
  const art =
    activity.leadExerciseId && getFormArtCutout(activity.leadExerciseId);
  const groups = activity.muscleGroups ?? [];
  const count = activity.exerciseCount ?? 0;
  const volume = activity.totalVolume ?? 0;
  return (
    <div className="@container rounded-2xl bg-card surface-flat p-[16px]">
      <div className="flex items-center gap-[16px]">
        {(art || hasMuscleFigure(groups)) && (
          <div className="w-1/4 h-24 flex justify-center shrink-0 @max-[12em]:hidden">
            {art ? (
              <img
                src={formArtCutoutUrl(art)}
                className="exercise-drawing object-contain w-full h-full"
                alt=""
                data-lead-drawing=""
                draggable={false}
                loading="lazy"
              />
            ) : (
              <MiniMuscleFigure categories={groups} className="h-full w-auto" />
            )}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-start gap-2">
            <LiftIcon
              aria-hidden
              className="size-4 shrink-0 mt-0.5 text-lifting"
            />
            <p className="flex-1 min-w-0 text-sm font-semibold break-words">
              {label || (activity.circuit ? "Circuit" : "Workout")}
            </p>
            {onRemove && (
              <IconButton
                className="-my-[12px] -mr-[10px]"
                icon={<X />}
                aria-label="Remove attached session"
                onClick={onRemove}
              />
            )}
          </div>
          {day && <p className="text-xs text-muted-foreground">{day}</p>}
          <div className="flex flex-wrap gap-x-[24px] gap-y-2 mt-2 text-sm text-muted-foreground">
            {volume > 0 && (
              <div className="min-w-0">
                <p className="font-figure font-bold text-h2 leading-tight text-foreground break-words">
                  {Math.round(liftVolumeIn(volume, unit)).toLocaleString()}
                </p>
                {liftUnitLabel(unit)} volume
              </div>
            )}
            {count > 0 && (
              <div>
                <p className="font-figure font-bold text-h2 leading-tight text-foreground">
                  {count}
                </p>
                {activity.circuit
                  ? count === 1
                    ? "move"
                    : "moves"
                  : count === 1
                    ? "exercise"
                    : "exercises"}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
