import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { FlightClock } from "@/lib/flyover/clock";
import type { FlyoverSample } from "@/lib/runFlyover";
import { distanceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import { distanceValue } from "@/lib/runLabels";
import { useOnFlightClock } from "@/hooks/useFlightClock";

interface FlightTimelineProps {
  clock: FlightClock;
  now: () => FlyoverSample;
  totalDistM: number;
  unit: DistanceUnit;
  /** A video is being made: the flight is not the person's to move. */
  disabled: boolean;
  /** The person took hold of it, by hand or by key. */
  onHold: () => void;
  /** To this far along the run, 0 to 1. */
  onSeek: (progress: number) => void;
}

/** One press of an arrow key. */
const KEY_STEP = 0.05;

/** The player's timeline: where the flight is, and the way to move it. */
export default function FlightTimeline({
  clock,
  now,
  totalDistM,
  unit,
  disabled,
  onHold,
  onSeek,
}: FlightTimelineProps) {
  const slider = useRef<HTMLDivElement>(null);
  const fill = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLSpanElement>(null);
  const scrubbing = useRef(false);

  const percent = () => Math.round(now().progress * 100);
  const words = () => {
    const name = distanceUnitLabel(unit);
    return `${distanceValue(now().distM, unit)} ${name} of ${distanceValue(totalDistM, unit)} ${name}`;
  };
  useOnFlightClock(clock, () => {
    const share = now().progress;
    if (fill.current) fill.current.style.transform = `scaleX(${share})`;
    if (knob.current) knob.current.style.left = `${share * 100}%`;
    // Read aloud on a change, so only told of one.
    const set = (name: string, value: string) => {
      if (slider.current && slider.current.getAttribute(name) !== value)
        slider.current.setAttribute(name, value);
    };
    set("aria-valuenow", String(percent()));
    set("aria-valuetext", words());
  });

  const seekTo = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width > 0) onSeek((e.clientX - rect.left) / rect.width);
  };
  const letGo = () => {
    scrubbing.current = false;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const { progress } = now();
    const to: Record<string, number> = {
      ArrowRight: progress + KEY_STEP,
      ArrowUp: progress + KEY_STEP,
      ArrowLeft: progress - KEY_STEP,
      ArrowDown: progress - KEY_STEP,
      Home: 0,
      End: 1,
    };
    if (to[e.key] === undefined) return;
    e.preventDefault();
    onHold();
    onSeek(to[e.key]);
  };

  return (
    <div
      ref={slider}
      role="slider"
      tabIndex={0}
      data-testid="flyover-scrubber"
      aria-label="Flyover timeline"
      aria-disabled={disabled || undefined}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent()}
      aria-valuetext={words()}
      className="flex min-h-11 items-center touch-none select-none cursor-ew-resize rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-running"
      onPointerDown={(e) => {
        if (disabled) return;
        scrubbing.current = true;
        onHold();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        seekTo(e);
      }}
      onPointerMove={(e) => {
        if (scrubbing.current && !disabled) seekTo(e);
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onKeyDown={onKeyDown}
    >
      <div className="relative h-1.5 w-full rounded-full bg-stage-foreground/25">
        <div className="size-full overflow-hidden rounded-full">
          <div
            ref={fill}
            className="size-full origin-left rounded-full bg-running"
          />
        </div>
        <span
          ref={knob}
          aria-hidden="true"
          className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-stage-foreground ring-2 ring-running"
        />
      </div>
    </div>
  );
}
