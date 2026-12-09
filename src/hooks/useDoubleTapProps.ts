import { useRef, type MouseEvent, type PointerEvent } from "react";

const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;
const TAP_SLOP_PX = 12;
const TOUCH_DEDUP_MS = 450;

/**
 * Returns true when a tap/click originated inside an interactive control
 * (button, link, form field) so card-level double-tap Props never interferes
 * with rapid button taps, links, or text selection inside inputs.
 */
export function isInteractiveDoubleTapTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest("button, a, input, textarea, select, [role='button']")
  );
}

/**
 * Cross-platform double-tap props handler for social cards.
 *
 * iOS Safari / Capacitor WKWebView does not reliably synthesize `dblclick` on
 * non-interactive containers (`<div>` / `<article>`), especially with
 * `touch-action: manipulation`. Detecting touch double-taps from primary
 * `pointerdown` → `pointerup` pairs while keeping `onDoubleClick` for
 * mouse/trackpad — deduplicated by `TOUCH_DEDUP_MS` — gives identical tactile
 * feedback on iOS, Android, and desktop.
 */
export function useDoubleTapProps(onDoubleTap: () => void) {
  const downRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lastTouchFireRef = useRef(0);

  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "touch" || !e.isPrimary) return;
      if (isInteractiveDoubleTapTarget(e.target)) {
        downRef.current = null;
        return;
      }
      downRef.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
    },
    onPointerCancel: () => {
      downRef.current = null;
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const down = downRef.current;
      downRef.current = null;
      if (!down || e.pointerType !== "touch" || e.pointerId !== down.pointerId) return;
      if (isInteractiveDoubleTapTarget(e.target)) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_SLOP_PX) return;
      const now = Date.now();
      const prev = lastTapRef.current;
      if (
        prev &&
        now - prev.time <= DOUBLE_TAP_MS &&
        Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= DOUBLE_TAP_PX
      ) {
        lastTapRef.current = null;
        lastTouchFireRef.current = now;
        onDoubleTap();
      } else {
        lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
      }
    },
    onDoubleClick: (e: MouseEvent<HTMLElement>) => {
      if (Date.now() - lastTouchFireRef.current < TOUCH_DEDUP_MS) return;
      if (isInteractiveDoubleTapTarget(e.target)) return;
      onDoubleTap();
    },
  };
}
