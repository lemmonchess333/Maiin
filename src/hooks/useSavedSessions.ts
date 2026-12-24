import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import { onSnapshot } from "firebase/firestore";
import { logger } from "@/lib/logger";
import { subscribeQueuedWrites, queuedWritesVersion } from "@/lib/offlineQueue";
import {
  hasQueuedCreate,
  hasQueuedWrites,
  sessionQueries,
  uniqueSessionDocs,
  type SavedSessionSource,
} from "@/lib/savedSessions";
import {
  CACHED_ANSWER_WAIT_MS,
  answerIsFinal,
  isDepartedAccount,
  keepStream,
  lingerStream,
  registerSharedStreamReset,
} from "@/lib/sharedStreamRegistry";

interface StreamSnapshot<T> {
  items: T[];
  answered: boolean;
  failed: boolean;
  authoritative: boolean;
  /** The answer is the one to draw totals from (`SavedSessionsResult`). */
  settled: boolean;
}

const PENDING_SNAPSHOT: StreamSnapshot<never> = {
  items: [],
  answered: false,
  failed: false,
  authoritative: false,
  settled: false,
};

interface GenericWindow {
  all?: true;
  since?: string;
  until?: string;
  cap?: number;
  latest?: number;
  before?: string;
}

/** The most documents each of a window's queries can return, or null. */
function windowLimit(windowRaw: unknown): number | null {
  const window = windowRaw as GenericWindow;
  return window.latest ?? window.cap ?? null;
}

/**
 * Whether an active host stream's window is guaranteed to contain every
 * document required by a narrower requested window.
 *
 * A window with a limit (the newest N, a capped `since`) holds everything
 * from its first day on for as long as it is not full. `reachesBack` is that:
 * the caller's word that the host's limit has cut nothing off. A reader
 * borrows such a stream before it answers, and is given a read of its own if
 * the answer comes back full (`releaseUncovered`). A `before`-bounded
 * stream hosts nobody.
 */
function windowCovers(
  hostRaw: unknown,
  reqRaw: unknown,
  reachesBack: boolean
): boolean {
  const host = hostRaw as GenericWindow;
  const req = reqRaw as GenericWindow;
  if (host.all === true) return true;
  if (typeof host.since === "string" && (host.cap == null || reachesBack)) {
    if (typeof req.since === "string" && req.since >= host.since) {
      if (host.until == null) return true;
      if (typeof req.until === "string" && req.until <= host.until) return true;
    }
  }
  if (typeof host.latest === "number" && host.before == null) {
    if (
      typeof req.latest === "number" &&
      req.before == null &&
      req.latest <= host.latest
    ) {
      return true;
    }
    if (reachesBack && typeof req.since === "string") return true;
  }
  return false;
}

function projectWindow<T, W>(
  source: SavedSessionSource<T, W>,
  items: T[],
  window: W
): T[] {
  const filtered = items.filter((item) => source.inWindow(item, window));
  const w = window as GenericWindow;
  if (typeof w.latest === "number") return filtered.slice(0, w.latest);
  if (typeof w.cap === "number") return filtered.slice(0, w.cap);
  return filtered;
}

interface DirectSubscriber {
  notify: () => void;
}

interface BorrowedSubscriber {
  notify: () => void;
  /** Whether `stream`, as it now stands, still holds this reader's window. */
  coveredBy: (stream: SharedStream) => boolean;
  /** Read for itself, starting from what the lost stream last held. */
  rebind: (held: StreamSnapshot<unknown>) => void;
}

interface SharedStream<T = unknown, W = unknown> {
  key: string;
  collection: string;
  source: SavedSessionSource<T, W>;
  uid: string;
  window: W;
  gen: number;
  /** A query came back with as many documents as its limit allows, so there
   *  may be older ones it left out. */
  full: boolean;
  snapshot: StreamSnapshot<T>;
  directListeners: Set<DirectSubscriber>;
  borrowedListeners: Set<BorrowedSubscriber>;
  unsubscribes: (() => void)[];
}

const sharedStreams = new Map<string, SharedStream>();

