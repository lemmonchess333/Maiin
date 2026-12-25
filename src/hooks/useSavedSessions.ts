import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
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
  isDepartedAccount,
  keepStream,
  lingerStream,
  onceEach,
  registerSharedStreamReset,
} from "@/lib/sharedStreamRegistry";
import { useSharedRead } from "@/hooks/useSharedRead";

interface StreamSnapshot<T> {
  items: T[];
  answered: boolean;
  failed: boolean;
  authoritative: boolean;
}

const PENDING_SNAPSHOT: StreamSnapshot<never> = {
  items: [],
  answered: false,
  failed: false,
  authoritative: false,
};

const askingAgain = onceEach<StreamSnapshot<unknown>>(
  (snapshot) => snapshot.failed,
  (snapshot) => ({ ...PENDING_SNAPSHOT, items: snapshot.items })
);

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
  /** Read for itself, starting from what the lost stream last held:
   *  `complete` when that was all of this reader's window, so it is still an
   *  answer while the new read is on its way. */
  rebind: (held: StreamSnapshot<unknown>, complete: boolean) => void;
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
  /** Readers whose refresh has not been answered, and what they see until it
   *  is: the same rows, loading. Everyone else keeps `snapshot`. */
  refreshing: { by: Set<object>; snapshot: StreamSnapshot<T> } | null;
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

/** `refreshedBy` is the reader that asked for a read already answered. */
function attachStream<T, W>(stream: SharedStream<T, W>, refreshedBy?: object) {
  detachStream(stream);
  const myGen = stream.gen;
  if (refreshedBy) {
    stream.refreshing = {
      by: new Set(stream.refreshing?.by).add(refreshedBy),
      snapshot: { ...PENDING_SNAPSHOT, items: stream.snapshot.items },
    };
    emitStream(stream as SharedStream);
  } else if (stream.snapshot.failed) {
    stream.snapshot = askingAgain(stream.snapshot) as StreamSnapshot<T>;
    emitStream(stream as SharedStream);
  }

  const queries = sessionQueries(stream.source, stream.uid, stream.window);
  const limit = windowLimit(stream.window);
  const answers: Array<{
    docs: { id: string; data: () => Record<string, unknown> }[];
    authoritative: boolean;
  } | null> = queries.map(() => null);
  let readFailed = false;
  let wasAnswered = false;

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
        stream.snapshot = {
          items,
          answered: true,
          failed: false,
          authoritative: complete.every((answer) => answer.authoritative),
        };
        stream.refreshing = null;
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
        const held = stream.snapshot;
        // Closed, so the next reader to join asks again (`bind`).
        detachStream(stream as SharedStream);
        stream.refreshing = null;
        stream.snapshot = {
          items: held.items,
          answered: true,
          failed: true,
          authoritative: false,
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
  // Refused before there was anything to close.
  if (readFailed) detachStream(stream as SharedStream);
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
    borrower.rebind(held, held.answered && !held.failed);
    borrower.notify();
  }
}

/** A stream whose limit has now cut something off: readers it no longer
 *  answers for move to a read of their own, keeping what they had. */
function releaseUncovered(stream: SharedStream) {
  for (const borrower of [...stream.borrowedListeners]) {
    if (borrower.coveredBy(stream)) continue;
    stream.borrowedListeners.delete(borrower);
    borrower.rebind(stream.snapshot, false);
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
    rebind: (held, complete) => {
      if (disposed) return;
      boundStream = null;
      boundMode = null;
      bind(held as StreamSnapshot<T>, complete);
    },
  };

  function bind(held?: StreamSnapshot<T>, complete = false) {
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
              answered: complete,
              items: projectWindow(source, held.items, window),
            }
          : (PENDING_SNAPSHOT as StreamSnapshot<T>),
        refreshing: null,
        directListeners: new Set(),
        borrowedListeners: new Set(),
        unsubscribes: [],
      };
      sharedStreams.set(exactKey, stream as SharedStream);
    }
    boundStream = stream;
    boundMode = "direct";
    keepStream(stream);
    stream.directListeners.add(directSub);
    // New, or closed by a read that failed, whoever is still on it.
    if (stream.unsubscribes.length === 0) attachStream(stream);
    else if (stream.snapshot.failed) {
      // Another reader's retry is on its way: it is this one's answer too.
      stream.snapshot = askingAgain(stream.snapshot) as StreamSnapshot<T>;
      emitStream(stream as SharedStream);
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
  windowKey: string,
  reader?: object
): StreamSnapshot<T> {
  if (uid === null || window === null) {
    return PENDING_SNAPSHOT as StreamSnapshot<T>;
  }
  const exactKey = streamKey(source.collection, uid, windowKey);
  const stream = findCoveringStream(source, uid, window, exactKey);
  if (!stream) return PENDING_SNAPSHOT as StreamSnapshot<T>;
  return reader && stream.refreshing?.by.has(reader)
    ? stream.refreshing.snapshot
    : stream.snapshot;
}

function refreshSessionStream<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string | null,
  window: W | null,
  windowKey: string,
  reader: object
) {
  if (uid === null || window === null) return;
  const exactKey = streamKey(source.collection, uid, windowKey);
  const stream = findCoveringStream(source, uid, window, exactKey);
  if (stream) {
    attachStream(stream, reader);
  }
}

/**
 * Asks again for a window whose read failed, for a reader that stays on it
 * (`subscribeSavedSessions`) and has just been joined by a screen. Nothing
 * happens to one that has not failed.
 */
export function retryFailedSessions<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string,
  window: W
): void {
  const stream = sharedStreams.get(
    streamKey(source.collection, uid, source.windowKey(window))
  );
  if (stream?.snapshot.failed && stream.unsubscribes.length === 0)
    attachStream(stream);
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

  // Who is asking, so that a refresh is loading for this reader alone.
  const [reader] = useState(() => ({}));
  const getSnapshot = useCallback(
    () => getSessionSnapshot(source, account, window, windowKey, reader),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, account, windowKey, reader]
  );

  const snapshot = useSharedRead(
    subscribe,
    getSnapshot,
    askingAgain as (snapshot: StreamSnapshot<T>) => StreamSnapshot<T>,
    reader
  );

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
    refreshSessionStream(source, account, windowRef.current, windowKey, reader);
  }, [source, account, windowKey, reader]);

  const answered = active && snapshot.answered;
  const failed = active && snapshot.failed;
  const authoritative = active && snapshot.authoritative;

  return {
    items,
    loading:
      active && !answered && !hasQueuedCreate(account, source.collection),
    answered,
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
