import {
  collection,
  addDoc,
  doc,
  setDoc,
  Firestore,
  Timestamp,
  runTransaction,
} from "firebase/firestore";
import { logger } from "@/lib/logger";
import {
  isAvailable,
  readStoredArray,
  remove,
  writeJson,
} from "@/lib/localStore";
import { captureError } from "@/lib/errorReporting";
import { stripUndefined } from "@/lib/firestoreGuards";
import { healthWorkoutIdOf } from "@/lib/healthRunRecord";
import {
  commitWorkoutCompletion,
  type ProgrammeCompletionContext,
} from "./workoutCompletion";
export {
  workoutCompletionDayIdentity,
  type ProgrammeCompletionContext,
} from "./workoutCompletion";

/**
 * Offline write queue — partitioned by uid so a write queued by user
 * A can never flush under user B's session.
 *
 * Pre-uid-scoping, `flushQueue` ran indiscriminately on `online`
 * events for whichever auth user was current. Items queued by user
 * A pre-sign-out would either hit `permission-denied` under user B
 * (then retry-loop forever) or — worse — succeed silently if the
 * queued path happened to be user-agnostic.
 *
 * Each queued item now carries the originating uid. `flushQueue`
 * takes the current uid and only flushes matching items, leaving
 * any other-user items in place for the next time that user signs
 * back in.
 */

interface QueuedWrite {
  id: string;
  uid: string;
  collectionPath: string;
  docId?: string;
  merge?: boolean;
  data: Record<string, unknown>;
  timestamp: number;
  durable?: boolean;
  workoutCompletion?: { programme?: ProgrammeCompletionContext };
  failed?: boolean;
  /** The last failure was one no retry can change (`refusedForGood`), so
   *  the person may discard it. */
  refused?: boolean;
}

const queueListeners = new Set<() => void>();
const syncedRunListeners = new Set<
  (receipt: { uid: string; runId: string }) => void
>();
/** Fires only after the server acknowledges a canonical run create. */
export const subscribeSyncedRunWrites = (
  listener: (receipt: { uid: string; runId: string }) => void
) => {
  syncedRunListeners.add(listener);
  return () => {
    syncedRunListeners.delete(listener);
  };
};
let queueVersion = 0;
export const subscribeQueuedWrites = (listener: () => void) => {
  queueListeners.add(listener);
  return () => {
    queueListeners.delete(listener);
  };
};
export const queuedWritesVersion = () => queueVersion;
function notifyQueue() {
  queueVersion++;
  queueListeners.forEach((listener) => listener());
}
// Encode SDK timestamps explicitly; JSON alone loses their type. Other class
// instances retain JSON's own serialization (for example Date.toJSON).
function encode(value: unknown): unknown {
  if (value instanceof Timestamp)
    return { __queuedTimestamp: [value.seconds, value.nanoseconds] };
  if (Array.isArray(value)) return value.map(encode);
  if (
    value &&
    typeof value === "object" &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  )
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, encode(child)])
    );
  return value;
}
function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (value && typeof value === "object") {
    const stamp = (value as { __queuedTimestamp?: number[] }).__queuedTimestamp;
    if (stamp?.length === 2) return new Timestamp(stamp[0], stamp[1]);
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, decode(child)])
    );
  }
  return value;
}

const QUEUE_KEY = "tropos_offline_queue";

function readQueue(): QueuedWrite[] | undefined {
  const parsed = readStoredArray(QUEUE_KEY);
  // Every queued write names the account that queued it: anything
  // else in the store could never be flushed under the right session.
  return parsed?.filter(
    (item): item is QueuedWrite =>
      item != null &&
      typeof item === "object" &&
      typeof (item as { uid?: unknown }).uid === "string"
  );
}

/** Read-only views tolerate inaccessible storage. Mutations must never
 *  overwrite earlier saves, including ones belonging to another account. */
function getQueue(): QueuedWrite[] {
  return readQueue() ?? [];
}

