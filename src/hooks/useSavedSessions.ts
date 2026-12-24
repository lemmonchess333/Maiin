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
import { registerSharedStreamReset } from "@/lib/sharedStreamRegistry";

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

interface GenericWindow {
  all?: true;
  since?: string;
  until?: string;
  cap?: number;
  latest?: number;
  before?: string;
}

/**
 * Whether an active host stream's window is mathematically guaranteed to
 * contain every document required by a narrower requested window.
 *
 * Capped `since` streams (`cap != null`) and `before`-bounded `latest`
 * streams are excluded from hosting narrower windows so truncation can never
 * hide older in-window items.
 */
function windowCovers(hostRaw: unknown, reqRaw: unknown): boolean {
  const host = hostRaw as GenericWindow;
  const req = reqRaw as GenericWindow;
  if (host.all === true) return true;
  if (typeof host.since === "string" && host.cap == null) {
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
  /** Read for itself, starting from the rows the lost stream held. */
  rebind: (from: SharedStream) => void;
}

interface SharedStream<T = unknown, W = unknown> {
  key: string;
  collection: string;
  source: SavedSessionSource<T, W>;
  uid: string;
  window: W;
  gen: number;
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
    };
    emitStream(stream as SharedStream);
  }

  const queries = sessionQueries(stream.source, stream.uid, stream.window);
  const answers: Array<{
    docs: { id: string; data: () => Record<string, unknown> }[];
    authoritative: boolean;
  } | null> = queries.map(() => null);
  let readFailed = false;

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
        const items = stream.source
          .parseDocs(uniqueSessionDocs(complete.map((answer) => answer.docs)))
          .filter((item) => stream.source.inWindow(item, stream.window));
        stream.snapshot = {
          items,
          answered: true,
          failed: false,
          authoritative: complete.every((answer) => answer.authoritative),
        };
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
        stream.snapshot = {
          items: stream.snapshot.items,
          answered: true,
          failed: true,
          authoritative: false,
        };
        // A failed stream covers nobody (`findCoveringStream`), so a borrower
        // left on it would find no stream at all and load for good.
        releaseBorrowers(stream as SharedStream);
        emitStream(stream as SharedStream);
        logger.error(
          `[useSavedSessions] Failed to load ${stream.source.collection}`,
          error
        );
      }
    )
  );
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
      candidate.directListeners.size > 0 &&
      !candidate.snapshot.failed &&
      windowCovers(candidate.window, window)
    ) {
      return candidate as SharedStream<T, W>;
    }
  }
  return null;
}

/** Moves everyone borrowing `stream` to a read of their own. */
function releaseBorrowers(stream: SharedStream) {
  const borrowers = [...stream.borrowedListeners];
  stream.borrowedListeners.clear();
  for (const borrower of borrowers) {
    borrower.rebind(stream);
    borrower.notify();
  }
}

function teardownIfUnused(stream: SharedStream) {
  if (stream.directListeners.size > 0) return;
  detachStream(stream);
  if (sharedStreams.get(stream.key) === stream) {
    sharedStreams.delete(stream.key);
  }
  releaseBorrowers(stream);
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
    rebind: (from) => {
      if (disposed) return;
      boundStream = null;
      boundMode = null;
      bind(from as SharedStream<T, W>);
    },
  };

  function bind(from?: SharedStream<T, W>) {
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
        snapshot: from
          ? {
              ...PENDING_SNAPSHOT,
              items: projectWindow(source, from.snapshot.items, window),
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
    stream.directListeners.add(directSub);
    if (stream.unsubscribes.length === 0) {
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
      teardownIfUnused(boundStream as SharedStream);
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
