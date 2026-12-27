import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  commandOutboxVersion,
  outboxLength,
  subscribeCommandOutbox,
} from "@/features/program/commandOutbox";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import {
  queuedWritesVersion,
  subscribeQueuedWrites,
  unsyncedCounts,
} from "@/lib/offlineQueue";

/** Everything that can hold a change back: the queue of saves and the plan's
 *  own outbox, from this tab and any other. */
function subscribe(listener: () => void): () => void {
  const stops = [
    subscribeQueuedWrites(listener),
    subscribeCommandOutbox(listener),
  ];
  window.addEventListener("storage", listener);
  return () => {
    stops.forEach((stop) => stop());
    window.removeEventListener("storage", listener);
  };
}

/** Moves on whenever either queue does, so a list read from them is read
 *  again then and only then. */
export function useUnsyncedVersion(): string {
  return useSyncExternalStore(
    subscribe,
    () => `${queuedWritesVersion()}:${commandOutboxVersion()}`
  );
}

/** How long an online change waits on this phone before the line says so. A
 *  meal deleted online goes through the durable queue and syncs in well
 *  under a second, and saying so flashed the banner for half a second each
 *  time (owner's recording, 29 November 2026). Two seconds is a Tropos
 *  heuristic: past the one second people notice as a wait, so a change that
 *  has not synced by then is worth naming. */
const HOLD_MS = 2000;

/**
 * Whether the line is due while changes are queued. It is due at once when
 * there is something to act on or the phone is offline (`showNow`), and
 * otherwise once the changes have waited `HOLD_MS`. Once shown it stays
 * until the queue empties, so coming back online never hides it for the
 * length of the hold.
 *
 * React's adjust-state-while-rendering pattern for the latch and the reset,
 * as in `useArrivedAfterLoading`; only the hold's timer sets state from an
 * effect.
 */
function useDue(pending: boolean, showNow: boolean): boolean {
  const [due, setDue] = useState(false);
  if (!pending && due) setDue(false);
  if (pending && showNow && !due) setDue(true);
  useEffect(() => {
    if (!pending || due) return;
    const id = window.setTimeout(() => setDue(true), HOLD_MS);
    return () => window.clearTimeout(id);
  }, [pending, due]);
  return pending && (due || showNow);
}

export type SyncState =
  /** No connection, with what is saved on the phone. */
  | { is: "offline"; count: number }
  /** Online, and still going. */
  | { is: "syncing"; count: number }
  /** Tried and not landed, or refused: something for the person to do. */
  | { is: "failed"; count: number }
  | { is: "back" };

/** What the line at the top says of this account's changes, or null when
 *  there is nothing to say. */
export function useSyncState(uid: string | null): SyncState | null {
  const { isOnline, wasOffline } = useOnlineStatus();
  const getSnapshot = useCallback(() => {
    // One string, so an unrelated write to the store draws nothing again.
    if (!uid) return "0:0";
    const { waiting, failed, refused } = unsyncedCounts(uid);
    return `${waiting + outboxLength(uid)}:${failed + refused}`;
  }, [uid]);
  const [waiting, stuck] = useSyncExternalStore(subscribe, getSnapshot)
    .split(":")
    .map(Number);
  const count = waiting + stuck;
  const due = useDue(count > 0, !isOnline || stuck > 0);
  if (!isOnline) return { is: "offline", count };
  if (due)
    return stuck > 0
      ? { is: "failed", count: stuck }
      : { is: "syncing", count };
  return wasOffline && count === 0 ? { is: "back" } : null;
}