function queueForUpdate(): QueuedWrite[] {
  const queue = readQueue();
  if (!queue)
    throw new Error("Couldn’t read earlier saves on this phone. Try again.");
  return queue;
}

function saveQueue(queue: QueuedWrite[]) {
  if (writeJson(QUEUE_KEY, queue)) {
    notifyQueue();
    return;
  }
  // A refused write with no storage at all is not a full store: there is
  // nothing to shed into, and every shed would be reported as a drop.
  if (!isAvailable()) {
    if (queue.some((item) => item.durable))
      throw new Error(
        "Couldn’t save on this phone. Free device storage and retry."
      );
    return;
  }
  // CORE-01: quota exceeded. Shed the oldest non-durable item one at a time
  // until it fits while never evicting accepted durable records.
  const working = [...queue];
  while (working.length > 0) {
    const idx = working.findIndex((item) => !item.durable);
    if (idx === -1) break;
    const [dropped] = working.splice(idx, 1);
    captureError(
      new Error("OfflineQueue: quota exceeded, dropped one queued write"),
      "network",
      {
        collectionPath: dropped?.collectionPath,
        docId: dropped?.docId,
        remaining: working.length,
      }
    );
    // Still too big — shed the next-oldest non-durable entry and retry.
    if (writeJson(QUEUE_KEY, working)) {
      notifyQueue();
      return;
    }
  }
  // Never evict an accepted durable record to make space for another write.
  if (working.some((item) => item.durable))
    throw new Error(
      "Couldn’t save on this phone. Free device storage and retry."
    );
  // Nothing fit even when empty — remove the key so a corrupt giant
  // value can't wedge every future write.
  remove(QUEUE_KEY);
  notifyQueue();
}

export function queueWrite(
  uid: string,
  collectionPath: string,
  data: Record<string, unknown>,
  docId?: string,
  merge?: boolean
) {
  const queue = queueForUpdate();
  queue.push({
    id: crypto.randomUUID(),
    uid,
    collectionPath,
    docId,
    merge,
    data: encode(data) as Record<string, unknown>,
    timestamp: Date.now(),
  });
  saveQueue(queue);
}

/** Only a refused write might benefit from making room on the device. */
export class QueueWriteError extends Error {}

/** Accept locally before attempting sync. The caller can close immediately,
 * including when the browser says online but the server is unreachable. */
export function queueDurableWrite(
  uid: string,
  collectionPath: string,
  docId: string,
  data: Record<string, unknown>,
  merge = false
) {
  const queue = queueForUpdate();
  queue.push({
    id: crypto.randomUUID(),
    uid,
    collectionPath,
    docId,
    merge,
    data: encode(stripUndefined(data)) as Record<string, unknown>,
    timestamp: Date.now(),
    durable: true,
  });
  // Strict persistence: no quota shedding and no success on unavailable storage.
  if (!writeJson(QUEUE_KEY, queue))
    throw new QueueWriteError(
      "Couldn’t save on this phone. Free device storage and retry."
    );
  notifyQueue();
}

/**
 * Atomically enqueues a batch of durable writes in a single localStorage
 * read/write cycle (avoiding O(N²) serialization on bulk offline imports).
 */
export function queueDurableWritesBatch(
  uid: string,
  entries: readonly {
    collectionPath: string;
    docId: string;
    data: Record<string, unknown>;
    merge?: boolean;
  }[]
) {
  if (entries.length === 0) return;
  const queue = queueForUpdate();
  const now = Date.now();
  for (const entry of entries) {
    queue.push({
      id: crypto.randomUUID(),
      uid,
      collectionPath: entry.collectionPath,
      docId: entry.docId,
      merge: entry.merge ?? false,
      data: encode(stripUndefined(entry.data)) as Record<string, unknown>,
      timestamp: now,
      durable: true,
    });
  }
  if (!writeJson(QUEUE_KEY, queue))
    throw new Error(
      "Couldn’t save on this phone. Free device storage and retry."
    );
  notifyQueue();
}

