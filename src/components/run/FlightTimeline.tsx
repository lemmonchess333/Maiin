import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import FlightShape, {
  type FlightShapeProps,
} from "@/components/run/FlightShape";
import { useOnFlightClock } from "@/hooks/useFlightClock";
import { placeInWords, type RunTotals } from "@/lib/flyover/figures";

interface FlightTimelineProps extends Omit<FlightShapeProps, "grip"> {
  run: RunTotals;
  /** A video is being made: the flight is not the person's to move. */
  disabled: boolean;
  /** The person took hold of it, by hand or by key. */
  onHold: () => void;
  /** To this far along the run, 0 to 1. */
  onSeek: (progress: number) => void;
}

/** One press of an arrow key. */
const KEY_STEP = 0.05;

/** The player's timeline: the run's own shape, where the flight is on it,
 *  and the way to move it. */
export default function FlightTimeline({
  run,
  disabled,
  onHold,
  onSeek,
  ...shape
}: FlightTimelineProps) {
  const { clock, now } = shape;
  const slider = useRef<HTMLDivElement>(null);
  const scrubbing = useRef(false);

  const percent = () => Math.round(now().progress * 100);
  const words = () => placeInWords(run, now());
  useOnFlightClock(clock, () => {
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
    <FlightShape
      {...shape}
      grip={{
        ref: slider,
        role: "slider",
        tabIndex: 0,
        "aria-label": "Flyover timeline",
        "aria-disabled": disabled || undefined,
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": percent(),
        "aria-valuetext": words(),
        className:
          "cursor-ew-resize touch-none select-none rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stage-foreground focus-visible:ring-offset-4 focus-visible:ring-offset-stage",
        onPointerDown: (e) => {
          if (disabled) return;
          scrubbing.current = true;
          onHold();
          e.currentTarget.setPointerCapture?.(e.pointerId);
          seekTo(e);
        },
        onPointerMove: (e) => {
          if (scrubbing.current && !disabled) seekTo(e);
        },
        onPointerUp: letGo,
        onPointerCancel: letGo,
        onKeyDown,
      }}
    />
  );
}
