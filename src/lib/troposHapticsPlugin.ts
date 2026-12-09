/**
 * Tropos's own haptics on iPhone: `ios/App/App/TroposHapticsPlugin.swift`.
 *
 * It keeps one Core Haptics engine running, so a shape starts at once
 * (Capacitor's `vibrate` started a new engine for every buzz), plays the
 * shapes in `hapticPatterns.ts` as written, and swells a buzz for as long
 * as a button is held. `haptic.ts` and `hapticHold.ts` are its callers.
 *
 * A build without the plugin answers every call with "not implemented";
 * the first such answer is remembered and the callers go back to
 * Capacitor's plugin, as before it existed.
 */
import { registerPlugin } from "@capacitor/core";
import { isNativePlatform } from "./platform";
import type { HapticShape } from "./hapticPatterns";

export interface TroposHapticsPlugin {
  impact(options: {
    style: "light" | "medium" | "heavy" | "soft" | "rigid";
  }): Promise<void>;
  selection(): Promise<void>;
  notification(options: {
    type: "success" | "warning" | "error";
  }): Promise<void>;
  play(options: HapticShape): Promise<void>;
  /** A buzz that swells over `duration` seconds, until `stopHold`. */
  startHold(options: { duration: number }): Promise<void>;
  stopHold(): Promise<void>;
}

let registered: TroposHapticsPlugin | null = null;
let missing = false;

/** The plugin, in the iPhone app; null on the web and once a call has
 *  found it missing. */
export function troposHaptics(): TroposHapticsPlugin | null {
  if (missing || !isNativePlatform()) return null;
  registered ??= registerPlugin<TroposHapticsPlugin>("TroposHaptics");
  return registered;
}

/** A call was refused: this build has no plugin. */
export function markTroposHapticsMissing(): void {
  missing = true;
}
