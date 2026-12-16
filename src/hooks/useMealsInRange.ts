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
import { useCallback, useEffect, useMemo, useState } from "react";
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
import { parseMealDoc, type Meal } from "@/hooks/useMeals";
import { useLocalDateKey } from "./useLocalDateKey";

/** Stable identity so a signed-out render does not churn consumers. */
const EMPTY: Meal[] = [];
const NOOP = () => {};

export function useMealsInRange(
  uid: string | null | undefined,
  days: number
): { meals: Meal[]; loading: boolean; failed: boolean; retry: () => void } {
  /* The loaded meals tagged with the account and boundary they were fetched for. When
     the range changes, the previous result stops matching and the hook
     reports `loading` again — so a 1Y label can never be drawn over 1M's
     numbers, even for a frame. Storing a bare `loading` flag and flipping
     it at the top of the effect left exactly that window open. */
  const [settled, setSettled] = useState<{
    key: string;
    meals: Meal[];
    failed: boolean;
  } | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const retry = useCallback(() => {
    setRetryToken((n) => n + 1);
  }, []);

  const todayKey = useLocalDateKey();
  /* `rollingWindowStart` matches `useRunningStats` and `historyFigures` across
     DST transitions and midnight rollovers without off-by-one millisecond drift. */
  const sinceKey = useMemo(
    () => localDateString(rollingWindowStart(days, parseLocalDate(todayKey))),
    [todayKey, days]
  );

  const key = `${uid ?? ""}:${sinceKey}:${retryToken}`;

  useEffect(() => {
    if (!uid) return;
    let active = true;
    const q = query(
      collection(db, "users", uid, "meals"),
      where("date", ">=", sinceKey),
      orderBy("date", "desc")
    );
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        if (!active) return;
        setSettled({
          key: `${uid}:${sinceKey}:${retryToken}`,
          meals: activeMealDocs(
            snapshot.docs.map((d) =>
              parseMealDoc(d.id, d.data() as Record<string, unknown>)
            )
          ) as Meal[],
          failed: false,
        });
      },
      (err) => {
        if (!active) return;
        // Settle EMPTY with failed: true so Progress shows an explicit error
        // + Retry rather than spinning forever or faking zero logged meals.
        logger.error("[useMealsInRange] subscription failed", err);
        setSettled({
          key: `${uid}:${sinceKey}:${retryToken}`,
          meals: [],
          failed: true,
        });
      }
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [uid, sinceKey, retryToken]);

  /* Derived, not stored. A signed-out caller is a fact about the argument,
     so answering it here avoids a setState in the effect body and the
     frame of stale state that comes with one. */
  const fresh = settled?.key === key;
  if (!uid) return { meals: EMPTY, loading: false, failed: false, retry: NOOP };
  return fresh
    ? { meals: settled.meals, loading: false, failed: settled.failed, retry }
    : { meals: EMPTY, loading: true, failed: false, retry };
}
