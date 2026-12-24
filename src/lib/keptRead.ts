/**
 * A read made once, by a page that stays mounted behind the other tabs.
 *
 * Layout keeps the five tabs mounted, and React runs a page's effects again
 * each time it comes back, so a one-shot read was made again on every look
 * round the tabs, for the answer still on the screen. `keptRead` says when
 * that answer will do: the same question, asked a few minutes ago at most.
 */

/** As long as a stream outlives its last reader (`STREAM_LINGER_MS`). */
export const KEPT_READ_MS = 300_000;

export interface KeptRead {
  /** What was asked: everything that would change the answer, whatever this
   *  phone saved since included. */
  asked: readonly unknown[];
  /** When the answer came. */
  at: number;
}

export function sameQuestion(
  kept: KeptRead | null,
  asked: readonly unknown[]
): boolean {
  return (
    kept !== null &&
    kept.asked.length === asked.length &&
    kept.asked.every((value, i) => Object.is(value, asked[i]))
  );
}

/** Whether the answer on the screen still stands. */
export function keptRead(
  kept: KeptRead | null,
  asked: readonly unknown[]
): boolean {
  if (!kept || !sameQuestion(kept, asked)) return false;
  const age = Date.now() - kept.at;
  // A clock put back is no reason to keep an old answer.
  return age >= 0 && age < KEPT_READ_MS;
}
