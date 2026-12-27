import { recentWaterSizes, rememberWaterSize } from "@/lib/recentWaterSizes";
import { useState, useEffect, useCallback, useMemo } from "react";
import { doc, onSnapshot, type Timestamp } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { localDateString } from "@/lib/dateHelpers";
import {
  clampMl,
  resolveConsumedMl,
  resolveTargetMl,
  waterProgress,
  GLASS_ML,
  MAX_SINGLE_LOG_ML,
} from "@/lib/waterUnits";
import {
  applyWaterAction,
  drinksFromReceipts,
  flushWater,
  pendingWater,
  queueWater,
  retireSettled,
  settledWater,
  waterSyncError,
  WATER_CHANGED,
  type WaterReceipt,
} from "@/lib/waterActions";
import { readJson, scopedKey } from "@/lib/localStore";
import {
  keepStream,
  lingerStream,
  onceEach,
  registerSharedStreamReset,
} from "@/lib/sharedStreamRegistry";
import { useSharedRead } from "@/hooks/useSharedRead";
import { toast } from "@/lib/toast";
export interface WaterLog {
  ml: number;
  targetMl: number;
  updatedAt: Timestamp;
}

interface WaterStreamSnapshot {
  key: string | null;
  ml: number;
  receipts: Record<string, WaterReceipt>;
  readError: boolean;
  recordedTarget?: number;
}

const EMPTY_WATER_SNAPSHOT: WaterStreamSnapshot = {
  key: null,
  ml: 0,
  receipts: {},
  readError: false,
};

const askingAgain = onceEach<WaterStreamSnapshot>(
  (snapshot) => snapshot.readError,
  (snapshot) => ({ ...snapshot, readError: false })
);

interface SharedWaterStream {
  key: string;
  uid: string;
  day: string;
  gen: number;
  snapshot: WaterStreamSnapshot;
  listeners: Set<() => void>;
  unsubscribe: (() => void) | null;
}

const sharedWaterStreams = new Map<string, SharedWaterStream>();

registerSharedStreamReset(() => {
  for (const stream of sharedWaterStreams.values()) {
    stream.gen += 1;
    stream.unsubscribe?.();
    stream.unsubscribe = null;
    stream.listeners.clear();
  }
  sharedWaterStreams.clear();
});

/** Diagnostic/test helper: count of live shared waterLog streams currently open. */
export function activeSharedWaterStreamCount(): number {
  return sharedWaterStreams.size;
}

function emitWaterStream(stream: SharedWaterStream) {
  for (const listener of stream.listeners) listener();
}

function attachWaterStream(stream: SharedWaterStream) {
  stream.unsubscribe?.();
  stream.unsubscribe = null;
  const myGen = ++stream.gen;
  stream.unsubscribe = onSnapshot(
    doc(db, "users", stream.uid, "waterLog", stream.day),
    (snap) => {
      if (stream.gen !== myGen) return;
      const data = snap.data() ?? {};
      const receipts = data.waterReceipts ?? {};
      /* This snapshot is the proof a committed action was waiting for,
         so retire it here rather than on a timer. */
      retireSettled(stream.uid, receipts);
      stream.snapshot = {
        key: stream.key,
        ml: resolveConsumedMl(data),
        recordedTarget:
          data.targetMl != null || data.targetGlasses != null
            ? resolveTargetMl(data)
            : undefined,
        receipts,
        readError: false,
      };
      emitWaterStream(stream);
    },
    () => {
      if (stream.gen !== myGen) return;
      stream.snapshot = {
        ...stream.snapshot,
        readError: true,
      };
      emitWaterStream(stream);
    }
  );
}

function subscribeWaterStream(
  uid: string | null,
  day: string,
  listener: () => void
): () => void {
  if (!uid) return () => {};
  const key = `${uid}/${day}`;
  let stream = sharedWaterStreams.get(key);
  if (!stream) {
    stream = {
      key,
      uid,
      day,
      gen: 0,
      snapshot: EMPTY_WATER_SNAPSHOT,
      listeners: new Set(),
      unsubscribe: null,
    };
    sharedWaterStreams.set(key, stream);
  }
  const bound = stream;
  keepStream(bound);
  bound.listeners.add(listener);
  // A read that failed is asked again, whoever is still on it.
  if (!bound.unsubscribe || bound.snapshot.readError) {
    if (bound.snapshot.readError) {
      bound.snapshot = askingAgain(bound.snapshot);
      emitWaterStream(bound);
    }
    attachWaterStream(bound);
  }
  return () => {
    bound.listeners.delete(listener);
    if (bound.listeners.size > 0 || sharedWaterStreams.get(key) !== bound)
      return;
    const close = () => {
      bound.gen += 1;
      bound.unsubscribe?.();
      bound.unsubscribe = null;
      if (sharedWaterStreams.get(key) === bound) {
        sharedWaterStreams.delete(key);
      }
    };
    if (bound.snapshot.readError) close();
    else lingerStream(bound, uid, close);
  };
}

