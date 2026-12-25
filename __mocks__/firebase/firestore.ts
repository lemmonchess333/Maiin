/**
 * `firebase/firestore` — the ONE mock (ADR-0009).
 *
 * Vitest resolves `vi.mock("firebase/firestore")` with no factory to this
 * file (node-module mocks live in a `__mocks__` folder adjacent to
 * `node_modules`). Every suite that needs Firestore should use the bare
 * form and drive data through `src/test/firestoreHarness.ts` — NOT write
 * another inline factory.
 *
 * This file is only the SDK-shaped surface; all behaviour lives in
 * `src/test/firestoreFake.ts`, which is plain TS and independently tested.
 */
import {
  firestoreFake,
  FakeFirestoreError,
  sentinels,
  FakeTimestamp,
  type CollectionRef,
  type Constraint,
  type DocRef,
  type WhereOp,
  isDocRef,
} from "../../src/test/firestoreFake";

/* ── refs ──────────────────────────────────────────────────────────── */

/** `collection(db, "users", uid, "meals")` — the leading db arg is inert. */
export function collection(_db: unknown, ...segments: string[]): CollectionRef {
  const path = segments.join("/");
  return {
    __kind: "collection",
    path,
    id: segments[segments.length - 1],
    constraints: [],
  };
}

export function collectionGroup(_db: unknown, id: string): CollectionRef {
  return { __kind: "collection", path: id, id, group: true, constraints: [] };
}

export function doc(dbOrCollection: unknown, ...segments: string[]): DocRef {
  // Two call shapes: doc(db, "users", uid) and doc(collectionRef[, id]).
  if (
    dbOrCollection &&
    (dbOrCollection as CollectionRef).__kind === "collection"
  ) {
    const parent = dbOrCollection as CollectionRef;
    const id = segments[0] ?? firestoreFake.nextId();
    return { __kind: "doc", path: `${parent.path}/${id}`, id };
  }
  // `id` is the last path SEGMENT, not the last argument — the real SDK
  // accepts a whole slash-separated path as one argument
  // (`doc(db, "users/u1/checkins/2026-07-06")`), and taking the last
  // argument would hand that entire string back as the id.
  const path = segments.join("/");
  const parts = path.split("/");
  return { __kind: "doc", path, id: parts[parts.length - 1] };
}

/* ── query building ────────────────────────────────────────────────── */

export function query(ref: CollectionRef, ...cs: Constraint[]): CollectionRef {
  return { ...ref, constraints: [...ref.constraints, ...cs.filter(Boolean)] };
}

export function where(field: string, op: WhereOp, value: unknown): Constraint {
  return { kind: "where", field, op, value };
}

export function orderBy(
  field: string,
  dir: "asc" | "desc" = "asc"
): Constraint {
  return { kind: "orderBy", field, dir };
}

export function limit(count: number): Constraint {
  return { kind: "limit", count };
}

export function startAfter(cursor: unknown): Constraint {
  return { kind: "startAfter", cursor };
}

export function documentId(): string {
  return "__name__";
}

/* ── reads ─────────────────────────────────────────────────────────── */

export async function getDoc(ref: DocRef) {
  firestoreFake.failIfArmed("getDoc", ref.path);
  // Snapshot NOW, deliver when released — see `maybeDefer`. Pass-through
  // unless the test called `deferReads()`.
  return firestoreFake.maybeDefer(ref.path, firestoreFake.docSnap(ref));
}

/** The fake's normal reads are server reads; cache is a separate store. */
export async function getDocFromServer(ref: DocRef) {
  return getDoc(ref);
}

export async function getDocs(ref: CollectionRef) {
  firestoreFake.failIfArmed("getDocs", ref.path);
  /* Offline, the SDK answers getDocs from the device's cache rather than
     failing, and says so in `metadata.fromCache`. A test models that with
     `setSnapshotMetadata`, as it does for a listener. */
  const snapshot = Object.assign(firestoreFake.querySnap(ref), {
    metadata: firestoreFake.snapshotMetadata.get(ref.path) ?? {
      fromCache: false,
      hasPendingWrites: false,
    },
  });
  return firestoreFake.maybeDefer(ref.path, snapshot);
}

/** Server-only query read, the collection twin of `getDocFromServer`: the
 *  fake's normal reads ARE server reads, so it is `getDocs`, and it shares
 *  `getDocs`' failure injection and deferral. */
export async function getDocsFromServer(ref: CollectionRef) {
  return getDocs(ref);
}

/**
 * Cache-only read. The fake models a COLD cache: it always rejects with
 * Firestore's `unavailable`, which is what the real SDK does for a
 * document the client has never seen.
 *
 * That is the honest default rather than a convenience. Both app call
 * sites (`auth.tsx` profile hydration, `useProgram`) use this for an
 * instant first paint and then read the SERVER anyway — so a fake that
 * answered from the store would let the cache branch satisfy the test
 * and leave the server path, the one that must be correct, unexercised.
 *
 * A suite that needs the cache-HIT branch should say so by adding a
 * priming hook here; nothing needs it yet, so it isn't built.
 */
