/**
 * Home's calorie wheel becoming Food's (owner, 26 December 2026,
 * DESIGN_DECISIONS §14bd): "Log food" on Home leaves where its wheel stood,
 * and Food's grows from there. Both draw one dial, so the arc and the
 * figure are the same all the way.
 *
 * Only from that tap, and only while it is one thing moving: today, with a
 * target, the same calories on both, and Food's wheel on the screen within a
 * second. Anything else opens as it always did, and nothing waits for it.
 */
import { useSyncExternalStore } from "react";
import { cssEase, DURATION_SLOW, EASE_DRAWER } from "@/lib/motion";

export interface RingFigures {
  consumed: number;
  target: number;
}

interface Handoff extends RingFigures {
  left: number;
  top: number;
  width: number;
  at: number;
}

/** How long Food may take to open and still be the same movement. */
export const HANDOFF_MS = 1000;

let handed: Handoff | null = null;
const listeners = new Set<() => void>();

const waiting = () =>
  handed && performance.now() - handed.at < HANDOFF_MS ? handed : null;

function set(next: Handoff | null) {
  handed = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Home's wheel, as the tap that leaves it lands. */
export function handOffRing(
  wheel: Element | null | undefined,
  { consumed, target }: RingFigures
): void {
  const box = wheel?.getBoundingClientRect();
  if (
    !box?.width ||
    target <= 0 ||
    box.bottom <= 0 ||
    box.top >= window.innerHeight
  ) {
    set(null);
    return;
  }
  set({
    consumed,
    target,
    left: box.left,
    top: box.top,
    width: box.width,
    at: performance.now(),
  });
}

/** A wheel is on its way: Food's is drawn at its figures, not from zero.
 *  Food's tab stays mounted behind Home, so it is told rather than asked. */
export function useRingHandedOff(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => waiting() !== null,
    () => false
  );
}

/** Grow `wheel` from where Home's stood. Taken once: a second visit opens
 *  as usual. */
export function growFromHome(
  wheel: HTMLElement | null | undefined,
  { consumed, target }: RingFigures
): void {
  const from = waiting();
  if (handed) set(null);
  if (!from || !wheel?.animate) return;
  if (from.consumed !== consumed || from.target !== target) return;
  const to = wheel.getBoundingClientRect();
  if (!to.width || to.bottom <= 0 || to.top >= window.innerHeight) return;
  const timing = {
    duration: DURATION_SLOW * 1000,
    easing: cssEase(EASE_DRAWER),
  };
  wheel.animate(
    [
      {
        transformOrigin: "0 0",
        zIndex: 20,
        transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`,
      },
      { transformOrigin: "0 0", zIndex: 20, transform: "none" },
    ],
    timing
  );
  // Food's finer marks are not on Home's dial, so they come in as it grows.
  wheel
    .querySelector("[data-dial-ticks]")
    ?.animate([{ opacity: 0 }, { opacity: 1 }], timing);
}
