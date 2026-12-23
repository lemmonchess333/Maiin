/**
 * What every saved-session reader shares.
 *
 * Runs (`savedRuns.ts`) and workouts (`savedWorkouts.ts`) are stored
 * differently: a run is windowed by when it finished and dated by when it
 * started, a workout is windowed and dated by its `date`. Each kind's module
 * owns that. What they share is the shape a reader is built from, a
 * `SavedSessionSource`, so one live engine (`useSavedSessions`) and one
 * one-shot read (`fetchSaved`) serve both, and the rules for whose rows are
 * shown, when a list counts as loaded and how sessions saved on this phone
 * join it are written once.
 */
import { getDocs, type DocumentData, type Query } from "firebase/firestore";
import { pendingDocumentWrites } from "./offlineQueue";

export type SessionCollection = "runs" | "workouts";

/** One kind of saved session, as a reader is built from it. */
export interface SavedSessionSource<T, W> {
  /** The collection under `users/{uid}`. */
  collection: SessionCollection;
  /** A stable key for a window, so a live query restarts only when the
   *  window itself changes, not when a caller rebuilds the object. */
  windowKey(window: W): string;
  /** The query for a window. It may be wider than the window. */
  query(uid: string, window: W): Query;
  /** Optional companion queries for records whose event day and write time
   *  differ. All answers are combined by document ID before parsing. */
  queries?(uid: string, window: W): readonly Query[];
  /** The documents a query returned, as sessions, dropping any that cannot
   *  be read. */
  parseDocs(docs: readonly { id: string; data: () => DocumentData }[]): T[];
  /** Whether a session belongs to the window (trims a wider query). */
  inWindow(item: T, window: W): boolean;
  /** The loaded sessions with this phone's unsynced ones laid over them,
   *  kept to the window and newest first. */
  withQueued(
    uid: string | null | undefined,
    loaded: readonly T[],
    window: W
  ): T[];
}

export function sessionQueries<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string,
  window: W
): readonly Query[] {
  const queries = source.queries?.(uid, window);
  return queries?.length ? queries : [source.query(uid, window)];
}

export function uniqueSessionDocs(
  groups: readonly (readonly { id: string; data: () => DocumentData }[])[]
): { id: string; data: () => DocumentData }[] {
  const byId = new Map<string, { id: string; data: () => DocumentData }>();
  for (const docs of groups) {
    for (const doc of docs) if (!byId.has(doc.id)) byId.set(doc.id, doc);
  }
  return [...byId.values()];
}

function pending(uid: string, collection: SessionCollection) {
  return pendingDocumentWrites(uid, `users/${uid}/${collection}`);
}

/** The sessions of this kind saved on this phone and not yet synced. */
function queuedCreates(uid: string, collection: SessionCollection): string[] {
  return pending(uid, collection)
    .filter((entry) => !entry.merge)
    .map((entry) => entry.id);
}

/** Whether this phone holds a session of this kind that has not synced. */
export function hasQueuedCreate(
  uid: string | null | undefined,
  collection: SessionCollection
): boolean {
  return !!uid && queuedCreates(uid, collection).length > 0;
}

/** Whether any write to this kind of session is still waiting to sync. */
export function hasQueuedWrites(
  uid: string | null | undefined,
  collection: SessionCollection
): boolean {
  return !!uid && pending(uid, collection).length > 0;
}

/**
 * One read of a window, for readers that do not stay subscribed. Sessions
 * saved on this phone and not yet synced are included when `uid` is the
 * signed-in account (another account has none queued here).
 */
export async function fetchSaved<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string,
  window: W
): Promise<T[]> {
  return (await fetchSavedRead(source, uid, window)).items;
}

/**
 * `fetchSaved`, saying as well whether any of its queries was answered
 * from this phone's cache rather than the server: a cached answer can be
 * missing sessions saved elsewhere.
 */
export async function fetchSavedRead<T, W>(
  source: SavedSessionSource<T, W>,
  uid: string,
  window: W
): Promise<{ items: T[]; fromCache: boolean }> {
  const queries = sessionQueries(source, uid, window);
  const answers = () => Promise.all(queries.map((q) => getDocs(q)));
  const waiting = queuedCreates(uid, source.collection);
  let snapshots = await answers();
  let docs = uniqueSessionDocs(snapshots.map((snap) => snap.docs));
  /* A session can sync while the read is on its way: the server answers
     before the save lands, and the save has left the queue by the time the
     answer is here, so it is in neither. Now that it has landed, a second
     read has it. A finish screen reads its week as its own save goes up. */
  const queued = new Set(queuedCreates(uid, source.collection));
  const read = new Set(docs.map((doc) => doc.id));
  if (waiting.some((id) => !queued.has(id) && !read.has(id))) {
    snapshots = await answers();
    docs = uniqueSessionDocs(snapshots.map((snap) => snap.docs));
  }
  const loaded = source
    .parseDocs(docs)
    .filter((item) => source.inWindow(item, window));
  return {
    items: source.withQueued(uid, loaded, window),
    fromCache: snapshots.some((snap) => snap.metadata?.fromCache === true),
  };
}
