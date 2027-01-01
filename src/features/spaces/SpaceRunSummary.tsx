import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { distanceValue, paceMinSec } from "@/lib/runLabels";
import { distanceUnitLabel, paceUnitLabel } from "@/lib/distanceUnits";
import { formatClock } from "@/utils/formatters";
import RouteScene from "@/components/social/RouteScene";
import type { SpacePostActivitySnapshot } from "./spaceTypes";

/** Only accepts the snapshot prepared for sharing. The private run and its
 * full GPS trace never reach the drawing. */
export default function SpaceRunSummary({
  activity,
  compact = false,
}: {
  activity: SpacePostActivitySnapshot;
  compact?: boolean;
}) {
  const unit = useDistanceUnit();
  const { distance = 0, avgPace = 0, duration = 0, routePreview } = activity;
  const stats = [
    ...(!compact && distance > 0
      ? [
          {
            label: "Distance",
            value: distanceValue(distance, unit, 2),
            suffix: distanceUnitLabel(unit),
          },
        ]
      : []),
    ...(avgPace > 0
      ? [
          {
            label: "Avg pace",
            value: paceMinSec(avgPace, unit),
            suffix: paceUnitLabel(unit),
          },
        ]
      : []),
    ...(duration > 0
      ? [{ label: "Time", value: formatClock(duration), suffix: "" }]
      : []),
  ];
  return (
    <>
      {stats.length > 0 && (
        <dl className="flex flex-wrap gap-x-3 gap-y-2">
          {stats.map(({ label, value, suffix }) => (
            <div key={label} className="min-w-0 flex-auto">
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="flex items-baseline gap-1">
                <span
                  className={
                    compact
                      ? "font-figure text-base font-semibold"
                      : "font-figure text-h3 font-bold"
                  }
                >
                  {value}
                </span>
                {suffix && (
                  <span className="text-xs font-medium">{suffix}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {routePreview && routePreview.length > 1 && (
        <div className={compact ? "mt-2 h-24" : "mt-3 h-40"}>
          <RouteScene preview={routePreview} layout="center" />
        </div>
      )}
    </>
  );
}
