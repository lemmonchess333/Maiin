import { useLayoutEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import SectionHeading from "@/components/ui/SectionHeading";
import type { RunLapSplit } from "@/lib/runLaps";
import { paceMinSec } from "@/lib/runLabels";
import {
  shortDistanceIn,
  shortDistanceUnitLabel,
  paceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import { formatClock } from "@/utils/formatters";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { EASE_MOVE_CSS } from "@/lib/motion";

/** Keep every work interval on its original clock, even when its GPS
 * observation is absent. Use all elapsed laps, not just time at speed. */
function effortsIn(laps: readonly RunLapSplit[], unit: DistanceUnit) {
  let end = 0;
  return laps.flatMap((lap) => {
    const start = end;
    end += lap.durationSeconds;
    if (lap.kind !== "work") return [];
    const measured =
      !lap.measurementGap &&
      lap.paceSecondsPerKm !== null &&
      lap.distanceMeters > 0 &&
      lap.durationSeconds > 0;
    return [
      {
        start,
        end,
        seconds: lap.durationSeconds,
        value: measured
          ? Math.round(shortDistanceIn(lap.distanceMeters, unit))
          : null,
        pace:
          measured && lap.paceSecondsPerKm
            ? paceMinSec(lap.paceSecondsPerKm, unit)
            : null,
      },
    ];
  });
}

export default function EffortReview({
  laps,
  unit,
  reliable,
}: {
  laps: readonly RunLapSplit[];
  unit: DistanceUnit;
  reliable: boolean;
}) {
  const reduce = useReducedMotion();
  const [picked, setPicked] = useState<number | null>(null);
  const efforts = effortsIn(laps, unit);
  const total = efforts.length;
  const index = Math.min(picked ?? total - 1, total - 1);
  const viewport = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const box = viewport.current,
      button = current.current;
    if (box && button) {
      const left = button.offsetLeft;
      const right = left + button.offsetWidth;
      if (left < box.scrollLeft) box.scrollLeft = left;
      else if (right > box.scrollLeft + box.clientWidth)
        box.scrollLeft = right - box.clientWidth;
    }
  }, [index, total]);
  if (total < 2) return null;
  const focus = efforts[index];
  const recorded = efforts.flatMap((e) => (e.value === null ? [] : [e.value]));
  const sameLength = efforts.every((e) => e.seconds === efforts[0].seconds);
  const comparable = reliable && sameLength && recorded.length === total;
  const maximum = Math.max(...recorded, 0);
  const low = recorded.length
    ? Math.max(0, Math.floor((Math.min(...recorded) - 1) / 10) * 10)
    : 0;
  const high = Math.max(low + 10, Math.ceil(maximum / 10) * 10);
  const delta = comparable ? recorded[total - 1] - recorded[0] : 0;
  const suffix = shortDistanceUnitLabel(unit);
  const highlighted = comparable && maximum > Math.min(...recorded);

  return (
    <div className="space-y-3 pb-4 border-b border-border">
      <SectionHeading
        size="compact"
        action={
          highlighted ? (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <span
                aria-hidden="true"
                className="size-2 rounded-full bg-achievement"
              />
              Furthest
            </span>
          ) : undefined
        }
      >
        {sameLength && efforts[0].seconds === 60
          ? "Fast efforts"
          : "Work intervals"}
      </SectionHeading>
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
        <span>
          {sameLength && efforts[0].seconds === 60
            ? "Distance per minute"
            : "Distance per effort"}
        </span>
        {recorded.length > 0 && (
          <span className="font-mono tabular-nums">
            {low}–{high} {suffix}
          </span>
        )}
      </div>
      <div className="overflow-x-auto" ref={viewport}>
        <div
          role="group"
          aria-label="Choose an effort"
          className="relative flex"
          style={{ minWidth: `calc(${total} * max(48px, 3.2rem))` }}
        >
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 rounded-xl bg-muted"
            style={{
              width: `${100 / total}%`,
              transform: `translateX(${index * 100}%)`,
              transition: reduce ? "none" : `transform 285ms ${EASE_MOVE_CSS}`,
            }}
          />
          {efforts.map((e, i) => {
            const furthest = highlighted && e.value === maximum;
            const selected = i === index;
            const position =
              e.value === null ? 0 : (e.value - low) / (high - low);
            return (
              <Button
                key={i}
                ref={selected ? current : undefined}
                type="button"
                variant="ghost"
                className="relative min-w-0 flex-1 flex-col gap-1 rounded-xl px-0 pb-1 pt-2 h-auto hover:bg-muted/50 focus-visible:ring-inset"
                aria-pressed={selected}
                aria-label={`Effort ${i + 1}, ${e.value === null ? "distance unavailable" : `${e.value} ${suffix}`}${furthest ? ", furthest" : ""}`}
                onClick={() => {
                  if (!selected) haptic("select");
                  setPicked(i);
                }}
              >
                <span
                  aria-hidden="true"
                  className="relative mt-7 h-[92px] w-full border-b border-dashed border-border"
                >
                  <span
                    className="absolute bottom-0 left-1/2 w-0.5 -translate-x-1/2 bg-running/60"
                    style={{ height: `${position * 100}%` }}
                  />
                  <span
                    className="absolute left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5"
                    style={{ bottom: `calc(${position * 100}% - 5px)` }}
                  >
                    <span className="font-mono text-xs tabular-nums">
                      {e.value ?? "—"}
                    </span>
                    <span
                      className={cn(
                        "size-2.5 rounded-full",
                        e.value === null
                          ? "border border-muted-foreground"
                          : furthest
                            ? "bg-achievement"
                            : "bg-running",
                        selected &&
                          "outline-2 outline-offset-2 outline-foreground"
                      )}
                    />
                  </span>
                </span>
                <span
                  className={cn(
                    "font-mono text-xs tabular-nums mt-1",
                    selected ? "font-bold" : "font-normal text-muted-foreground"
                  )}
                >
                  {i + 1}
                </span>
              </Button>
            );
          })}
        </div>
      </div>
      <div
        className="flex flex-wrap justify-between items-center gap-2"
        aria-live="polite"
        aria-atomic="true"
      >
        <div>
          <p className="font-semibold">Effort {index + 1}</p>
          <p className="text-xs font-mono tabular-nums text-muted-foreground">
            {formatClock(focus.start)} – {formatClock(focus.end)}
          </p>
        </div>
        {focus.value === null ? (
          <span className="text-sm text-muted-foreground">
            Distance and pace unavailable
          </span>
        ) : (
          <div className="flex flex-wrap gap-3 font-figure text-h3 font-bold tabular-nums">
            <span>
              {focus.value}{" "}
              <span className="text-sm font-sans font-medium">{suffix}</span>
            </span>
            <span>
              {focus.pace}{" "}
              <span className="text-sm font-sans font-medium">
                {paceUnitLabel(unit)}
              </span>
            </span>
          </div>
        )}
      </div>
      {delta !== 0 && (
        <p className="text-sm">
          Your last effort was {Math.abs(delta)} {suffix}{" "}
          {delta > 0 ? "further" : "shorter"} than your first. Small differences
          can come from GPS.
        </p>
      )}
      {!comparable && (
        <p className="text-xs text-muted-foreground">
          {!sameLength
            ? "The efforts lasted different lengths of time."
            : "There isn’t enough reliable distance data to compare these efforts."}
        </p>
      )}
    </div>
  );
}
