import { useCallback, useSyncExternalStore } from "react";
import type { Unsubscribe } from "firebase/firestore";

const ACTIVE = new Set([
  "requested",
  "running",
  "failed_cleanup",
  "pending_cleanup",
  "pending_auth_deletion",
  "operator_review",
]);

export interface AccountDeletionStatus {
  confirmed: boolean;
  pending: boolean;
  completed: boolean;
  supportCode?: string;
}

const EMPTY_STATUS: AccountDeletionStatus = {
  confirmed: false,
  pending: false,
  completed: false,
  supportCode: undefined,
};

interface DeletionStoreEntry {
  snapshot: AccountDeletionStatus;
  listeners: Set<() => void>;
  disposed: boolean;
  stop?: Unsubscribe;
}

const stores = new Map<string, DeletionStoreEntry>();

function getOrCreateStore(uid: string): DeletionStoreEntry {
  let entry = stores.get(uid);
  if (entry) return entry;

  entry = {
    snapshot: EMPTY_STATUS,
    listeners: new Set(),
    disposed: false,
  };
  stores.set(uid, entry);

  // App also renders the signed-out entry screen. Load the database SDK
  // only once an authenticated account actually needs this subscription.
  void Promise.all([import("firebase/firestore"), import("@/lib/firebase")])
    .then(([{ doc, onSnapshot }, { db }]) => {
      if (entry.disposed) return;
      entry.stop = onSnapshot(
        doc(db, "accountDeletionRequests", uid),
        { includeMetadataChanges: true },
        (snapshot) => {
          if (entry.disposed) return;
          const data = snapshot.data();
          if (
            data?.status === "completed" &&
            (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)
          ) {
            return;
          }
          const status = typeof data?.status === "string" ? data.status : "";
          const next: AccountDeletionStatus = {
            confirmed: !snapshot.metadata.fromCache,
            pending: ACTIVE.has(status),
            completed: status === "completed",
            supportCode:
              typeof data?.supportCode === "string"
                ? data.supportCode
                : undefined,
          };
          if (
            entry.snapshot.confirmed === next.confirmed &&
            entry.snapshot.pending === next.pending &&
            entry.snapshot.completed === next.completed &&
            entry.snapshot.supportCode === next.supportCode
          ) {
            return;
          }
          entry.snapshot = next;
          for (const listener of entry.listeners) listener();
        },
        () => {
          // An offline/error snapshot isn't evidence that deletion has completed.
        }
      );
    })
    .catch(() => {
      // Loading failure is not evidence of completion either.
    });

  return entry;
}

function subscribeUid(uid: string, listener: () => void): () => void {
  const entry = getOrCreateStore(uid);
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0) {
      entry.disposed = true;
      entry.stop?.();
      if (stores.get(uid) === entry) stores.delete(uid);
    }
  };
}

function getUidSnapshot(uid: string | undefined): AccountDeletionStatus {
  if (!uid) return EMPTY_STATUS;
  return stores.get(uid)?.snapshot ?? EMPTY_STATUS;
}

const noopSubscribe = () => () => {};
const getEmptySnapshot = () => EMPTY_STATUS;

export function useAccountDeletionStatus(
  uid: string | undefined
): AccountDeletionStatus {
  const subscribe = useCallback(
    (listener: () => void) =>
      uid ? subscribeUid(uid, listener) : noopSubscribe(),
    [uid]
  );
  const getSnapshot = useCallback(() => getUidSnapshot(uid), [uid]);

  return useSyncExternalStore(subscribe, getSnapshot, getEmptySnapshot);
}
