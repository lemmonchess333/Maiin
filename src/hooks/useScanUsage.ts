import { useCallback, useSyncExternalStore } from "react";
import { scanQuotaDayKey, nextScanQuotaReset } from "@/lib/scanQuotaDay";
import { doc, onSnapshot, type Unsubscribe } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useUid } from "@/lib/auth";
import { useSubscription } from "@/lib/subscription";
import { DAILY_AI_LIMITS } from "@/lib/subscription";

/**
 * F1b — per-action daily AI scan usage hook.
 *
 * Reads `scanUsage/{uid}` which the server writes to via
 * `functions/lib/aiScanQuota.js`. The doc shape is
 *   {
 *     text_ai:  { day: "YYYY-MM-DD", count: number },
 *     image_ai: { day: "YYYY-MM-DD", count: number },
 *   }
 * where `day` is the UTC day the count belongs to (src/lib/scanQuotaDay.ts
 * says why it is UTC).
 *
 * Default action is `image_ai` to preserve the original
 * single-counter call sites (Food page Scan Meal button). New
 * callers that want the text-AI counter pass `"text_ai"` explicitly.
 *
 * `isUnlimited` is true when the user is Pro OR trialing. Free users
 * see a per-action cap; the `limit === 0` case (free + image_ai)
 * is how callers detect Pro-only features without having to
 * duplicate the tier check.
 *
 * All concurrent callers for the same `uid` share one ref-counted
 * `onSnapshot` listener (e.g. `AiUsageSection` reads both `text_ai` and
 * `image_ai`), and tiers with `limit === 0` skip attaching a listener
 * entirely so free accounts don't pay a live Firestore subscription for
 * an unusable counter.
 */
export type AiAction = "text_ai" | "image_ai";

export interface ScanUsage {
  used: number;
  limit: number;
  remaining: number;
  loading: boolean;
  /** When the counter resets: the next 00:00 UTC, which is rarely the
   *  person's own midnight. Show it as a time of day. */
  resetDate: Date;
  /** True when user has Pro-equivalent access (paid or trialing). */
  isUnlimited: boolean;
  /** Which counter this hook instance is tracking. */
  action: AiAction;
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

function readUsedForAction(
  data: Record<string, unknown> | null,
  action: AiAction
): number {
  if (!data) return 0;
  const actionState = data[action] as
    { day?: unknown; count?: unknown } | undefined;
  if (
    actionState &&
    typeof actionState === "object" &&
    actionState.day === scanQuotaDayKey() &&
    typeof actionState.count === "number"
  ) {
    return actionState.count;
  }
  // Stale day or legacy {count, month} shape — treat as
  // fresh window. Server handles the same way on its next
  // write so client + server stay in sync.
  return 0;
}

const noopSubscribe = () => () => {};
const getIdleSnapshot = () => IDLE_STATE;

export function useScanUsage(action: AiAction = "image_ai"): ScanUsage {
  const uid = useUid();
  const { isPro, isInTrial } = useSubscription();
  const isUnlimited = isPro || isInTrial;
  const tier = isUnlimited ? "pro" : "free";
  const limit = DAILY_AI_LIMITS[tier][action];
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

  const used =
    activeUid && !docState.loading
      ? readUsedForAction(docState.data, action)
      : 0;

  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    loading: activeUid ? docState.loading : false,
    resetDate: nextScanQuotaReset(),
    isUnlimited,
    action,
  };
}