export async function getDocFromCache(ref: DocRef) {
  firestoreFake.failIfArmed("getDoc", ref.path);
  const cached = firestoreFake.peekCache(ref.path);
  if (cached === undefined) {
    // Cold cache — what the real SDK does for a document this client has
    // never seen. Still the DEFAULT, so nothing changes for the suites
    // that rely on the miss path; a warm cache is opt-in via seedCache().
    throw new FakeFirestoreError(
      "unavailable",
      `[firestoreFake] cold cache: ${ref.path} is not cached`
    );
  }
  return {
    id: ref.id,
    ref,
    exists: () => true,
    data: () => ({ ...cached }),
    get: (field: string) => cached[field],
  };
}

/**
 * A query of the phone's copy: the documents seeded into the cache under the
 * collection, none when it is cold, and never an error, as the SDK answers
 * one. The query's own filters and order are not applied.
 */
export async function getDocsFromCache(ref: CollectionRef) {
  const docs = firestoreFake.peekCacheUnder(ref.path);
  return {
    empty: docs.length === 0,
    size: docs.length,
    docs,
    forEach: (cb: (doc: (typeof docs)[number]) => void) => docs.forEach(cb),
  };
}

export async function getCountFromServer(ref: CollectionRef) {
  firestoreFake.failIfArmed("getCount", ref.path);
  const snap = firestoreFake.querySnap(ref);
  return { data: () => ({ count: snap.size }) };
}

/**
 * Live listener. Supports both call shapes the app uses:
 *   onSnapshot(ref, next, error?)
 *   onSnapshot(ref, { next, error })
 */
export function onSnapshot(
  ref: DocRef | CollectionRef,
  a: unknown,
  b?: unknown,
  c?: unknown
): () => void {
  // Match the SDK overload used by metadata-sensitive privacy listeners.
  const withOptions =
    a != null && typeof a === "object" && "includeMetadataChanges" in a;
  const includeMetadataChanges =
    withOptions &&
    (a as { includeMetadataChanges?: boolean }).includeMetadataChanges === true;
  if (withOptions) {
    a = b;
    b = c;
  }
  const next =
    typeof a === "function"
      ? (a as (snap: unknown) => void)
      : ((a as { next?: (s: unknown) => void })?.next ?? (() => {}));
  const onError =
    typeof b === "function"
      ? (b as (e: unknown) => void)
      : (a as { error?: (e: unknown) => void })?.error;

  // The SDK ends a listener that errors: nothing reaches it afterwards,
  // and the app has to subscribe again. A fake that kept delivering would
  // let a later write revive it, which no device does.
  let ended = false;
  // What this listener was last given, for the SDK's `docChanges()`: the
  // documents added, changed or gone since, and none for a snapshot whose
  // metadata alone moved.
  let given = new Map<string, string>();
  return firestoreFake.addListener({
    ref,
    includeMetadataChanges,
    fire: () => {
      if (ended) return;
      try {
        firestoreFake.failIfArmed("onSnapshot", ref.path);
        const snapshot = isDocRef(ref)
          ? firestoreFake.docSnap(ref)
          : firestoreFake.querySnap(ref);
        // Harness reads are authoritative unless a test supplies a cache
        // snapshot explicitly through its own controlled listener.
        const before = given;
        if ("docs" in snapshot)
          given = new Map(
            snapshot.docs.map((d) => [d.id, JSON.stringify(d.data())])
          );
        const after = given;
        next(
          Object.assign(snapshot, {
            ...("docs" in snapshot && {
              docChanges: () => [
                ...[...after]
                  .filter(([id, data]) => before.get(id) !== data)
                  .map(([id]) => ({
                    type: before.has(id) ? "modified" : "added",
                    doc: snapshot.docs.find((d) => d.id === id),
                  })),
                ...[...before.keys()]
                  .filter((id) => !after.has(id))
                  .map((id) => ({ type: "removed", doc: { id } })),
              ],
            }),
            metadata: firestoreFake.snapshotMetadata.get(ref.path) ?? {
              fromCache: false,
              hasPendingWrites: false,
            },
          })
        );
      } catch (err) {
        ended = true;
        onError?.(err);
      }
    },
  });
}

/* ── writes ────────────────────────────────────────────────────────── */

export async function setDoc(
  ref: DocRef,
  data: Record<string, unknown>,
  opts?: { merge?: boolean }
): Promise<void> {
  firestoreFake.failIfArmed("setDoc", ref.path);
  // Lands now unless the test is holding writes — see `deferWrites`.
  return firestoreFake.maybeDeferWrite(ref.path, () =>
    firestoreFake.setDoc(ref, data, opts)
  );
}