/** One write to a document this phone still has to send. */
export interface PendingWrite {
  /** The queue's own name for it: a document can have several. */
  key: string;
  id: string;
  merge?: boolean;
  data: Record<string, unknown>;
  /** The server turned it down for good; it leaves only by being discarded. */
  refused: boolean;
}

export function pendingDocumentWrites(
  uid: string,
  collectionPath: string
): PendingWrite[] {
  return getQueue()
    .filter(
      (item) =>
        item.uid === uid &&
        item.collectionPath === collectionPath &&
        item.durable
    )
    .map((item) => ({
      key: item.id,
      id: item.docId!,
      merge: item.merge,
      data: decode(item.data) as Record<string, unknown>,
      refused: item.refused === true,
    }));
}

/** Whether something done to this document is still only on this phone. */
export function isSaveWaiting(
  uid: string,
  collectionPath: string,
  docId: string
): boolean {
  return pendingDocumentWrites(uid, collectionPath).some(
    (entry) => entry.id === docId
  );
}

/**
 * Puts a change behind a save of the same document that is still waiting on
 * this phone, starts a send when there is a connection, and says whether it
 * did. False means nothing is waiting, and the caller writes the document.
 *
 * Ask this before changing anything a person has saved. A run finished with
 * no signal has no document yet, so an update sent straight to it can reach
 * the server before the run does, and is refused with nobody left on the
 * screen to be told.
 */
export function queueBehindWaitingSave(
  db: Firestore,
  uid: string,
  collectionPath: string,
  docId: string,
  change: Record<string, unknown>
): boolean {
  if (!isSaveWaiting(uid, collectionPath, docId)) return false;
  queueDurableWrite(uid, collectionPath, docId, change, true);
  if (navigator.onLine) void flushQueue(db, uid).catch(() => {});
  return true;
}

/** One change this account still has to send, as the sheet that names them
 *  reads it (`unsynced.ts`). `target` is the document it is for. */
export interface QueuedChange {
  id: string;
  target: string;
  collectionPath: string;
  merge: boolean;
  data: Record<string, unknown>;
  queuedAt: number;
  failed: boolean;
  /** No retry can save it (`refusedForGood`): the person may discard it. */
  refused: boolean;
}

/** The day's own counts (`logs`) go up beside the meal or the session they
 *  count. Nobody made them, so nobody is told they are waiting. */
function theirs(uid: string): QueuedWrite[] {
  return getQueue().filter(
    (item) => item.uid === uid && !item.collectionPath.endsWith("/logs")
  );
}
const targetOf = (item: QueuedWrite) =>
  `${item.collectionPath}/${item.docId ?? item.id}`;

/** What this account still has to send, in the order it was made. */
export function queuedChanges(uid: string): QueuedChange[] {
  return theirs(uid).map((item) => ({
    id: item.id,
    target: targetOf(item),
    collectionPath: item.collectionPath,
    merge: item.merge === true,
    data: decode(item.data) as Record<string, unknown>,
    queuedAt: item.timestamp,
    failed: item.failed === true,
    refused: item.durable === true && item.refused === true,
  }));
}

/**
 * How many things this account did that it does not have yet, by why: not
 * sent yet, tried and not landed, or refused for good. A run or a meal is
 * one however many changes to it are queued, counted by its worst.
 */
export function unsyncedCounts(uid: string): {
  waiting: number;
  failed: number;
  refused: number;
} {
  const worst = new Map<string, number>();
  for (const item of theirs(uid)) {
    const level = item.durable && item.refused ? 2 : item.failed ? 1 : 0;
    const target = targetOf(item);
    worst.set(target, Math.max(worst.get(target) ?? 0, level));
  }
  const count = (level: number) =>
    [...worst.values()].filter((l) => l === level).length;
  return { waiting: count(0), failed: count(1), refused: count(2) };
}

export function hasQueuedWorkoutCompletion(
  uid: string,
  workoutId: string
): boolean {
  return getQueue().some(
    (item) =>
      item.uid === uid && item.docId === workoutId && item.workoutCompletion
  );
}

