/**
 * The lifts saved in a session's week, and the plan, read once: what the
 * saved workout's "Muscles worked" card needs to put the session in its
 * week (Hist7 call 2). The week's lifts give each muscle's sets so far;
 * the plan, its range, as Progress judges it (`volumeTargetsFor`).
 *
 * A one-off read, as the finish screen's week is (`useSessionWeek`, which
 * carries the same two reads for that screen): the page shows one session,
 * and a listener for its week would sit beside every other reader of the
 * workouts. Read again only if the account or the week changes.
 */
import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { weekBounds } from "@/lib/weeklyReviewViewModel";
import { fetchSavedWorkouts, type Workout } from "@/lib/savedWorkouts";
import type { ProgramState } from "@/features/program/programTypes";
import { logger } from "@/lib/logger";

export type LiftWeekRead =
  | { status: "loading" }
  | { status: "failed" }
  | { status: "ready"; lifts: Workout[]; plan: ProgramState | null };

const LOADING: LiftWeekRead = { status: "loading" };

export function useLiftWeek(
  /** The local day the session counts for ("yyyy-MM-dd"); null reads
   *  nothing. */
  sessionDay: string | null
): LiftWeekRead {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const weekKey = sessionDay ? localWeekKey(parseLocalDate(sessionDay)) : null;
  const key = uid && weekKey ? `${uid}:${weekKey}` : null;
  const [read, setRead] = useState<{
    key: string;
    result: LiftWeekRead;
  } | null>(null);

  useEffect(() => {
    if (!uid || !weekKey || !key) return;
    let cancelled = false;
    (async () => {
      try {
        const { start, end } = weekBounds(weekKey);
        const [planSnap, lifts] = await Promise.all([
          getDoc(doc(db, "users", uid, "programState", "current")),
          fetchSavedWorkouts(uid, { since: start, until: end }),
        ]);
        if (cancelled) return;
        setRead({
          key,
          result: {
            status: "ready",
            lifts,
            plan: planSnap.exists() ? (planSnap.data() as ProgramState) : null,
          },
        });
      } catch (err) {
        logger.warn("[useLiftWeek] read failed", err);
        if (!cancelled) setRead({ key, result: { status: "failed" } });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [uid, weekKey, key]);

  if (!key) return LOADING;
  return read && read.key === key ? read.result : LOADING;
}
