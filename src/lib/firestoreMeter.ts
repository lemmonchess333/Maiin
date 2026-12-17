/**
 * Transparent Firestore read & live-listener meter.
 *
 * Wired into browser/iOS builds by `telemetryMeterPlugin()` in `vite.config.ts`
 * (and bypassed in Vitest so existing `vi.mock("firebase/firestore")` suites
 * keep working unchanged). Wraps ONLY the seven read/listener entry points
 * already imported across `src/` so zero extra SDK code enters `firebase-db`.
 *
 * Failure semantics: telemetry bookkeeping is wrapped in try/catch and NEVER
 * alters return values, snapshots, errors, or unsubscribe semantics.
 */
import {
  getDoc as rawGetDoc,
  getDocFromCache as rawGetDocFromCache,
  getDocFromServer as rawGetDocFromServer,
  getDocs as rawGetDocs,
  getDocsFromServer as rawGetDocsFromServer,
  getCountFromServer as rawGetCountFromServer,
  onSnapshot as rawOnSnapshot,
} from "firebase/firestore";
import {
  recordFirestoreRead,
  recordListenerAttach,
  recordListenerDetach,
} from "./perfTelemetry";

export * from "firebase/firestore";

interface MaybeSnapshot {
  metadata?: { fromCache?: boolean; hasPendingWrites?: boolean };
  size?: number;
  docs?: unknown[];
  docChanges?: () => unknown[];
}

function safeRecordDoc(
  snap: MaybeSnapshot,
  forcedSource?: "server" | "cache"
): void {
  try {
    const source =
      forcedSource ?? (snap?.metadata?.fromCache ? "cache" : "server");
    recordFirestoreRead({ source, docs: 1, isQueryOp: true });
  } catch {
    // Telemetry must never break a Firestore read.
  }
}

function safeRecordQuery(
  snap: MaybeSnapshot,
  forcedSource?: "server" | "cache"
): void {
  try {
    const source =
      forcedSource ?? (snap?.metadata?.fromCache ? "cache" : "server");
    const size = typeof snap?.size === "number" ? snap.size : 0;
    // Firestore bills a minimum of 1 read for a server query even when empty.
    const docs = source === "server" ? Math.max(1, size) : size;
    recordFirestoreRead({ source, docs, isQueryOp: true });
  } catch {
    // Telemetry must never break a Firestore read.
  }
}

export const getDoc: typeof rawGetDoc = (async (
  ...args: Parameters<typeof rawGetDoc>
) => {
  const snap = await rawGetDoc(...args);
  safeRecordDoc(snap as MaybeSnapshot);
  return snap;
}) as typeof rawGetDoc;

export const getDocFromCache: typeof rawGetDocFromCache = (async (
  ...args: Parameters<typeof rawGetDocFromCache>
) => {
  const snap = await rawGetDocFromCache(...args);
  safeRecordDoc(snap as MaybeSnapshot, "cache");
  return snap;
}) as typeof rawGetDocFromCache;

export const getDocFromServer: typeof rawGetDocFromServer = (async (
  ...args: Parameters<typeof rawGetDocFromServer>
) => {
  const snap = await rawGetDocFromServer(...args);
  safeRecordDoc(snap as MaybeSnapshot, "server");
  return snap;
}) as typeof rawGetDocFromServer;

export const getDocs: typeof rawGetDocs = (async (
  ...args: Parameters<typeof rawGetDocs>
) => {
  const snap = await rawGetDocs(...args);
  safeRecordQuery(snap as MaybeSnapshot);
  return snap;
}) as typeof rawGetDocs;

export const getDocsFromServer: typeof rawGetDocsFromServer = (async (
  ...args: Parameters<typeof rawGetDocsFromServer>
) => {
  const snap = await rawGetDocsFromServer(...args);
  safeRecordQuery(snap as MaybeSnapshot, "server");
  return snap;
}) as typeof rawGetDocsFromServer;

export const getCountFromServer: typeof rawGetCountFromServer = (async (
  ...args: Parameters<typeof rawGetCountFromServer>
) => {
  const snap = await rawGetCountFromServer(...args);
  try {
    recordFirestoreRead({ source: "server", docs: 1, isQueryOp: true });
  } catch {
    // Telemetry must never break a Firestore read.
  }
  return snap;
}) as typeof rawGetCountFromServer;

function createSnapshotMeter() {
  let seenServerSnap = false;
  let seenCacheSnap = false;

  return (snap: unknown) => {
    try {
      const s = snap as MaybeSnapshot | null | undefined;
      if (!s || typeof s !== "object") return;
      const fromCache = Boolean(s.metadata?.fromCache);
      const isQuery =
        typeof s.docChanges === "function" || Array.isArray(s.docs);

      if (!isQuery) {
        recordFirestoreRead({
          source: fromCache ? "cache" : "server",
          docs: 1,
          isQueryOp: false,
        });
        return;
      }

      const size = typeof s.size === "number" ? s.size : 0;
      const changes =
        typeof s.docChanges === "function" ? s.docChanges().length : size;
      if (fromCache) {
        const docs = seenCacheSnap ? changes : size;
        seenCacheSnap = true;
        if (docs > 0) {
          recordFirestoreRead({ source: "cache", docs, isQueryOp: false });
        }
        return;
      }

      const docs = seenServerSnap ? changes : Math.max(1, size);
      seenServerSnap = true;
      if (docs > 0) {
        recordFirestoreRead({ source: "server", docs, isQueryOp: false });
      }
    } catch {
      // Telemetry must never break snapshot delivery.
    }
  };
}

function isObserverObject(value: unknown): value is {
  next?: (snap: unknown) => void;
  error?: (err: unknown) => void;
  complete?: () => void;
} {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.next === "function" ||
    typeof obj.error === "function" ||
    typeof obj.complete === "function"
  );
}

function wrapSnapshotArgs(args: unknown[]): unknown[] {
  if (args.length < 2) return args;
  const meter = createSnapshotMeter();
  const next = [...args];

  // Overload shapes:
  //   (ref, onNext, onError?, onCompletion?)
  //   (ref, observer)
  //   (ref, options, onNext, onError?, onCompletion?)
  //   (ref, options, observer)
  const targetIdx =
    typeof next[1] === "function" || isObserverObject(next[1]) ? 1 : 2;
  const target = next[targetIdx];

  if (typeof target === "function") {
    const original = target as (snap: unknown) => void;
    next[targetIdx] = (snap: unknown) => {
      meter(snap);
      return original(snap);
    };
  } else if (isObserverObject(target)) {
    const originalNext = target.next?.bind(target);
    next[targetIdx] = {
      ...target,
      next: (snap: unknown) => {
        meter(snap);
        originalNext?.(snap);
      },
    };
  }

  return next;
}

export const onSnapshot: typeof rawOnSnapshot = ((...args: unknown[]) => {
  try {
    recordListenerAttach();
  } catch {
    // Telemetry must never block listener registration.
  }

  const wrappedArgs = wrapSnapshotArgs(args);
  let unsub: () => void;
  try {
    unsub = (rawOnSnapshot as (...a: unknown[]) => () => void)(...wrappedArgs);
  } catch (err) {
    try {
      recordListenerDetach();
    } catch {
      // ignore
    }
    throw err;
  }

  let detached = false;
  return () => {
    if (!detached) {
      detached = true;
      try {
        recordListenerDetach();
      } catch {
        // ignore
      }
    }
    unsub();
  };
}) as typeof rawOnSnapshot;