registerSharedStreamReset(() => {
  for (const stream of sharedStreams.values()) {
    detachStream(stream);
    stream.directListeners.clear();
    stream.borrowedListeners.clear();
  }
  sharedStreams.clear();
});

/** Diagnostic/test helper: count of live shared session streams currently open. */
export function activeSharedSessionStreamCount(): number {
  return sharedStreams.size;
}

function streamKey(collection: string, uid: string, windowKey: string): string {
  return `${collection}:${uid}:${windowKey}`;
}

function emitStream(stream: SharedStream) {
  for (const sub of stream.directListeners) sub.notify();
  for (const sub of stream.borrowedListeners) sub.notify();
}

function detachStream(stream: SharedStream) {
  stream.gen += 1;
  for (const unsub of stream.unsubscribes) unsub();
  stream.unsubscribes = [];
}

function attachStream<T, W>(
  stream: SharedStream<T, W>,
  preserveItems: boolean
) {
  detachStream(stream);
  const myGen = stream.gen;
  if (preserveItems) {
    stream.snapshot = {
      items: stream.snapshot.items,
      answered: false,
      failed: false,
      authoritative: false,
      // What was on screen as the answer stays on screen while it is asked
      // again.
      settled: stream.snapshot.settled,
    };
    emitStream(stream as SharedStream);
  }

  const queries = sessionQueries(stream.source, stream.uid, stream.window);
  const limit = windowLimit(stream.window);
  const answers: Array<{
    docs: { id: string; data: () => Record<string, unknown> }[];
    authoritative: boolean;
    final: boolean;
  } | null> = queries.map(() => null);
  let readFailed = false;
  let wasAnswered = false;
  let wait: ReturnType<typeof setTimeout> | undefined;

  stream.unsubscribes = queries.map((q, index) =>
    onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        if (stream.gen !== myGen || readFailed) return;
        answers[index] = {
          docs: snap.docs,
          authoritative:
            !snap.metadata?.fromCache && !snap.metadata?.hasPendingWrites,
          final: answerIsFinal(snap.metadata?.fromCache),
        };
        // A partial answer cannot prove that a day has no run. Wait for
        // both event-day and legacy completion-time reads before exposing
        // the set to any completion or coaching writer.
        if (answers.some((answer) => answer === null)) return;
        const complete = answers as NonNullable<(typeof answers)[number]>[];
        // The server agreeing with the cache changes no document: keep the
        // rows as they are, so nothing drawn from them is worked out again.
        const unchanged = wasAnswered && snap.docChanges?.().length === 0;
        wasAnswered = true;
        const held = stream.snapshot;
        const items = unchanged
          ? held.items
          : stream.source
              .parseDocs(
                uniqueSessionDocs(complete.map((answer) => answer.docs))
              )
              .filter((item) => stream.source.inWindow(item, stream.window));
        // Once full, never lent again: a reader sent to a stream of its own
        // stays on it.
        stream.full ||=
          limit !== null &&
          complete.some((answer) => answer.docs.length >= limit);
        const settled =
          stream.snapshot.settled || complete.every((answer) => answer.final);
        if (settled) clearTimeout(wait);
        else
          wait ??= setTimeout(() => {
            if (stream.gen !== myGen) return;
            stream.snapshot = { ...stream.snapshot, settled: true };
            emitStream(stream as SharedStream);
          }, CACHED_ANSWER_WAIT_MS);
        stream.snapshot = {
          items,
          answered: true,
          failed: false,
          authoritative: complete.every((answer) => answer.authoritative),
          settled,
        };
        if (stream.full) releaseUncovered(stream as SharedStream);
        emitStream(stream as SharedStream);
      },
      (error) => {
        // A failed read must settle to a retryable state, not load forever.
        // Settling to an empty list alone made failure look like "none", and
        // History's auto-hide read that as "this user doesn't run" and
        // removed the section; `failed` tells the two apart. Same-account
        // rows already shown stay; another account's never do.
        if (stream.gen !== myGen) return;
        readFailed = true;
        clearTimeout(wait);
        const held = stream.snapshot;
        stream.snapshot = {
          items: held.items,
          answered: true,
          failed: true,
          authoritative: false,
          settled: true,
        };
        // A failed stream covers nobody (`findCoveringStream`), so a borrower
        // left on it would find no stream at all and load for good.
        releaseBorrowers(stream as SharedStream, held);
        emitStream(stream as SharedStream);
        logger.error(
          `[useSavedSessions] Failed to load ${stream.source.collection}`,
          error
        );
      }
    )
  );
  stream.unsubscribes.push(() => clearTimeout(wait));
}

