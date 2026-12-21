import { cn } from "@/lib/utils";
import type { VolumeLandmark } from "@/features/program/volumeModel";

/**
 * A muscle's sets against its range (Sets per muscle's bar, DS3, shared by
 * Hist7's two cards): the range as a band on a recessed track, the sets as
 * a dot on it. The dot is the lifting purple in or above the range and the
 * calm neutral under it, so a set count short of its range never reads as
 * an alarm. `axisMax` is the card's, so every row's bar is to one scale.
 */
export default function MuscleRangeBar({
  value,
  landmark,
  axisMax,
  under,
  className,
}: {
  value: number;
  landmark: VolumeLandmark;
  axisMax: number;
  /** Draw the dot neutral: the muscle is under its floor. */
  under: boolean;
  className?: string;
}) {
  const pct = (n: number) => `${Math.min(100, (n / axisMax) * 100)}%`;
  return (
    <div
      aria-hidden="true"
      className={cn("relative h-2 rounded-full track-cut", className)}
    >
      <div
        className="absolute inset-y-0 rounded-full bg-lifting/30"
        style={{
          left: pct(landmark.low),
          width: `calc(${pct(landmark.high)} - ${pct(landmark.low)})`,
        }}
      />
      <div
        className={cn(
          "absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card",
          under ? "bg-muted-foreground" : "bg-lifting"
        )}
        style={{ left: pct(value) }}
        data-under={under ? "true" : "false"}
      />
    </div>
  );
}
