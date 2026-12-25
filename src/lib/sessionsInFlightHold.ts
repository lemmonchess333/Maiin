/**
 * Leaves Home's and Train's reading of the sessions under way
 * (`useSessionsInFlight`) as it was while a workout covers them.
 *
 * The workout screen saves its draft on every set and a moment after every
 * figure typed, and each save drew the whole of Train again under a screen
 * that hides it. Nobody can see the draft offered back until the workout
 * closes, so its readers wait, and read again as it does.
 *
 * Module state rather than React state: the readers sit under the workout
 * screen and in the kept-alive tabs, none of them its parent alone.
 */
const holds = new Set<symbol>();
/** What was last said of each account. */
const last = new Map<string, string>();
const listeners = new Set<() => void>();
/** Part of every answer, so what was read before or during a workout is
 *  never taken for what it left behind. */
let releases = 0;

/** Call the returned function as the workout screen goes; a second call
 *  does nothing. */
export function holdSessionsInFlight(): () => void {
  const token = Symbol("workout-screen");
  holds.add(token);
  return () => {
    if (!holds.delete(token) || holds.size > 0) return;
    releases += 1;
    listeners.forEach((listener) => listener());
  };
}

/** Told when the last workout screen goes. */
export function subscribeHold(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** What `read` says of the account's stored sessions, or, while a workout is
 *  up, what it last said before. */
export function whileHeld(uid: string, read: () => string): string {
  const before = holds.size > 0 ? last.get(uid) : undefined;
  if (before !== undefined) return before;
  const now = `${releases}\n${read()}`;
  last.set(uid, now);
  return now;
}
