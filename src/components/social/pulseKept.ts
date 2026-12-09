/** The count the pulse line last read, with the account and day it was
 *  read for. Kept while the app stays open, so a return to the Feed has a
 *  figure to draw before its new listener answers (`PulseLine`). */
let lastRead: { key: string; sessions: number } | null = null;

/** Keeps `sessions` as the last count read for `key`, an account's day. */
export function keepPulse(key: string, sessions: number): void {
  lastRead = { key, sessions };
}

/** The last count read for `key`, or null when none was. */
export function keptPulse(key: string): number | null {
  return lastRead?.key === key ? lastRead.sessions : null;
}

/** Forgets the count: for tests, which share the module. */
export function __resetKeptPulseForTests(): void {
  lastRead = null;
}
