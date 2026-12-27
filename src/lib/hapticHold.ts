/**
 * A buzz that swells while a button is held, and stops the moment it is
 * let go: the feel of pressing down on something that gives at the end.
 * Hold to finish a run uses it; the caller plays the knock at the end
 * itself (`haptic("heavy")`).
 *
 * It needs Tropos's plugin (`troposHapticsPlugin.ts`), so it is iPhone
 * only. Elsewhere `swells` is false and the caller marks the hold its own
 * way, with taps along it.
 *
 * Kept apart from `haptic.ts`, which some two hundred test suites replace
 * with a mock of `haptic` alone.
 */
import { hapticsLevel } from "./hapticsPreference";
import { markTroposHapticsMissing, troposHaptics } from "./troposHapticsPlugin";

export interface HapticHold {
  /** Whether the phone is playing the swell. */
  swells: boolean;
  /** Stop it. Safe to call more than once. */
  stop: () => void;
}

export function startHapticHold(durationMs: number): HapticHold {
  const plugin = hapticsLevel() === "all" ? troposHaptics() : null;
  if (!plugin) return { swells: false, stop: () => {} };
  let stopped = false;
  plugin
    .startHold({ duration: Math.max(0.1, durationMs / 1000) })
    .catch(() => markTroposHapticsMissing());
  return {
    swells: true,
    stop: () => {
      if (stopped) return;
      stopped = true;
      plugin.stopHold().catch(() => {});
    },
  };
}