/** A finished programme session still on its way to the server. The week
 * rollover waits for one: rolled first, the replay finds a different week
 * and lands the workout without its progression or the day's tick. An
 * entry that failed doesn't count. It waits on the person's retry, and the
 * week must not freeze behind it. */
export function hasPendingProgrammeCompletion(uid: string): boolean {
  return getQueue().some(
    (item) =>
      item.uid === uid && !!item.workoutCompletion?.programme && !item.failed
  );
}

/** Retain the first completion payload before any network attempt. */
function retainWorkoutCompletion(
  uid: string,
  workoutId: string,
  data: Record<string, unknown>,
  programme?: ProgrammeCompletionContext
): string {
  const queue = queueForUpdate();
  const existing = queue.find(
    (item) =>
      item.uid === uid && item.docId === workoutId && item.workoutCompletion
  );
  const id = existing?.id ?? crypto.randomUUID();
  if (existing) {
    existing.failed = false;
    existing.refused = false;
  } else
    queue.push({
      id,
      uid,
      collectionPath: `users/${uid}/workouts`,
      docId: workoutId,
      data: encode(stripUndefined(data)) as Record<string, unknown>,
      timestamp: Date.now(),
      durable: true,
      workoutCompletion: programme ? { programme } : {},
    });
  if (!writeJson(QUEUE_KEY, queue))
    throw new Error(
      "Couldn’t save on this phone. Free device storage and retry."
    );
  notifyQueue();
  return id;
}

/**
 * An online save needs the same durable retry as an offline one: being
 * connected does not mean the transaction will succeed. Retain its exact
 * payload before the first await, so closing the app during that attempt
 * cannot strand a finished draft outside the app's retry surface.
 */
export async function commitRecoverableWorkoutCompletion(
  db: Firestore,
  uid: string,
  workoutId: string,
  data: Record<string, unknown>,
  programme?: ProgrammeCompletionContext
): ReturnType<typeof commitWorkoutCompletion> {
  let retained: string | undefined;
  try {
    retained = retainWorkoutCompletion(uid, workoutId, data, programme);
  } catch (error) {
    // A browser that denies local storage can still save to the server.
    // Nothing is acknowledged until that transaction succeeds.
    logger.warn("[OfflineQueue] workout recovery storage unavailable", error);
  }
  let committed: Awaited<ReturnType<typeof commitWorkoutCompletion>>;
  try {
    committed = await commitWorkoutCompletion(
      db,
      uid,
      workoutId,
      data,
      programme
    );
  } catch (error) {
    if (retained) {
      const latest = readQueue()?.map((item) =>
        item.uid === uid && item.id === retained
          ? { ...item, failed: true, refused: refusedForGood(error) }
          : item
      );
      if (latest && writeJson(QUEUE_KEY, latest)) notifyQueue();
    }
    throw error;
  }
  if (retained) {
    // Subtract from the latest queue; another save may have arrived while
    // this transaction was out. A failed cleanup is safe to replay.
    const latest = readQueue()?.filter(
      (item) => item.uid !== uid || item.id !== retained
    );
    if (latest && writeJson(QUEUE_KEY, latest)) notifyQueue();
  }
  return committed;
}

/** The complete, timestamp-encoded workout survives programme rollover and
 * view teardown. Replays never restore a stale whole programme document. */
export function queueWorkoutCompletion(
  db: Firestore,
  uid: string,
  workoutId: string,
  data: Record<string, unknown>,
  programme?: ProgrammeCompletionContext
): Promise<"synced" | "failed"> {
  const id = retainWorkoutCompletion(uid, workoutId, data, programme);
  const settled = new Promise<"synced" | "failed">((resolve) => {
    const unsubscribe = subscribeQueuedWrites(() => {
      const queue = readQueue();
      if (!queue) return;
      const pending = queue.find((item) => item.uid === uid && item.id === id);
      if (!pending || pending.failed) {
        unsubscribe();
        resolve(pending ? "failed" : "synced");
      }
    });
  });
  if (navigator.onLine) void flushQueue(db, uid).catch(() => {});
  return settled;
}

