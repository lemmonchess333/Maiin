import { useCallback, useEffect, useId, useRef, useState } from "react";
import { haptic } from "@/lib/haptic";
import { RangeInput } from "@/components/ui/RangeInput";

const ANGLE_PER_TICK = 1.7;
const RADIUS = 332;
const CENTRE_X = 180;
const CENTRE_Y = 365;

/* The drum owns the whole gesture (`touch-none`), the way a native
   picker wheel does, and the gate in onPointerMove decides whether that
   gesture turns it.

   `touch-pan-y` was tried and is wrong here. It hands vertical panning
   to the browser, and a spin is an ARC: the finger follows the markings
   round, so a real turn carries tens of pixels of vertical travel.
   The browser claimed those, and the sheet scrolled under the finger
   while the drum sat still — reported from a device as the wheel
   "going on a next page". The cost of `touch-none` is that a scroll
   started ON the drum does not scroll the sheet; the readout above and
   the Date/actions below are the grab area for that, and every native
   wheel behaves this way.

   The data-corruption risk `touch-pan-y` was reaching for is the gate's
   job, not the browser's. Before the gate existed the move handler took
   `(startX - clientX)` with no threshold and no axis lock, so about 5px
   of sideways drift in a failed scroll crossed a detent and emitted a
   new weight. A 0.1-0.3 kg edit reads as a plausible weigh-in, so it
   survives the confirmation step and lands in bodyweightLogs, feeding
   trend weight. The gate refuses the turn outright for a clearly
   vertical drag, which holds whatever the browser does with the pan.

   AXIS_VERTICAL_RATIO is why the verdict is a RATIO rather than
   `|dy| >= |dx|`. At parity an arc-following spin — genuinely diagonal
   for its first few samples — is read as a scroll and the drum is dead
   for the rest of the gesture. Only a drag twice as vertical as it is
   sideways is a scroll. */
const AXIS_COMMIT_PX = 6;
const AXIS_VERTICAL_RATIO = 2;