function getWaterStreamSnapshot(
  uid: string | null,
  day: string
): WaterStreamSnapshot {
  if (!uid) return EMPTY_WATER_SNAPSHOT;
  return (
    sharedWaterStreams.get(`${uid}/${day}`)?.snapshot ?? EMPTY_WATER_SNAPSHOT
  );
}

/** Opens a day's water before the card that reads it is drawn, and leaves
 *  it open for as long as one a screen has just left. */
export function warmWaterLog(uid: string, day: string): void {
  subscribeWaterStream(uid, day, () => {})();
}

function retryWaterStream(uid: string | null, day: string) {
  if (!uid) return;
  const stream = sharedWaterStreams.get(`${uid}/${day}`);
  if (!stream) return;
  attachWaterStream(stream);
}

/**
 * A day's water: its total, its drinks and the controls that change them.
 *
 * Without `date` it is today's, and follows the clock past midnight (Home's
 * card). With one it is that day's, past days included (the Food diary's
 * row for the day on screen): a drink logged to it lands in that day's
 * `waterLog/{date}` document, the same document and the same receipts a
 * drink logged on the day writes, so a phone, a second tab or the Watch
 * (W1a, writing its own day directly) all add to one total.
 *
 * Concurrent consumers for the same `(uid, day)` share one ref-counted
 * Firestore listener.
 */
