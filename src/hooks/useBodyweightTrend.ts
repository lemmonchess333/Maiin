import { useCallback, useMemo } from "react";
import { useUid } from "@/lib/auth";
import { fetchBodyweightLogs, type BodyweightLog } from "@/lib/api";
import {
  keepStream,
  lingerStream,
  onceEach,
  registerSharedStreamReset,
} from "@/lib/sharedStreamRegistry";
import { useSharedRead } from "@/hooks/useSharedRead";
import { calculateEMA } from "@/utils/weightTrend";

export type WeightTrendPoint = { date: string; actual: number; trend: number };

const EMPTY_LOGS: BodyweightLog[] = [];

interface WeightStoreSnapshot {
  loaded: boolean;
  entries: BodyweightLog[];
  /** The last read threw: what is shown is older, or nothing. */
  failed: boolean;
}

const PENDING_WEIGHT: WeightStoreSnapshot = {
  loaded: false,
  entries: EMPTY_LOGS,
  failed: false,
};

const askingAgain = onceEach<WeightStoreSnapshot>(
  (snapshot) => snapshot.failed,
  // Older weigh-ins stay up; none at all is not "no weigh-ins".
  ({ entries }) => ({ loaded: entries.length > 0, entries, failed: false })
);

interface SharedWeightStore {
  uid: string;
  gen: number;
  inFlight: boolean;
  snapshot: WeightStoreSnapshot;
  listeners: Set<() => void>;
  onWeightChanged: () => void;
}

const sharedWeightStores = new Map<string, SharedWeightStore>();

registerSharedStreamReset(() => {
  for (const store of sharedWeightStores.values()) {
    store.gen += 1;
    if (typeof window !== "undefined") {
      window.removeEventListener(
        "tropos:weight-changed",
        store.onWeightChanged
      );
    }
    store.listeners.clear();
  }
  sharedWeightStores.clear();
});

function emitWeightStore(store: SharedWeightStore) {
  for (const listener of store.listeners) listener();
}

function loadWeightStore(store: SharedWeightStore, force: boolean) {
  if (store.inFlight && !force) return;
  const myGen = ++store.gen;
  store.inFlight = true;
  fetchBodyweightLogs(store.uid)
    .then((entries) => {
      if (store.gen !== myGen) return;
      store.inFlight = false;
      store.snapshot = { loaded: true, entries, failed: false };
      emitWeightStore(store);
    })
    .catch(() => {
      if (store.gen !== myGen) return;
      store.inFlight = false;
      store.snapshot = {
        loaded: true,
        entries: store.snapshot.entries,
        failed: true,
      };
      emitWeightStore(store);
    });
}

function subscribeWeightStore(
  uid: string | null,
  enabled: boolean,
  listener: () => void
): () => void {
  if (!enabled || !uid) return () => {};
  let store = sharedWeightStores.get(uid);
  if (!store) {
    const created: SharedWeightStore = {
      uid,
      gen: 0,
      inFlight: false,
      snapshot: PENDING_WEIGHT,
      listeners: new Set(),
      onWeightChanged: () => loadWeightStore(created, true),
    };
    window.addEventListener("tropos:weight-changed", created.onWeightChanged);
    sharedWeightStores.set(uid, created);
    store = created;
  }
  const bound = store;
  /* These weigh-ins are read once, not listened to, so a screen that comes
     back is shown the ones it left and reads them again behind that: one
     added on another phone still arrives. */
  const returning = keepStream(bound);
  bound.listeners.add(listener);
  if (
    returning ||
    bound.snapshot.failed ||
    (!bound.snapshot.loaded && !bound.inFlight)
  ) {
    if (bound.snapshot.failed) {
      bound.snapshot = askingAgain(bound.snapshot);
      emitWeightStore(bound);
    }
    loadWeightStore(bound, false);
  }
  return () => {
    bound.listeners.delete(listener);
    if (bound.listeners.size > 0 || sharedWeightStores.get(uid) !== bound)
      return;
    const close = () => {
      bound.gen += 1;
      window.removeEventListener(
        "tropos:weight-changed",
        bound.onWeightChanged
      );
      if (sharedWeightStores.get(uid) === bound) {
        sharedWeightStores.delete(uid);
      }
    };
    if (bound.snapshot.failed) close();
    else lingerStream(bound, uid, close);
  };
}

function getWeightStoreSnapshot(
  uid: string | null,
  enabled: boolean
): WeightStoreSnapshot {
  if (!enabled || !uid) return PENDING_WEIGHT;
  return sharedWeightStores.get(uid)?.snapshot ?? PENDING_WEIGHT;
}

/**
 * Weigh-ins as the smoothed trend, oldest first: invalid weights dropped,
 * one reading per day (the last), then the EMA. The weight chart and the
 * Analytics overview's Body weight row both read this, so the figure the
 * row quotes is the one the chart draws.
 */
export function weightTrendPoints(
  entries: readonly BodyweightLog[]
): WeightTrendPoint[] {
  const byDate = new Map<string, { date: string; weight: number }>();
  for (const e of entries) {
    if (!(e.weight > 0) || !Number.isFinite(e.weight)) continue;
    byDate.set(e.date, { date: e.date, weight: e.weight });
  }
  return calculateEMA([...byDate.values()]);
}

/** The signed-in user's weigh-ins and their trend, deduplicated across concurrent views. */
export function useBodyweightTrend(enabled = true) {
  const uid = useUid();
  const subscribe = useCallback(
    (listener: () => void) => subscribeWeightStore(uid, enabled, listener),
    [uid, enabled]
  );
  const getSnapshot = useCallback(
    () => getWeightStoreSnapshot(uid, enabled),
    [uid, enabled]
  );
  const snapshot = useSharedRead(subscribe, getSnapshot, askingAgain);

  const entries = enabled && uid ? snapshot.entries : EMPTY_LOGS;
  const points = useMemo(() => weightTrendPoints(entries), [entries]);
  const refresh = useCallback(() => {
    const store = uid ? sharedWeightStores.get(uid) : undefined;
    if (!store) return;
    if (store.snapshot.failed) {
      store.snapshot = askingAgain(store.snapshot);
      emitWeightStore(store);
    }
    loadWeightStore(store, true);
  }, [uid]);
  return {
    entries,
    points,
    loading: !!uid && enabled && !snapshot.loaded,
    /** The read failed with nothing to show: not the same as no weigh-ins.
     *  One that failed over older weigh-ins keeps them up. */
    failed: snapshot.failed && entries.length === 0,
    /** Reads the weigh-ins again. */
    refresh,
  };
}