function findCoveringStream<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string,
  window: W,
  exactKey: string
): SharedStream<T, W> | null {
  const exact = sharedStreams.get(exactKey) as SharedStream<T, W> | undefined;
  if (exact) return exact;
  for (const candidate of sharedStreams.values()) {
    if (
      candidate.collection === source.collection &&
      candidate.uid === uid &&
      // Attached, with a reader of its own or not: one a screen left a
      // minute ago is still live and still answers a narrower question.
      candidate.unsubscribes.length > 0 &&
      !candidate.snapshot.failed &&
      windowCovers(candidate.window, window, !candidate.full)
    ) {
      return candidate as SharedStream<T, W>;
    }
  }
  return null;
}

/** The last direct reader has left. */
function release(stream: SharedStream) {
  if (
    stream.directListeners.size > 0 ||
    sharedStreams.get(stream.key) !== stream
  )
    return;
  if (stream.snapshot.failed) {
    teardownIfUnused(stream);
    return;
  }
  lingerStream(stream, stream.uid, (forced) => {
    // Narrower readers are still on it: closing would put them back to
    // loading to ask for rows they are already showing.
    if (!forced && stream.borrowedListeners.size > 0) release(stream);
    else teardownIfUnused(stream);
  });
}

/** Moves everyone borrowing `stream` to a read of their own. */
function releaseBorrowers(stream: SharedStream, held: StreamSnapshot<unknown>) {
  const borrowers = [...stream.borrowedListeners];
  stream.borrowedListeners.clear();
  // The account has gone, and these screens are going: asking again for its
  // rows would only be refused.
  if (isDepartedAccount(stream.uid)) return;
  for (const borrower of borrowers) {
    borrower.rebind(held);
    borrower.notify();
  }
}

/** A stream whose limit has now cut something off: readers it no longer
 *  answers for move to a read of their own, keeping what they had. */
function releaseUncovered(stream: SharedStream) {
  for (const borrower of [...stream.borrowedListeners]) {
    if (borrower.coveredBy(stream)) continue;
    stream.borrowedListeners.delete(borrower);
    borrower.rebind(stream.snapshot);
    borrower.notify();
  }
}

function teardownIfUnused(stream: SharedStream) {
  if (stream.directListeners.size > 0) return;
  detachStream(stream);
  if (sharedStreams.get(stream.key) === stream) {
    sharedStreams.delete(stream.key);
  }
  releaseBorrowers(stream, stream.snapshot);
}