export function useWaterLog(date?: string) {
  const { user, profile } = useAuth();
  const uid = user?.uid ?? null;
  const [clockDay, setToday] = useState(localDateString);
  const day = date ?? clockDay;
  const [, refresh] = useState(0);
  const currentTarget = useMemo(
    () => resolveTargetMl({ targetWaterGlasses: profile?.targetWaterGlasses }),
    [profile?.targetWaterGlasses]
  );
  useEffect(() => {
    const update = () => {
      setToday(localDateString());
      refresh((v) => v + 1);
    };
    const timer = window.setInterval(update, 30000);
    window.addEventListener(WATER_CHANGED, update);
    window.addEventListener("focus", update);
    window.addEventListener("storage", update);
    /* Connectivity is read at render time (below) to decide whether a
       queued entry is in flight or stranded, so it has to re-render when
       connectivity changes rather than waiting on the 30s interval. */
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(WATER_CHANGED, update);
      window.removeEventListener("focus", update);
      window.removeEventListener("storage", update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  const key = `${uid}/${day}`;
  const subscribe = useCallback(
    (listener: () => void) => subscribeWaterStream(uid, day, listener),
    [uid, day]
  );
  const getSnapshot = useCallback(
    () => getWaterStreamSnapshot(uid, day),
    [uid, day]
  );
  const streamSnapshot = useSharedRead(subscribe, getSnapshot, askingAgain);
  const snapshot = streamSnapshot.key === key ? streamSnapshot : null;
  const target =
    day === clockDay
      ? currentTarget
      : (snapshot?.recordedTarget ?? currentTarget);
  const readError = streamSnapshot.readError;
  const pending = uid ? pendingWater(uid) : [];
  /* Committed-but-unconfirmed actions ride alongside the pending ones,
     in queuedAt order so an undo still lands behind its drink. Once the
     snapshot carries a receipt the overlay is a no-op, so this is only
     ever load-bearing across the commit-to-snapshot gap. */
  const overlay = [...(uid ? settledWater(uid) : []), ...pending].sort(
    (a, b) => a.queuedAt - b.queuedAt
  );
  let state = snapshot?.key === key ? snapshot : { ml: 0, receipts: {} };
  for (const action of overlay.filter((a) => a.date === day)) {
    try {
      state = {
        ...state,
        ...applyWaterAction(state.ml, state.receipts, action),
      };
    } catch {
      /* A malformed stored action cannot hide the current total. */
    }
  }
  const logWater = useCallback(
    (delta: number) => {
      if (!uid || !Number.isFinite(delta)) return false;
      if (delta === 0) return true;
      /* Today's water goes to the clock's date at the tap, so a tap just
         past midnight lands on the new day. A named day's goes to that
         day, and keeps the target that day already has: today's target is
         not the one an earlier day was counted against. */
      const clock = localDateString();
      const logDate = date ?? clock;
      const action = {
        id: crypto.randomUUID(),
        date: logDate,
        delta: Math.round(delta),
        targetMl: target,
        ...(logDate !== clock ? { keepTarget: true } : {}),
        queuedAt: Date.now(),
      };
      if (!queueWater(uid, action)) {
        toast.error(
          "Couldn’t keep this water entry. Free some storage and try again."
        );
        return false;
      }
      /* No confirmation toast on a water add.
         The card is the confirmation: the number and the fill both move
         the moment you tap. An undo affordance is redundant beside a
         minus button that sits next to the plus and does the same thing
         in one tap, and a 5-second overlay covering the surface below is
         a real cost for the most repeated, most trivially reversible
         action in the app. Errors still surface — only the success
         confirmation goes. */
      if (delta > 0) rememberWaterSize(uid, Math.round(delta));
      return true;
    },
    [uid, target, date]
  );
  // Capture the document and removal ID before changing the visible
  // day. Undo may run from another day or while both writes are queued.
  const removeDrinkWithUndo = useCallback(
    (receiptId: string) => {
      if (!uid || !receiptId) return false;
      const removalId = crypto.randomUUID();
      const common = { date: day, delta: 0, targetMl: target };
      if (
        !queueWater(uid, {
          ...common,
          id: removalId,
          undoOf: receiptId,
          ...(day !== localDateString() ? { keepTarget: true } : {}),
          queuedAt: Date.now(),
        })
      )
        return false;
      const restoreId = crypto.randomUUID();
      return () =>
        queueWater(uid, {
          ...common,
          id: restoreId,
          restore: { receiptId, removalId },
          keepTarget: true,
          queuedAt: Date.now(),
        });
    },
    [uid, target, day]
  );
  const removeDrink = useCallback(
    (id: string) => removeDrinkWithUndo(id) !== false,
    [removeDrinkWithUndo]
  );
  const preferenceKey = uid ? scopedKey("tropos-water-serving", uid) : "";
  const storedServing = uid
    ? readJson<number>(preferenceKey, GLASS_ML)
    : GLASS_ML;
  const recentSizes = recentWaterSizes(uid);
  // The most recently saved drink is the repeat/correction step. This keeps
  // minus paired with a custom amount even after closing the sheet or reload.
  const preferredServing = recentSizes[0] ?? storedServing;
  const servingMl =
    Number.isFinite(preferredServing) &&
    preferredServing > 0 &&
    preferredServing <= MAX_SINGLE_LOG_ML
      ? preferredServing
      : GLASS_ML;
  return {
    /** The day these figures are for, "yyyy-MM-dd": `date`, or the clock's
     *  today, which moves past midnight on the hook's own timer. */
    day,
    ml: state.ml,
    target,
    loading: !!uid && snapshot?.key !== key,
    logWater,
    /* Derived from the same receipts the total is, and from the overlay
       too — so a drink appears in the list on the tap that logs it, not
       a round-trip later. */
    drinks: drinksFromReceipts(state.receipts),
    removeDrink,
    removeDrinkWithUndo,
    setWater: (value: number) => logWater(clampMl(value) - state.ml),
    progress: waterProgress(state.ml, target),
    servingMl,
    /* A write that is merely in flight says nothing.
       queueWater notifies before flushWater's transaction resolves, so
       every tap opens a window where the queue is non-empty. Reporting
       that window grows the card by a status line plus a 44px Retry
       button for the length of a Firestore round-trip, and items-stretch
       on the tile grid resizes the weight tile with it — a whole-row jump
       on the most repeated action in the app. The optimistic total and
       the fill are the feedback; a successful write needs no commentary.
       A write that cannot proceed does speak: a sync error, or an entry
       queued with no connection to carry it. The offline arm is
       load-bearing rather than decorative — flushWater's loop is gated on
       navigator.onLine, so without it an offline entry would sit in the
       queue indefinitely and silently. */
    syncStatus:
      readError || (uid && waterSyncError(uid))
        ? "Couldn’t sync water. Your pending entries are kept."
        : pending.length && !navigator.onLine
          ? "Saved on this device. It’ll sync when you’re back online."
          : "",
    retry: () => {
      retryWaterStream(uid, day);
      if (uid) void flushWater(uid);
    },
  };
}
