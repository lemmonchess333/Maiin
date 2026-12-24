/**
 * Meals for a chosen span of days, fetched BY DATE.
 *
 * Analytics sliced `useMeals`, which subscribes to the newest 400 meal docs
 * ordered by `createdAt`. Four hundred is roughly two to three months for
 * someone logging four to six meals a day, so 3M / 6M / 1Y were averaged
 * over whatever part of the period happened to fit in that window. The
 * numbers stayed plausible — an average over 70 days of a 365-day period
 * looks exactly like an average over 365 — which is what made it worth
 * fixing rather than leaving.
 *
 * `days` is the whole span the caller needs, comparison window included:
 * a period and its preceding comparable period is `rangeDays * 2`.
 *
 * Meals are filtered to ACTIVE here, matching `useMeals().meals` — a
 * soft-deleted meal is not part of what you ate.
 */
import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  collection,
  onSnapshot,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { logger } from "@/lib/logger";
import {
  localDateString,
  parseLocalDate,
  rollingWindowStart,
} from "@/lib/dateHelpers";
import { activeMealDocs } from "@/lib/mealTotals";
import {
  CACHED_ANSWER_WAIT_MS,
  answerIsFinal,
  keepStream,
  lingerStream,
  registerSharedStreamReset,
} from "@/lib/sharedStreamRegistry";
import { parseMealDoc, type Meal } from "@/hooks/useMeals";
import { useLocalDateKey } from "./useLocalDateKey";

/** Stable identity so a signed-out render does not churn consumers. */
const EMPTY: Meal[] = [];
const NOOP = () => {};

interface MealsRangeSnapshot {
  answered: boolean;
  meals: Meal[];
  failed: boolean;
}

const PENDING_RANGE: MealsRangeSnapshot = {
  answered: false,
  meals: EMPTY,
  failed: false,
};

const SIGNED_OUT_RANGE: MealsRangeSnapshot = {
  answered: true,
  meals: EMPTY,
  failed: false,
};

interface SharedMealsRangeStream {
  key: string;
  uid: string;
  sinceKey: string;
  gen: number;
  snapshot: MealsRangeSnapshot;
  listeners: Set<() => void>;
  unsubscribe: (() => void) | null;
}

const sharedMealsRangeStreams = new Map<string, SharedMealsRangeStream>();

registerSharedStreamReset(() => {
  for (const stream of sharedMealsRangeStreams.values()) {
    stream.gen += 1;
    stream.unsubscribe?.();
    stream.unsubscribe = null;
    stream.listeners.clear();
  }
  sharedMealsRangeStreams.clear();
});

function emitMealsRange(stream: SharedMealsRangeStream) {
  for (const listener of stream.listeners) listener();
}

function attachMealsRange(
  stream: SharedMealsRangeStream,
  resetLoading: boolean
) {
  stream.unsubscribe?.();
  stream.unsubscribe = null;
  const myGen = ++stream.gen;
  if (resetLoading) {
    stream.snapshot = PENDING_RANGE;
    emitMealsRange(stream);
  }
  const q = query(
    collection(db, "users", stream.uid, "meals"),
    where("date", ">=", stream.sinceKey),
    orderBy("date", "desc")
  );
  /* With the metadata changes, the server saying "the cache was right" is
     an answer too, and arrives as one. */
  let wait: ReturnType<typeof setTimeout> | undefined;
  const stop = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snapshot) => {
      if (stream.gen !== myGen) return;
      const final =
        stream.snapshot.answered || answerIsFinal(snapshot.metadata?.fromCache);
      if (final) clearTimeout(wait);
      else
        wait ??= setTimeout(() => {
          if (stream.gen !== myGen) return;
          stream.snapshot = { ...stream.snapshot, answered: true };
          emitMealsRange(stream);
        }, CACHED_ANSWER_WAIT_MS);
      stream.snapshot = {
        answered: final,
        meals: activeMealDocs(
          snapshot.docs.map((d) =>
            parseMealDoc(d.id, d.data() as Record<string, unknown>)
          )
        ) as Meal[],
        failed: false,
      };
      emitMealsRange(stream);
    },
    (err) => {
      if (stream.gen !== myGen) return;
      clearTimeout(wait);
      // Settle EMPTY with failed: true so Progress shows an explicit error
      // + Retry rather than spinning forever or faking zero logged meals.
      logger.error("[useMealsInRange] subscription failed", err);
      stream.snapshot = { answered: true, meals: EMPTY, failed: true };
      emitMealsRange(stream);
    }
  );
  stream.unsubscribe = () => {
    clearTimeout(wait);
    stop();
  };
}

function subscribeMealsRange(
  uid: string | null | undefined,
  sinceKey: string,
  listener: () => void
): () => void {
  if (!uid) return () => {};
  const key = `${uid}:${sinceKey}`;
  let stream = sharedMealsRangeStreams.get(key);
  if (!stream) {
    stream = {
      key,
      uid,
      sinceKey,
      gen: 0,
      snapshot: PENDING_RANGE,
      listeners: new Set(),
      unsubscribe: null,
    };
    sharedMealsRangeStreams.set(key, stream);
  }
  const bound = stream;
  const returning = keepStream(bound);
  bound.listeners.add(listener);
  // One that failed while no screen was on it is asked again.
  if (!bound.unsubscribe || (returning && bound.snapshot.failed)) {
    attachMealsRange(bound, false);
  }
  return () => {
    bound.listeners.delete(listener);
    if (bound.listeners.size > 0 || sharedMealsRangeStreams.get(key) !== bound)
      return;
    const close = () => {
      bound.gen += 1;
      bound.unsubscribe?.();
      bound.unsubscribe = null;
      if (sharedMealsRangeStreams.get(key) === bound) {
        sharedMealsRangeStreams.delete(key);
      }
    };
    if (bound.snapshot.failed) close();
    else lingerStream(bound, uid, close);
  };
}

function getMealsRangeSnapshot(
  uid: string | null | undefined,
  sinceKey: string
): MealsRangeSnapshot {
  if (!uid) return SIGNED_OUT_RANGE;
  return (
    sharedMealsRangeStreams.get(`${uid}:${sinceKey}`)?.snapshot ?? PENDING_RANGE
  );
}

function retryMealsRange(uid: string | null | undefined, sinceKey: string) {
  if (!uid) return;
  const stream = sharedMealsRangeStreams.get(`${uid}:${sinceKey}`);
  if (!stream) return;
  attachMealsRange(stream, true);
}

export function useMealsInRange(
  uid: string | null | undefined,
  days: number
): { meals: Meal[]; loading: boolean; failed: boolean; retry: () => void } {
  const todayKey = useLocalDateKey();
  /* `rollingWindowStart` matches `useRunningStats` and `historyFigures` across
     DST transitions and midnight rollovers without off-by-one millisecond drift. */
  const sinceKey = useMemo(
    () => localDateString(rollingWindowStart(days, parseLocalDate(todayKey))),
    [todayKey, days]
  );

  const subscribe = useCallback(
    (listener: () => void) => subscribeMealsRange(uid, sinceKey, listener),
    [uid, sinceKey]
  );
  const getSnapshot = useCallback(
    () => getMealsRangeSnapshot(uid, sinceKey),
    [uid, sinceKey]
  );
  const retry = useCallback(() => {
    retryMealsRange(uid, sinceKey);
  }, [uid, sinceKey]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  if (!uid) return { meals: EMPTY, loading: false, failed: false, retry: NOOP };
  return {
    meals: snapshot.meals,
    loading: !snapshot.answered,
    failed: snapshot.failed,
    retry,
  };
}