function subscribeSessionStream<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string,
  window: W,
  windowKey: string,
  notify: () => void
): () => void {
  const exactKey = streamKey(source.collection, uid, windowKey);
  let disposed = false;
  let boundStream: SharedStream<T, W> | null = null;
  let boundMode: "direct" | "borrowed" | null = null;

  const directSub: DirectSubscriber = { notify };
  const borrowedSub: BorrowedSubscriber = {
    notify,
    coveredBy: (stream) => windowCovers(stream.window, window, !stream.full),
    rebind: (held) => {
      if (disposed) return;
      boundStream = null;
      boundMode = null;
      bind(held as StreamSnapshot<T>);
    },
  };

  function bind(held?: StreamSnapshot<T>) {
    const existing = findCoveringStream(source, uid, window, exactKey);
    if (existing && existing.key !== exactKey) {
      boundStream = existing;
      boundMode = "borrowed";
      existing.borrowedListeners.add(borrowedSub);
      return;
    }
    let stream = sharedStreams.get(exactKey) as SharedStream<T, W> | undefined;
    if (!stream) {
      stream = {
        key: exactKey,
        collection: source.collection,
        source,
        uid,
        window,
        gen: 0,
        full: false,
        snapshot: held
          ? {
              ...PENDING_SNAPSHOT,
              items: projectWindow(source, held.items, window),
              // As in `attachStream`: a total drawn from these rows stays.
              settled: held.settled,
            }
          : (PENDING_SNAPSHOT as StreamSnapshot<T>),
        directListeners: new Set(),
        borrowedListeners: new Set(),
        unsubscribes: [],
      };
      sharedStreams.set(exactKey, stream as SharedStream);
    }
    boundStream = stream;
    boundMode = "direct";
    const returning = keepStream(stream);
    stream.directListeners.add(directSub);
    // One that failed while no screen was on it is asked again.
    if (
      stream.unsubscribes.length === 0 ||
      (returning && stream.snapshot.failed)
    ) {
      attachStream(stream, false);
    }
  }

  bind();

  return () => {
    disposed = true;
    if (!boundStream) return;
    if (boundMode === "borrowed") {
      boundStream.borrowedListeners.delete(borrowedSub);
    } else if (boundMode === "direct") {
      boundStream.directListeners.delete(directSub);
      release(boundStream as SharedStream);
    }
    boundStream = null;
    boundMode = null;
  };
}

function getSessionSnapshot<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string | null,
  window: W | null,
  windowKey: string
): StreamSnapshot<T> {
  if (uid === null || window === null) {
    return PENDING_SNAPSHOT as StreamSnapshot<T>;
  }
  const exactKey = streamKey(source.collection, uid, windowKey);
  const stream = findCoveringStream(source, uid, window, exactKey);
  return stream ? stream.snapshot : (PENDING_SNAPSHOT as StreamSnapshot<T>);
}

function refreshSessionStream<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string | null,
  window: W | null,
  windowKey: string
) {
  if (uid === null || window === null) return;
  const exactKey = streamKey(source.collection, uid, windowKey);
  const stream = findCoveringStream(source, uid, window, exactKey);
  if (stream) {
    attachStream(stream, true);
  }
}

/**
 * A window's saved sessions, live, for a reader that is not a component: the
 * same stream every `useSavedSessions` of that window reads. `onChange` gets
 * the rows, the server's or the cache's and not this phone's unsynced ones,
 * at once when they are already held and then whenever they change. A read
 * that fails leaves the last rows standing.
 */
export function subscribeSavedSessions<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string,
  window: W,
  onChange: (items: T[]) => void
): () => void {
  const windowKey = source.windowKey(window);
  let delivered: T[] | null = null;
  let host: T[] | null = null;
  const deliver = () => {
    const snapshot = getSessionSnapshot(source, uid, window, windowKey);
    if (!snapshot.answered || snapshot.failed || snapshot.items === host)
      return;
    host = snapshot.items;
    delivered = projectWindow(source, host, window);
    onChange(delivered);
  };
  const stop = subscribeSessionStream(source, uid, window, windowKey, deliver);
  if (delivered === null) deliver();
  return stop;
}

export interface SavedSessionsResult<T> {
  /** The window's sessions, newest first, with this phone's unsynced ones. */
  items: T[];
  /** True until the current query (account, window, refresh) answers. A
   *  session saved offline shows at once, so it does not wait for the
   *  server. */
  loading: boolean;
  /** The current query has answered, from the server or this phone's
   *  cache. Unlike `loading`, a session waiting to sync is not an answer: a
   *  reader that saves what it derives (the streak) waits for this, or it
   *  would save a figure computed from that one session alone. */
  answered: boolean;
  /** The answer is the server's, or the cache's when no other is coming
   *  (offline, or four seconds online). A phone new to the account has only
   *  some sessions cached, so a total drawn on `answered` counted up through
   *  wrong figures: a screen that shows a count or a sum waits for this. */
  settled: boolean;
  /** The last read threw and there is nothing to show: "we couldn't load
   *  these", which is otherwise the same empty list as "there are none". */
  failed: boolean;
  /** The current read failed, including when older same-account rows remain. */
  readFailed: boolean;
  /** Server-confirmed and complete: coaching may treat the window as the
   *  whole evidence, which a cached, partial or failed read is not. */
  evidenceReady: boolean;
  /** Restarts the live query (pull-to-refresh). Same-account rows stay
   *  visible while it answers. */
  refresh: () => void;
}