/** A physical scale: drag the markings beneath a fixed pointer. */
export default function WeightScaleDial({
  value,
  minimum,
  maximum,
  unit,
  disabled = false,
  onChange,
}: {
  value: number;
  minimum: number;
  maximum: number;
  unit: "kg" | "lb" | "st";
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const minTick = Math.ceil(minimum * 10);
  const maxTick = Math.floor(maximum * 10);
  const clamp = (tick: number) => Math.min(maxTick, Math.max(minTick, tick));
  const selectedTick = clamp(Math.round(value * 10));
  const [position, setPosition] = useState(selectedTick);
  const root = useRef<HTMLDivElement>(null);
  const current = useRef(selectedTick);
  const emitted = useRef(selectedTick);
  const frame = useRef<number | null>(null);
  const lastHaptic = useRef(-Infinity);
  const drag = useRef<{
    id: number;
    x: number;
    time: number;
    velocity: number;
    /** Gesture origin, for the axis decision. */
    originX: number;
    originY: number;
    /** null until the gesture commits to an axis. */
    horizontal: boolean | null;
  } | null>(null);
  const helpId = useId();

  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    drag.current = null;
  }, []);
  const settle = useCallback(() => {
    stop();
    current.current = Math.round(current.current);
    setPosition(current.current);
  }, [stop]);

  useEffect(() => {
    // Parent changes (typing / units) win; our own rounded emissions must
    // not interrupt a continuous drag or its short coast between detents.
    if (selectedTick === emitted.current) return;
    stop();
    emitted.current = selectedTick;
    current.current = selectedTick;
    setPosition(selectedTick);
  }, [selectedTick, stop]);
  useEffect(() => {
    if (disabled) settle();
  }, [disabled, settle]);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) settle();
    };
    const hidden = () => {
      if (document.hidden) settle();
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("blur", settle);
    return () => {
      stop();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("blur", settle);
    };
  }, [settle, stop]);

  const moveTo = (tick: number) => {
    const next = clamp(tick);
    current.current = next;
    setPosition(next);
    const rounded = Math.round(next);
    if (rounded !== emitted.current) {
      emitted.current = rounded;
      onChange(rounded / 10);
      // A fast swipe crosses many detents; avoid flooding the native bridge.
      const now = performance.now();
      if (now - lastHaptic.current >= 40) {
        haptic("select");
        lastHaptic.current = now;
      }
    }
  };
  const finish = (velocity: number) => {
    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (reduceMotion || Math.abs(velocity) < 0.005) {
      settle();
      return;
    }
    let previous = performance.now();
    const started = previous;
    const coast = (now: number) => {
      const elapsed = Math.min(32, now - previous);
      previous = now;
      const next = current.current + velocity * elapsed;
      moveTo(next);
      velocity *= Math.exp(-0.008 * elapsed);
      if (
        Math.abs(velocity) < 0.005 ||
        now - started > 500 ||
        next <= minTick ||
        next >= maxTick
      ) {
        settle();
        return;
      }
      frame.current = requestAnimationFrame(coast);
    };
    frame.current = requestAnimationFrame(coast);
  };
  /* A faded numeral reads as broken text, not as the drum curving away:
     a label too faint to hold is left out, and one that shows keeps at
     least 0.6 of its colour. The strokes still fade to nothing. */
  const LABEL_HIDE_BELOW = 0.45;
  const LABEL_MIN_OPACITY = 0.6;
  const ticks = Array.from(
    { length: 45 },
    (_, index) => Math.floor(position) - 22 + index
  ).filter((tick) => tick >= minTick && tick <= maxTick);

  /* One pass over the window, so the strokes and the labels can never
     disagree about where a mark is. `x`/`y` stay in the SVG's 360x128
     user space; the label layer converts them to percentages, which is
     what lets it sit outside the SVG without measuring anything. */
  const marks = ticks.map((tick) => {
    const angle = (tick - position) * ANGLE_PER_TICK;
    const radians = (angle * Math.PI) / 180;
    /* Fade the drum out towards its edges. The window is 22 ticks
       either side of centre, so the outermost markings sit at ~37
       degrees: far enough round that they render as long, steeply-
       rotated strokes with their labels stranded below the arc, which
       reads as the scale breaking rather than curving away. Every
       physical scale this imitates dissolves at the edge for the same
       reason. Full strength through the readable middle, gone by the
       rim. */
    const edgeFade = Math.max(0, Math.min(1, (34 - Math.abs(angle)) / 16));
    const major = tick % 10 === 0;
    const middle = tick % 5 === 0;
    const inner = RADIUS - (major ? 24 : middle ? 17 : 10);
    const labelRadius = RADIUS - 45;
    const whole = tick / 10;
    const stoneBoundary = unit === "st" && tick % 140 === 0;
    return {
      tick,
      edgeFade,
      major,
      stoneBoundary,
      x1: CENTRE_X + RADIUS * Math.sin(radians),
      y1: CENTRE_Y - RADIUS * Math.cos(radians),
      x2: CENTRE_X + inner * Math.sin(radians),
      y2: CENTRE_Y - inner * Math.cos(radians),
      labelX: CENTRE_X + labelRadius * Math.sin(radians),
      labelY: CENTRE_Y - labelRadius * Math.cos(radians),
      label: unit === "st" ? (stoneBoundary ? whole / 14 : whole % 14) : whole,
    };
  });

  const textValue =
    unit === "st"
      ? `${Math.floor(selectedTick / 140)} st ${(selectedTick % 140) / 10} lb`
      : `${(selectedTick / 10).toFixed(1)} ${unit}`;
  return (
    <div ref={root} className="min-w-0 w-full">
      <div
        className="relative w-full rounded-xl select-none touch-none cursor-grab active:cursor-grabbing focus-within:ring-2 focus-within:ring-primary"
        data-vaul-no-drag
        onPointerDown={(event) => {
          if (
            disabled ||
            !event.isPrimary ||
            (event.pointerType === "mouse" && event.button !== 0)
          )
            return;
          stop();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            id: event.pointerId,
            x: event.clientX,
            time: performance.now(),
            velocity: 0,
            originX: event.clientX,
            originY: event.clientY,
            /* A mouse has no competing pan gesture, so it commits
               immediately; only touch has a scroll to disambiguate. */
            horizontal: event.pointerType === "mouse" ? true : null,
          };
        }}
        onPointerMove={(event) => {
          const active = drag.current;
          if (!active || active.id !== event.pointerId) return;

          if (active.horizontal === null) {
            const dx = event.clientX - active.originX;
            const dy = event.clientY - active.originY;
            if (
              Math.abs(dy) > AXIS_COMMIT_PX &&
              Math.abs(dy) > Math.abs(dx) * AXIS_VERTICAL_RATIO
            ) {
              // A scroll. Own nothing further in this gesture.
              active.horizontal = false;
              return;
            }
            if (Math.abs(dx) <= AXIS_COMMIT_PX) return;
            active.horizontal = true;
            /* Apply from the ORIGIN, not from the last sample: the
               pre-commit travel is real movement the user made, and
               dropping it would make the drum lag the finger by the
               threshold on every turn. */
            active.x = active.originX;
          }
          if (!active.horizontal) return;

          const now = performance.now();
          const width =
            event.currentTarget.getBoundingClientRect().width || 360;
          const pixelsPerTick =
            ((width / 360) * RADIUS * ANGLE_PER_TICK * Math.PI) / 180;
          const delta = (active.x - event.clientX) / pixelsPerTick;
          const velocity = delta / Math.max(8, now - active.time);
          moveTo(current.current + delta);
          drag.current = {
            ...active,
            x: event.clientX,
            time: now,
            velocity: Math.max(-0.12, Math.min(0.12, velocity)),
          };
        }}
        onPointerUp={(event) => {
          const active = drag.current;
          if (!active || active.id !== event.pointerId) return;
          drag.current = null;
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId);
          if (active.horizontal !== true) return;
          finish(performance.now() - active.time > 80 ? 0 : active.velocity);
        }}
        onPointerCancel={settle}
        onLostPointerCapture={() => {
          if (drag.current) settle();
        }}
      >
        {/* Native range supplies keyboard and VoiceOver adjustment; pointer
            dragging uses the much finer physical scale above it. */}
        <RangeInput
          className="sr-only"
          aria-label="Weight scale"
          aria-valuetext={textValue}
          aria-describedby={helpId}
          min={minTick / 10}
          max={maxTick / 10}
          step="0.1"
          value={selectedTick / 10}
          disabled={disabled}
          onChange={(event) => {
            stop();
            moveTo(Number(event.target.value) * 10);
          }}
          onKeyDown={(event) => {
            /* Chromium's native page step over a 20-350 range is 33 kg,
               which is useless. One whole unit is the coarse step that
               keeps a 10:1 relationship with the arrow keys. */
            const jump =
              event.key === "PageUp" ? 10 : event.key === "PageDown" ? -10 : 0;
            if (!jump || disabled) return;
            event.preventDefault();
            stop();
            moveTo(current.current + jump);
          }}
        />
        <svg
          viewBox="0 0 360 128"
          className="block w-full overflow-hidden"
          aria-hidden="true"
        >
          <path d="M 175 13 L 185 13 L 180 25 Z" className="fill-primary" />
          {marks.map((mark) => (
            <line
              key={mark.tick}
              x1={mark.x1}
              y1={mark.y1}
              x2={mark.x2}
              y2={mark.y2}
              stroke="currentColor"
              strokeWidth={mark.major ? 1.5 : 1}
              opacity={mark.edgeFade}
              className={
                mark.major ? "text-foreground" : "text-muted-foreground"
              }
            />
          ))}
        </svg>

        {/* The labels sit OUTSIDE the SVG, positioned as percentages of
            the same 360x128 box the strokes are drawn in.

            The markings SHOULD scale with the container — that is what
            makes the drum feel physical — but type must not. With the
            labels inside the viewBox they scaled too, so `text-micro`
            rendered at ~11.4px on a 375 phone and ~9.6px on a 320 one,
            under the app's 11px floor. Percentages preserve the arc's
            geometry exactly while the font-size stays a real CSS 12px on
            every device, and they need no measurement, no
            ResizeObserver, and no jsdom stub: the SVG has a viewBox and
            `w-full`, so its box is always the full width at a fixed
            360:128 ratio, and a percentage of that box IS the user-space
            coordinate.

            `marks` is shared with the strokes above, so a label can
            never drift from the tick it names. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
        >
          {marks
            .filter((mark) => mark.major && mark.edgeFade >= LABEL_HIDE_BELOW)
            .map((mark) => (
              <span
                key={mark.tick}
                className="absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-micro text-muted-foreground font-mono tabular-nums"
                style={{
                  left: `${(mark.labelX / 360) * 100}%`,
                  top: `${(mark.labelY / 128) * 100}%`,
                  opacity: Math.max(LABEL_MIN_OPACITY, mark.edgeFade),
                }}
              >
                {mark.label}
                {mark.stoneBoundary && <span className="font-sans"> st</span>}
              </span>
            ))}
        </div>
      </div>
      <p id={helpId} className="sr-only">
        {unit === "st"
          ? "Spin to adjust pounds, or tap the number to type"
          : "Spin the scale, or tap the number to type"}
      </p>
    </div>
  );
}
