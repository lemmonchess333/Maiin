import { useSyncExternalStore } from "react";

/**
 * Whether the screen the app opened on has its content, for reads that
 * nothing on it is waiting for.
 *
 * Firestore answers from the phone's copy one question at a time, in the
 * order they are asked. The streak and the badges read half a year of
 * training and food for a flame and a sheet nobody has opened yet, and asked
 * alongside Home's own reads they held its card back. They wait here for
 * Home to say it has drawn (`firstScreenReady`), or for `FIRST_SCREEN_WAIT_MS`.
 *
 * Nothing waits unless the launch asked for it (`holdForFirstScreen`), and
 * it is asked once, at the launch: a later screen, a test, or a launch on
 * any other page reads at once.
 */
const FIRST_SCREEN_WAIT_MS = 3000;

let held = false;
let cap: ReturnType<typeof setTimeout> | undefined;
const waiting = new Set<() => void>();

/** The launch opens on Home with an account: background reads wait for it. */
export function holdForFirstScreen(): void {
  held = true;
}

/** Home has its content. Safe to call again. */
export function firstScreenReady(): void {
  if (!held) return;
  held = false;
  clearTimeout(cap);
  cap = undefined;
  for (const notify of [...waiting]) notify();
}

function subscribe(notify: () => void): () => void {
  waiting.add(notify);
  // Counted from the first reader to wait, which is the signed-in app
  // mounting: Home that never fills, or one left at once, holds nothing for
  // longer than this.
  if (held) cap ??= setTimeout(firstScreenReady, FIRST_SCREEN_WAIT_MS);
  return () => waiting.delete(notify);
}

const isReady = () => !held;

/** False only while a launch on Home is still filling its first screen. */
export function useFirstScreenReady(): boolean {
  return useSyncExternalStore(subscribe, isReady, isReady);
}