export interface SavedSessionsOptions<T> {
  /** Called with each answer's own rows (the server's or the cache's, not
   *  this phone's unsynced ones) and the account they were read for, from
   *  the snapshot callback. */
  onLoaded?: (loaded: T[], uid: string) => void;
}

/**
 * One account's saved sessions of one kind for a window, live. Every reader
 * that stays subscribed runs through here, sharing one ref-counted Firestore
 * listener per (collection, account, window) — and borrowing an active
 * wider covering stream when one is already live — so Home, Train, Progress,
 * Streaks and Readiness never open duplicate live listeners on the same
 * collection.
 *
 * `uid` is the signed-in account; pass `null` for the window to read
 * nothing (signed out, or a surface that is off).
 */
export function useSavedSessions<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string | null | undefined,
  window: W | null,
  options: SavedSessionsOptions<T> = {}
): SavedSessionsResult<T> {
  const account = uid ?? null;
  const active = account !== null && window !== null;
  const windowKey = window === null ? "none" : source.windowKey(window);
  const windowRef = useRef(window);
  useEffect(() => {
    windowRef.current = window;
  });

  const queueVersion = useSyncExternalStore(
    subscribeQueuedWrites,
    queuedWritesVersion,
    queuedWritesVersion
  );

  const subscribe = useCallback(
    (notify: () => void) => {
      if (account === null || window === null) return () => {};
      return subscribeSessionStream(source, account, window, windowKey, notify);
    },
    // `window` is keyed by `windowKey`; its identity changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, account, windowKey]
  );

  const getSnapshot = useCallback(
    () => getSessionSnapshot(source, account, window, windowKey),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, account, windowKey]
  );

  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // Notify optional onLoaded callback whenever a fresh non-error snapshot lands.
  const onLoadedRef = useRef(options.onLoaded);
  const lastDeliveredRef = useRef<{ uid: string; items: T[] } | null>(null);
  useEffect(() => {
    onLoadedRef.current = options.onLoaded;
  });

  const projectedLoaded = useMemo(() => {
    if (!active || window === null || snapshot.items.length === 0) {
      return snapshot.items;
    }
    return projectWindow(source, snapshot.items, window);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, active, snapshot.items, windowKey]);

  useEffect(() => {
    if (
      !active ||
      account === null ||
      !snapshot.answered ||
      snapshot.failed ||
      !onLoadedRef.current
    ) {
      return;
    }
    if (
      lastDeliveredRef.current &&
      lastDeliveredRef.current.uid === account &&
      lastDeliveredRef.current.items === projectedLoaded
    ) {
      return;
    }
    lastDeliveredRef.current = { uid: account, items: projectedLoaded };
    onLoadedRef.current(projectedLoaded, account);
  }, [active, account, snapshot.answered, snapshot.failed, projectedLoaded]);

  const items = useMemo(() => {
    void queueVersion;
    if (!active || window === null) return [];
    return source.withQueued(account, projectedLoaded, window);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, active, account, projectedLoaded, windowKey, queueVersion]);

  const refresh = useCallback(() => {
    refreshSessionStream(source, account, windowRef.current, windowKey);
  }, [source, account, windowKey]);

  const answered = active && snapshot.answered;
  const failed = active && snapshot.failed;
  const authoritative = active && snapshot.authoritative;

  return {
    items,
    loading:
      active && !answered && !hasQueuedCreate(account, source.collection),
    answered,
    settled: active && snapshot.settled,
    failed: failed && items.length === 0,
    readFailed: answered && failed,
    evidenceReady:
      answered &&
      !failed &&
      authoritative &&
      !hasQueuedWrites(account, source.collection),
    refresh,
  };
}
