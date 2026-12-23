/**
 * The web's one audio context, for a coach's recorded clips
 * (`coachPlayer.ts`). A browser lets a page make sound only once a tap has
 * asked for it, so `unlockWebAudio` runs in the tap's own handler, before
 * anything awaits. The iPhone app plays its clips natively and must never
 * open one: a context in the web view takes over the phone's audio session.
 */
import { isNativePlatform } from "./platform";

let context: AudioContext | null = null;

export function unlockWebAudio(): void {
  if (isNativePlatform() || typeof AudioContext === "undefined") return;
  context ??= new AudioContext();
  void context.resume().catch(() => {});
}

/** The context, while it can be heard. Null before a tap has opened it, and
 *  while something has taken the sound away (a phone call, in Safari), when
 *  it is asked to start again for the next line. */
export function webAudio(): AudioContext | null {
  if (!context || context.state === "running") return context;
  void context.resume().catch(() => {});
  return null;
}

/** The context, given a moment to start: a line asked for in the same tap
 *  that opened the sound comes before the browser has started it. */
export async function webAudioSoon(): Promise<AudioContext | null> {
  const ready = webAudio();
  if (ready || !context) return ready;
  await Promise.race([
    context.resume().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 300)),
  ]);
  return webAudio();
}

/** Test-only. */
export function resetWebAudioForTests(): void {
  context = null;
}