export function getQueueLength(uid?: string): number {
  const queue = getQueue();
  return uid ? queue.filter((q) => q.uid === uid).length : queue.length;
}

/**
 * A refusal no retry can change: the rules turned the write down
 * (`permission-denied`), or Firestore cannot store what was sent
 * (`invalid-argument`). Anything else (offline, a timeout, a token being
 * refreshed, a contended transaction) can land on a later flush.
 */
export function refusedForGood(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code;
  return code === "permission-denied" || code === "invalid-argument";
}

/**
 * Serialises flushes. `AppRoutes` calls `flushQueue` on BOTH the auth-user
 * change and the `online` event, and signing in while already online fires
 * the two within a tick of each other — so two flushes overlapping is the
 * ordinary case, not a corner one. Overlapped, they each replay the same
 * items (a wasted duplicate round trip, idempotent only because every
 * current caller mints a docId) and each finish by rewriting the queue.
 *
 * Chained, the second waits, re-reads, and finds the first's work already
 * retired. A rejected flush must not break the chain for every later one,
 * so both arms continue it.
 */
let flushChain: Promise<unknown> = Promise.resolve();

async function withCrossTabQueueLock<T>(
  uid: string,
  fn: () => Promise<T>
): Promise<T> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  if (locks && typeof locks.request === "function") {
    return (await locks.request(`tropos:offline-queue:${uid}`, () =>
      fn()
    )) as T;
  }
  return fn();
}

/** Immediately retire a single item id from the latest stored queue so a
 *  mid-flush tab close cannot replay already-landed writes on restart. */
function retireQueueItem(uid: string, id: string) {
  const current = queueForUpdate();
  const next = current.filter((entry) => entry.uid !== uid || entry.id !== id);
  if (next.length !== current.length) {
    saveQueue(next);
  }
}

/**
 * Flush queued writes for `uid`. Items belonging to other uids are
 * left in the queue for the next time that user signs back in.
 * Returns the count successfully flushed.
 */
export function flushQueue(db: Firestore, uid: string): Promise<number> {
  const run = () => withCrossTabQueueLock(uid, () => flushQueueOnce(db, uid));
  const result = flushChain.then(run, run);
  // Swallow only for the CHAIN's copy — the returned promise still
  // rejects for the caller.
  flushChain = result.catch(() => {});
  return result;
}

/** The documents whose save this account's server refused for good. */
function refusedDocuments(queue: QueuedWrite[], uid: string): Set<string> {
  return new Set(
    queue
      .filter(
        (item) =>
          item.uid === uid && item.durable && item.failed && item.refused
      )
      .map((item) => `${item.collectionPath}/${item.docId}`)
  );
}

/**
 * Remove what was refused for good, with every change queued behind it to
 * the same document: applied on its own, a meal's Undo would create a meal
 * that is only a deletion stamp. A discarded workout also retires its
 * finished-session draft, which would otherwise wait for a save that
 * cannot come. Chained behind any flush in flight, so the two never see
 * different queues. Resolves to the number of records discarded.
 *
 * `target` (`QueuedChange`) discards that one and leaves the rest.
 */
export function discardRefusedSaves(
  uid: string,
  target?: string
): Promise<number> {
  const run = () =>
    withCrossTabQueueLock(uid, async () => {
      const queue = queueForUpdate();
      const every = refusedDocuments(queue, uid);
      const refused =
        target === undefined
          ? every
          : new Set([target].filter((one) => every.has(one)));
      if (refused.size === 0) return 0;
      const discarded = queue.filter(
        (item) =>
          item.uid === uid &&
          refused.has(`${item.collectionPath}/${item.docId}`)
      );
      if (
        !writeJson(
          QUEUE_KEY,
          queue.filter((item) => !discarded.includes(item))
        )
      )
        throw new Error("Couldn’t update this phone. Try again.");
      notifyQueue();
      const completions = discarded
        .filter((item) => item.workoutCompletion)
        .map(
          (item) =>
            (decode(item.data) as { completionId?: unknown }).completionId
        )
        .filter((id): id is string => typeof id === "string");
      if (completions.length > 0) {
        const { clearCompletedWorkoutDraft } =
          await import("@/hooks/useWorkoutDraft");
        for (const id of completions) clearCompletedWorkoutDraft(uid, id);
      }
      return refused.size;
    });
  const result = flushChain.then(run, run);
  flushChain = result.catch(() => {});
  return result;
}

