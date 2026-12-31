import { useRef, useState, type PointerEvent } from "react";
import { haptic } from "@/lib/haptic";

/** A finger has to move this far across before it is choosing: a scroll
 *  that starts on the drawing is not. */
const SLIDE_START_PX = 5;
/** Ticks closer together than this run into one buzz. */
const HAPTIC_COOLDOWN_MS = 60;

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));

/**
 * Choosing one of a row of things by a tap or a finger along it: a lift's
 * sessions on their line, the weeks of a training grid. A tick is felt at
 * each one crossed, and what the finger leaves on stays chosen (§14bb).
 * A touch that turns out to be a scroll chooses nothing.
 *
 * Spread `surface` on the drawing, which also needs `touch-pan-y` and
 * `data-no-page-swipe`. It is the pointer's way in only: give the same
 * choice to a keyboard and a screen reader as well.
 */
export function useSlideChoice({
  count,
  chosen,
  onChoose,
  left = 0,
  right = 0,
  cells = false,
}: {
  count: number;
  chosen: number;
  onChoose: (index: number) => void;
  /** The drawing's own margins, in px. */
  left?: number;
  right?: number;
  /** Each thing is a cell of the width, not a point with the first and the
   *  last at its two ends. */
  cells?: boolean;
}) {
  /** Where the finger is across the drawing, while it is choosing. */
  const [finger, setFinger] = useState<number | null>(null);
  const touch = useRef<{ id: number; x: number; sliding: boolean } | null>(
    null
  );
  const last = useRef<number | null>(null);
  const lastHapticAt = useRef(0);

  const choose = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const across = clamp(e.clientX - box.left, left, box.width - right);
    const share = (across - left) / Math.max(1, box.width - left - right);
    const index = cells
      ? Math.min(count - 1, Math.floor(share * count))
      : Math.round(share * (count - 1));
    setFinger(across);
    if (index === last.current) return;
    last.current = index;
    const now = Date.now();
    if (now - lastHapticAt.current >= HAPTIC_COOLDOWN_MS) {
      lastHapticAt.current = now;
      haptic("select");
    }
    onChoose(index);
  };
  const letGo = () => {
    touch.current = null;
    last.current = null;
    setFinger(null);
  };

  const surface = {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (!e.isPrimary || e.button > 0) return;
      touch.current = { id: e.pointerId, x: e.clientX, sliding: false };
      last.current = chosen;
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      const t = touch.current;
      if (!t || t.id !== e.pointerId) return;
      if (!t.sliding) {
        if (Math.abs(e.clientX - t.x) < SLIDE_START_PX) return;
        t.sliding = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
      choose(e);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const t = touch.current;
      if (!t || t.id !== e.pointerId) return;
      // A tap chooses the nearest.
      if (!t.sliding) choose(e);
      letGo();
    },
    // A scroll took the touch over: what was chosen stands.
    onPointerCancel: letGo,
  };
  return { finger, surface };
}
