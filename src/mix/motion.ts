/** Mockup only: one clock for the moving pictures, so each frame is exact. */
import { useSyncExternalStore } from "react";
let now = -1;
const subs = new Set<() => void>();
(window as unknown as { setT: (ms: number) => void }).setT = (ms) => {
  now = ms;
  subs.forEach((f) => f());
};
/** Milliseconds into the picture; -1 when it is a still. */
export const useT = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => now
  );
/** The owner's spring: stiffness 450, damping 32. */
export function spring(ms: number) {
  if (ms <= 0) return 0;
  const t = ms / 1000,
    k = 450,
    c = 32,
    a = c / 2,
    w = Math.sqrt(k - a * a);
  return 1 - Math.exp(-a * t) * (Math.cos(w * t) + (a / w) * Math.sin(w * t));
}
export const ease = (ms: number, over: number) => {
  const x = Math.min(1, Math.max(0, ms / over));
  return 1 - (1 - x) ** 3;
};
/** Down to 0.95 under the finger, and back as it lifts. */
export const press = (t: number, down: number, up: number) => (t < down ? 0 : t < up ? ease(t - down, 90) : 1 - ease(t - up, 140));
/** ?tall=1 lets the page run its whole length, for the large-text pictures. */
export const TALL = new URLSearchParams(location.search).has("tall");
