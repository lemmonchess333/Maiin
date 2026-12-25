/**
 * What the shared Firestore stream pools have in common: how long one is
 * kept after its last reader leaves, and when every one of them must go.
 *
 * A stream used to close the moment its screen did, so a tab opened again
 * two seconds later read everything again: Food's wheel emptied and drew
 * itself in, Progress showed its placeholders, and the numbers a person had
 * just been looking at were gone and back. Now it stays open for a few
 * minutes, live, and the next screen that asks is answered at once.
 *
 * Two rules every pool keeps, since some readers (the launch's warm reads,
 * the daily snapshot) stay on a stream all session
 * (`sharedReadsForEveryReader.test.tsx`):
 *  - a read that failed is asked again by the next reader to join, whoever
 *    has been on it since; it never waits for the last one to leave, and it
 *    is loading from then on, not failed (`useSharedRead`);
 *  - a refresh one reader asks for is loading for that reader alone.
 */
const resetters = new Set<() => void>();

/** How long a stream outlives its last reader: a look round the other tabs
 *  and back. The listener is live all that time, so what a returning
 *  screen shows is current, not remembered. */
export const STREAM_LINGER_MS = 300_000;

/** Food opens a stream for each week a person looks back at. Only the most
 *  recent few are worth holding open. */
export const STREAM_LINGER_MAX = 12;

interface Lingering {
  uid: string;
  timer: ReturnType<typeof setTimeout>;
  close: (forced: boolean) => void;
}

/** Whose streams may be open: the account last announced, null when signed
 *  out, undefined until anyone has been. */
let owner: string | null | undefined;

/** The account has been left: nothing is to be opened, or kept, for it. */
export function isDepartedAccount(uid: string): boolean {
  return owner !== undefined && owner !== uid;
}

/** Oldest first, as a Map keeps them. */
const lingering = new Map<object, Lingering>();

function closeNow(stream: object, forced: boolean) {
  const held = lingering.get(stream);
  if (!held) return;
  clearTimeout(held.timer);
  lingering.delete(stream);
  held.close(forced);
}

/** The last reader has left: `close` runs in a few minutes, unless a reader
 *  comes back first (`keepStream`). `forced` says it may not ask for longer.
 *  Never for a stream whose read failed: close that one at once, so the
 *  next screen asks again. */
export function lingerStream(
  stream: object,
  uid: string,
  close: (forced: boolean) => void
) {
  keepStream(stream);
  // A screen of the account just left, going after the sweep that closed the
  // rest, or a stream one of those was holding.
  if (isDepartedAccount(uid)) {
    close(true);
    return;
  }
  lingering.set(stream, {
    uid,
    timer: setTimeout(() => closeNow(stream, false), STREAM_LINGER_MS),
    close,
  });
  for (const oldest of lingering.keys()) {
    if (lingering.size <= STREAM_LINGER_MAX) break;
    closeNow(oldest, true);
  }
}

/** A reader is back, so the stream stays. True when it had been waiting. */
export function keepStream(stream: object): boolean {
  const held = lingering.get(stream);
  if (!held) return false;
  clearTimeout(held.timer);
  return lingering.delete(stream);
}

/** Signed out, or another account: nothing read for anyone else stays open.
 *  Called as the account changes, before a screen draws the new one. */
export function dropLingeringStreams(exceptUid: string | null) {
  owner = exceptUid;
  for (const [stream, held] of [...lingering])
    if (held.uid !== exceptUid) closeNow(stream, true);
}

/**
 * A failed snapshot as one still loading, for a read being asked again: one
 * object for each, so nothing is drawn twice for it. Any other snapshot is
 * handed back as it is.
 */
export function onceEach<S extends object>(
  failed: (snapshot: S) => boolean,
  asLoading: (snapshot: S) => S
): (snapshot: S) => S {
  const made = new WeakMap<S, S>();
  return (snapshot) => {
    if (!failed(snapshot)) return snapshot;
    let loading = made.get(snapshot);
    if (!loading) made.set(snapshot, (loading = asLoading(snapshot)));
    return loading;
  };
}

export function registerSharedStreamReset(reset: () => void): void {
  resetters.add(reset);
}

/** Every pool emptied at once, readers or not: test teardown
 *  (`resetFirestore`), for a hook an earlier test never unmounted. */
export function resetSharedStreams(): void {
  for (const stream of [...lingering.keys()]) closeNow(stream, true);
  for (const reset of resetters) reset();
  owner = undefined;
}