async function flushQueueOnce(db: Firestore, uid: string): Promise<number> {
  const queue = getQueue();
  if (queue.length === 0) return 0;

  let flushed = 0;
  // Documents with a save the rules refused for good still queued against
  // them. A later write to the same document waits behind it (a meal's
  // Undo behind its create, a session's notes behind its save); a write to
  // any other document goes ahead. Stopping at the refusal, as every
  // failure once did, left everything queued behind it unsynced, on every
  // flush, for good.
  const refused = new Set<string>();
  // Documents whose best-effort write failed in a way a later flush can
  // land. A later write to the same document waits, as behind a refusal:
  // the merges here carry whole figures (a day's log, a session's notes),
  // so one landing first was overwritten by the older one on the next
  // flush. Other documents go ahead.
  const waiting = new Set<string>();
  const { auth } = await import("@/lib/firebase");

  for (const item of queue) {
    // Not our user's item — leave it for the next time that user signs in.
    if (item.uid !== uid) continue;
    const target = item.docId ? `${item.collectionPath}/${item.docId}` : null;
    if (target && (refused.has(target) || waiting.has(target))) continue;
    try {
      // A queued flush can start after sign-out, or resume after another
      // account signs in while an earlier write awaits acknowledgement.
      // Check the live identity for EVERY write.
      if (auth.currentUser?.uid !== uid) break;
      if (item.durable && !navigator.onLine) break;
      const decoded = decode(item.data) as Record<string, unknown>;
      const payload = { ...decoded, _offlineCreatedAt: item.timestamp };
      if (item.docId) {
        const docRef = doc(db, item.collectionPath, item.docId);
        if (item.workoutCompletion) {
          await commitWorkoutCompletion(
            db,
            uid,
            item.docId,
            payload,
            item.workoutCompletion.programme,
            // The finish screen may be gone. Invalidate with the workout
            // commit, never leave a create queued just for a cache retry:
            // deleting that saved workout must not let a retry restore it.
            { invalidateRecords: true }
          );
        } else if (item.durable && !item.merge) {
          // An imported workout (`bulkImportWrite.ts`, offline) lands with
          // the best-lift map marked stale, so the next session rebuilds it
          // from a history that holds it.
          const invalidateRecords =
            item.collectionPath === `users/${uid}/workouts`
              ? (await import("./liftRecordsCache")).invalidateLiftRecords
              : null;
          // A run added from Apple Health (Run31) that the person has
          // removed since, here or on another phone, stays removed: its id
          // is the workout's, so the account's note of it names this add.
          const workoutId =
            item.collectionPath === `users/${uid}/runs`
              ? healthWorkoutIdOf(item.docId)
              : null;
          await runTransaction(db, async (transaction) => {
            const current = await transaction.get(docRef);
            const health = workoutId
              ? await transaction.get(
                  doc(db, "users", uid, "settings", "healthKit")
                )
              : null;
            if (auth.currentUser?.uid !== uid)
              throw new Error("Sign in again to sync your changes.");
            // An ambiguous acknowledgement must not overwrite later diary edits.
            if (current.exists()) return;
            if (
              workoutId &&
              Object.hasOwn(health?.data()?.runImportRemoved ?? {}, workoutId)
            )
              return;
            transaction.set(docRef, payload);
            invalidateRecords?.(transaction, uid);
          });
        } else {
          await setDoc(docRef, payload, item.merge ? { merge: true } : {});
        }
      } else {
        await addDoc(collection(db, item.collectionPath), payload);
      }
      if (
        item.workoutCompletion &&
        auth.currentUser?.uid === uid &&
        typeof decoded.completionId === "string"
      ) {
        const { clearCompletedWorkoutDraft } =
          await import("@/hooks/useWorkoutDraft");
        if (auth.currentUser?.uid === uid)
          clearCompletedWorkoutDraft(uid, decoded.completionId);
      }
      if (
        item.durable &&
        !item.merge &&
        item.collectionPath === `users/${uid}/runs` &&
        item.docId
      ) {
        for (const listener of syncedRunListeners) {
          try {
            listener({ uid, runId: item.docId });
          } catch (error) {
            logger.warn("[OfflineQueue] synced-run listener failed", error);
          }
        }
      }
      // Checkpoint immediately by subtracting this single id from the latest
      // stored queue so items queued mid-flush stay intact and a tab close
      // cannot replay already-landed items.
      retireQueueItem(uid, item.id);
      flushed++;
    } catch (e) {
      captureError(
        e instanceof Error ? e : new Error("OfflineQueue flush failed"),
        "network",
        { collectionPath: item.collectionPath, docId: item.docId }
      );
      const forGood = refusedForGood(e);
      if (item.durable) {
        // Kept, and shown as needing attention: the person's record.
        const latest = readQueue()?.map((entry) =>
          entry.uid === uid && entry.id === item.id
            ? { ...entry, failed: true, refused: forGood }
            : entry
        );
        if (latest && writeJson(QUEUE_KEY, latest)) notifyQueue();
        // Preserve create → undo ordering across a failed reconnect: a
        // write that may land later holds back everything behind it.
        if (!forGood) break;
        if (target) refused.add(target);
      } else if (forGood) {
        // A best-effort write no flush can land, retried on every one.
        retireQueueItem(uid, item.id);
      } else if (target) {
        waiting.add(target);
      }
    }
  }

  return flushed;
}