export async function addDoc(
  ref: CollectionRef,
  data: Record<string, unknown>
): Promise<DocRef> {
  firestoreFake.failIfArmed("addDoc", ref.path);
  // The id is minted at ISSUE time even when the write is held, so the
  // returned ref is the same one the caller would have got online.
  const id = firestoreFake.nextId();
  const docRef: DocRef = { __kind: "doc", path: `${ref.path}/${id}`, id };
  await firestoreFake.maybeDeferWrite(docRef.path, () =>
    firestoreFake.setDoc(docRef, data)
  );
  return docRef;
}

export async function updateDoc(
  ref: DocRef,
  data: Record<string, unknown>
): Promise<void> {
  firestoreFake.failIfArmed("updateDoc", ref.path);
  // Held writes carry their throw too: `updateDoc` on a missing document
  // rejects on release rather than at issue, which is the shape the real
  // SDK gives an in-flight write that turns out to be invalid.
  return firestoreFake.maybeDeferWrite(ref.path, () =>
    firestoreFake.updateDoc(ref, data)
  );
}

export async function deleteDoc(ref: DocRef): Promise<void> {
  firestoreFake.failIfArmed("deleteDoc", ref.path);
  return firestoreFake.maybeDeferWrite(ref.path, () =>
    firestoreFake.deleteDoc(ref)
  );
}

/**
 * Transactions run the callback ONCE against live data — enough to exercise
 * read-modify-write logic. Contention/retry is deliberately not simulated;
 * a test that needs it should say so explicitly rather than rely on the fake.
 */
export async function runTransaction<T>(
  _db: unknown,
  fn: (tx: {
    get: (ref: DocRef) => Promise<ReturnType<typeof firestoreFake.docSnap>>;
    set: (
      ref: DocRef,
      data: Record<string, unknown>,
      opts?: { merge?: boolean }
    ) => void;
    update: (ref: DocRef, data: Record<string, unknown>) => void;
    delete: (ref: DocRef) => void;
  }) => Promise<T>
): Promise<T> {
  const batch = writeBatch(_db);
  const result = await fn({
    get: (ref) => getDoc(ref),
    set: (ref, data, opts) => {
      batch.set(ref, data, opts);
    },
    update: (ref, data) => {
      batch.update(ref, data);
    },
    delete: (ref) => {
      batch.delete(ref);
    },
  });
  await batch.commit();
  return result;
}

export function writeBatch(_db?: unknown) {
  const ops: (() => void)[] = [];
  const batch = {
    set: (
      ref: DocRef,
      data: Record<string, unknown>,
      opts?: { merge?: boolean }
    ) => {
      ops.push(() => firestoreFake.setDoc(ref, data, opts));
      return batch;
    },
    update: (ref: DocRef, data: Record<string, unknown>) => {
      ops.push(() => firestoreFake.updateDoc(ref, data));
      return batch;
    },
    delete: (ref: DocRef) => {
      ops.push(() => firestoreFake.deleteDoc(ref));
      return batch;
    },
    commit: async () => {
      // Fail BEFORE applying anything: a real batch is atomic, so a
      // rejected commit must leave the store untouched. Applying then
      // throwing would let a rollback test pass against a store that
      // had already been mutated.
      firestoreFake.failIfArmed("commit", "");
      const before = firestoreFake.writes.length;
      ops.forEach((op) => op());
      firestoreFake.batches.push(firestoreFake.writes.slice(before));
    },
  };
  return batch;
}

/* ── field sentinels + Timestamp ───────────────────────────────────── */

export const serverTimestamp = sentinels.serverTimestamp;
export const deleteField = sentinels.deleteField;
export const increment = sentinels.increment;
export const arrayUnion = sentinels.arrayUnion;
export const arrayRemove = sentinels.arrayRemove;
export const Timestamp = FakeTimestamp;

/* ── init surface (imported by src/lib/firebase.ts at module load) ─── */

export function initializeFirestore(): Record<string, never> {
  return {};
}
export function getFirestore(): Record<string, never> {
  return {};
}
export function persistentLocalCache(): Record<string, never> {
  return {};
}
export function persistentMultipleTabManager(): Record<string, never> {
  return {};
}
export function persistentSingleTabManager(): Record<string, never> {
  return {};
}
export function memoryLocalCache(): Record<string, never> {
  return {};
}
export function connectFirestoreEmulator(): void {}
/** The fake has no server, so nothing is ever waiting to be sent. */
export async function waitForPendingWrites(): Promise<void> {}
/** The fake keeps no device copy to clear; it counts the requests. */
export async function clearIndexedDbPersistence(): Promise<void> {
  firestoreFake.persistenceClears += 1;
}
