/**
 * Tropos's native iOS run voice cues (`ios/App/App/TroposRunAudioPlugin.swift`).
 *
 * Uses AVAudioSession (.playback + .voicePrompt + .duckOthers) so cues keep
 * coming when the phone screen is locked and cleanly duck / restore background
 * music or podcasts. `playClips` plays a coach's recordings (coachPlayer.ts)
 * and `speak` the phone's own voice, in one queue.
 *
 * A build without the plugin answers every call with "not implemented"; the
 * first refusal is cached so callers fall back seamlessly to Web Speech.
 */
import { registerPlugin } from "@capacitor/core";
import { isNativePlatform } from "./platform";

export interface TroposRunAudioPlugin {
  prime(): Promise<{ ok: boolean }>;
  speak(options: {
    text: string;
    rate?: number;
    lang?: string;
    interrupt?: boolean;
  }): Promise<{ spoken: boolean }>;
  /** Plays parts of one sound file in the app's web assets, in order:
   *  `clips` is flat pairs of byte offset and length. False when nothing
   *  was played, so the caller speaks the line instead. */
  playClips(options: {
    file: string;
    clips: number[];
    interrupt?: boolean;
  }): Promise<{ played: boolean }>;
  stop(): Promise<{ ok: boolean }>;
}

let registered: TroposRunAudioPlugin | null = null;
let missing = false;

/** The native run audio plugin on iOS; null on web or older native builds. */
export function troposRunAudio(): TroposRunAudioPlugin | null {
  if (missing || !isNativePlatform()) return null;
  registered ??= registerPlugin<TroposRunAudioPlugin>("TroposRunAudio");
  return registered;
}

/** Remember that this build lacks the native plugin so callers skip retries. */
export function markTroposRunAudioMissing(): void {
  missing = true;
}

/** Test-only reset for the cached plugin state. */
export function resetTroposRunAudioForTests(): void {
  registered = null;
  missing = false;
}
