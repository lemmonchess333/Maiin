import { EASE_MOVE_CSS } from "@/lib/motion";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";

interface ToggleProps {
  /** Current on/off state. */
  checked: boolean;
  /** Fired on tap or horizontal swipe. Call sites keep their own
   *  optimistic-update / persistence / analytics logic — this primitive
   *  owns only the visual + the touch target. */
  onChange: () => void;
  /** Accessible name (required — switches are icon-only). */
  label: string;
  disabled?: boolean;
  /** Layout passthrough on the hit-area button (e.g. `ml-3`). */
  className?: string;
}

/**
 * Accessible switch styled after iOS 26's liquid-stretch UISwitch.
 * The clickable button is a 44px square (iOS HIG touch-target floor)
 * wrapping a 40×24 visual track, so the tap target meets the floor while
 * the switch stays visually compact. `-my-2.5` absorbs the hit-area height
 * inside a typical settings row so the row height is unchanged.
 *
 * Sized in px, as iOS sizes its switch: it is a control, and a control
 * keeps its size when the phone's text grows (systemTextSize.ts).
 */

/* The knob's travel when the switch is tapped: a move between two places
   on screen, stretching briefly into a liquid capsule mid-flight before
   snapping back to a circle, inside a control's 200ms. */
const KNOB_SLIDE: KeyframeAnimationOptions = {
  duration: 200,
  easing: EASE_MOVE_CSS,
};

/** Horizontal swipe distance (px) on the track to flip the switch directly. */
const SWIPE_THRESHOLD_PX = 10;

/** How long after a tap a change of `checked` is still that tap's. A switch
 *  whose call site asks first (a permission, a consent sheet) flips after
 *  the question, where the knob just shows its new place. */
const TAP_WINDOW_MS = 1000;

/** The knob's left edge from the track's, as drawn (a running slide
 *  included). */
function knobX(track: HTMLElement | null, knob: HTMLElement | null) {
  if (!track || !knob) return null;
  return knob.getBoundingClientRect().left - track.getBoundingClientRect().left;
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
  className,
}: ToggleProps) {
  const trackRef = useRef<HTMLSpanElement>(null);
  const knobRef = useRef<HTMLSpanElement>(null);
  /* Where the knob was on screen when the switch was tapped, if it was. */
  const tap = useRef<{ x: number; at: number } | null>(null);
  const slide = useRef<Animation | null>(null);
  const swipeRef = useRef<{
    pointerId: number;
    startX: number;
    flipped: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    return () => {
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
    };
  }, []);

  const triggerFlip = () => {
    const x = knobX(trackRef.current, knobRef.current);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    tap.current = x === null || still ? null : { x, at: performance.now() };
    // A switch's click. A caller that also taps plays once (haptic.ts).
    haptic("rigid");
    onChange();
  };

  /* A tap's change slides the knob from where it was to its new place with
     iOS 26's mid-travel horizontal capsule stretch; a state that arrives
     with the page, or after a question the call site asked, just shows (Pol1). */
  useLayoutEffect(() => {
    const from = tap.current;
    tap.current = null;
    const knob = knobRef.current;
    if (!from || !knob || typeof knob.animate !== "function") return;
    if (performance.now() - from.at > TAP_WINDOW_MS) return;
    slide.current?.cancel();
    const to = knobX(trackRef.current, knob);
    if (to === null || to === from.x) return;
    const delta = from.x - to;
    slide.current = knob.animate(
      [
        { transform: `translateX(${delta}px) scale(1, 1)` },
        {
          transform: `translateX(${Number((delta * 0.42).toFixed(1))}px) scale(1.32, 0.9)`,
          offset: 0.45,
        },
        { transform: "none" },
      ],
      KNOB_SLIDE
    );
  }, [checked]);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        setPressed(true);
        swipeRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          flipped: false,
        };
      }}
      onPointerMove={(e) => {
        const s = swipeRef.current;
        if (!s || s.pointerId !== e.pointerId || s.flipped) return;
        const dx = e.clientX - s.startX;
        const wantsOn = dx >= SWIPE_THRESHOLD_PX && !checked;
        const wantsOff = dx <= -SWIPE_THRESHOLD_PX && checked;
        if (wantsOn || wantsOff) {
          s.flipped = true;
          suppressClickRef.current = true;
          if (suppressTimerRef.current !== null) {
            window.clearTimeout(suppressTimerRef.current);
          }
          suppressTimerRef.current = window.setTimeout(() => {
            suppressClickRef.current = false;
            suppressTimerRef.current = null;
          }, 120);
          triggerFlip();
        }
      }}
      onPointerUp={(e) => {
        if (swipeRef.current?.pointerId === e.pointerId) {
          swipeRef.current = null;
        }
        setPressed(false);
      }}
      onPointerCancel={() => {
        swipeRef.current = null;
        setPressed(false);
      }}
      onPointerLeave={() => {
        setPressed(false);
      }}
      onClick={() => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        triggerFlip();
      }}
      className={cn(
        "size-[44px] -my-[10px] shrink-0 flex items-center justify-center rounded-full touch-pan-y focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50 disabled:cursor-not-allowed",
        className
      )}
    >
      {/* The thumb is a normal FLEX CHILD of the track, not an
          absolutely-positioned + translated overlay (containment-by-construction). */}
      <span
        ref={trackRef}
        className={cn(
          "w-[40px] h-[24px] rounded-full transition-colors duration-200 flex items-center px-[4px]",
          checked
            ? "bg-primary justify-end"
            : // The off track's edge is the switch's boundary: 3:1 against
              // the white card in light (muted-foreground/80), while the
              // dark track already clears it with its own hairline.
              "bg-muted border border-muted-foreground/80 dark:border-border justify-start"
        )}
      >
        {/* On, the track is the text colour (DS10 call 1: a switch is
            chrome, and chrome is neutral) and the knob the colour that
            reads on it, white in light and the page in dark. Off, the
            knob is white on the muted track in both themes. */}
        <span
          ref={knobRef}
          data-pressed={pressed ? "true" : undefined}
          className={cn(
            "size-[16px] rounded-full toggle-knob-glass",
            checked
              ? "bg-primary-foreground"
              : // eslint-disable-next-line no-restricted-syntax -- the off knob is white in BOTH themes; the muted track carries the theme.
                "bg-white"
          )}
        />
      </span>
    </button>
  );
}