export async function safeSave(
  db: Firestore,
  uid: string,
  collectionPath: string,
  data: Record<string, unknown>
): Promise<void> {
  // Strip undefined up front so the SAME clean payload is used whether
  // the write goes online now or is queued for later. Without this an
  // optional-field payload threw "Unsupported field value: undefined"
  // online, fell into the catch, queued, then threw again on every
  // flush — stuck in the queue forever.
  const clean = stripUndefined(data);
  // CORE-01: mint a stable document id CLIENT-side and setDoc it, rather
  // than addDoc (which asks the server for a fresh random id on every
  // attempt). An ambiguous online failure — request sent, response
  // lost — then queues the SAME id; the flush re-sets that id, so the
  // retry is idempotent instead of creating a duplicate record. The id
  // rides through the queue as `docId`, so an online-then-queued round
  // trip reuses one identity end to end.
  const docId = doc(collection(db, collectionPath)).id;
  if (navigator.onLine) {
    try {
      await setDoc(doc(db, collectionPath, docId), clean);
      return;
    } catch (e) {
      // Queued, a refusal would be retried on every flush and reported to
      // the caller as saved.
      if (refusedForGood(e)) throw e;
      logger.error("[OfflineQueue] safeSave failed, queuing offline", e);
    }
  }
  queueWrite(uid, collectionPath, clean, docId);
}

export async function safeMerge(
  db: Firestore,
  uid: string,
  collectionPath: string,
  docId: string,
  data: Record<string, unknown>
): Promise<void> {
  const clean = stripUndefined(data);
  if (navigator.onLine) {
    try {
      await setDoc(doc(db, collectionPath, docId), clean, { merge: true });
      return;
    } catch (e) {
      // As in safeSave: the caller hears a refusal rather than "saved".
      if (refusedForGood(e)) throw e;
      logger.error("[OfflineQueue] safeMerge failed, queuing offline", e);
    }
  }
  queueWrite(uid, collectionPath, clean, docId, true);
}

// Module-load `online` auto-flush removed — `AppRoutes` in App.tsx
// runs `flushQueue(db, user.uid)` whenever the auth user changes
// AND on the `online` event, with the proper uid in scope. Keeping
// the module-level listener as well would race the AppRoutes effect
// and (worse) flush with no uid — defeating the partitioning above.
