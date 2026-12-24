import { useCallback, useSyncExternalStore } from "react";
import { scanQuotaDayKey, nextScanQuotaReset } from "@/lib/scanQuotaDay";
import { doc, onSnapshot, type Unsubscribe } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useUid } from "@/lib/auth";
import { useSubscription } from "@/lib/subscription";
import { DAILY_AI_LIMITS } from "@/lib/subscription";

/**
 * How many of the day's AI reads the account has used.
 *
 * Reads `scanUsage/{uid}`, which the server writes
 * (`functions/lib/aiScanQuota.js`):
 *   { ai: { day: "YYYY-MM-DD", count: number } }
 * where `day` is the UTC day the count belongs to (src/lib/scanQuotaDay.ts
 * says why it is UTC). One count: a photo, a label and a typed meal each
 * use one read.
 *
 * Pro has a limit too, so this never says "unlimited". It did until 23
 * December 2026, and every line written for a person running low was hidden
 * from the only people who could run low.
 *
 * All concurrent callers for the same `uid` share one ref-counted
 * `onSnapshot` listener, and a plan with a limit of 0 attaches none, so a
 * free account doesn't pay a live Firestore subscription for a counter it
 * cannot use.
 */
export interface ScanUsage {
  used: number;
  /** Reads a day on the account's plan. 0 = AI is not on this plan. */
  limit: number;
  remaining: number;
  loading: boolean;
  /** When the counter resets: the next 00:00 UTC, which is rarely the
   *  person's own midnight. Show it as a time of day. */
  resetDate: Date;
  /** Pro access, paid or trialing. */
  isPro: boolean;
}

interface ScanUsageDocState {
  loading: boolean;
  data: Record<string, unknown> | null;
}

const IDLE_STATE: ScanUsageDocState = { loading: false, data: null };
const LOADING_STATE: ScanUsageDocState = { loading: true, data: null };

interface ScanUsageStoreEntry {
  state: ScanUsageDocState;
  listeners: Set<() => void>;
  stop: Unsubscribe;
}

const stores = new Map<string, ScanUsageStoreEntry>();

function getOrCreateStore(uid: string): ScanUsageStoreEntry {
  let entry = stores.get(uid);
  if (entry) return entry;

  const listeners = new Set<() => void>();
  const ref = doc(db, "scanUsage", uid);

  // Build entry before attaching onSnapshot so a synchronous snapshot delivery
  // (e.g. from local cache or test harness) can update `entry.state` safely.
  const created: ScanUsageStoreEntry = {
    state: LOADING_STATE,
    listeners,
    stop: () => {},
  };
  stores.set(uid, created);

  created.stop = onSnapshot(
    ref,
    (snap) => {
      created.state = {
        loading: false,
        data: snap.exists() ? (snap.data() as Record<string, unknown>) : null,
      };
      for (const listener of created.listeners) listener();
    },
    () => {
      // Firestore error — fail gracefully. Don't surface count
      // to UI; the action itself will be blocked by the server
      // if the quota is exhausted.
      created.state = IDLE_STATE;
      for (const listener of created.listeners) listener();
    }
  );

  entry = created;
  return entry;
}

function subscribeUid(uid: string, listener: () => void): () => void {
  const entry = getOrCreateStore(uid);
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0) {
      entry.stop();
      if (stores.get(uid) === entry) stores.delete(uid);
    }
  };
}

function readUsed(data: Record<string, unknown> | null): number {
  const state = data?.ai as { day?: unknown; count?: unknown } | undefined;
  // An earlier day's count is over: the server starts at 0 as well, on its
  // next write.
  return state?.day === scanQuotaDayKey() && typeof state.count === "number"
    ? state.count
    : 0;
}

const noopSubscribe = () => () => {};
const getIdleSnapshot = () => IDLE_STATE;

export function useScanUsage(): ScanUsage {
  const uid = useUid();
  const subscription = useSubscription();
  const isPro = subscription.isPro || subscription.isInTrial;
  const limit = DAILY_AI_LIMITS[isPro ? "pro" : "free"];
  const activeUid = uid && limit > 0 ? uid : null;

  const subscribe = useCallback(
    (listener: () => void) =>
      activeUid ? subscribeUid(activeUid, listener) : noopSubscribe(),
    [activeUid]
  );
  const getSnapshot = useCallback(
    () =>
      activeUid ? (stores.get(activeUid)?.state ?? LOADING_STATE) : IDLE_STATE,
    [activeUid]
  );

  const docState = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getIdleSnapshot
  );

  const used = activeUid && !docState.loading ? readUsed(docState.data) : 0;

  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    loading: activeUid ? docState.loading : false,
    resetDate: nextScanQuotaReset(),
    isPro,
  };
}
