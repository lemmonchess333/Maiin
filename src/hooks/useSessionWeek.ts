/**
 * The week a saved session was done in, read once, for the lift's finish
 * screen (`FinishWeek`): the days as Home's week card draws them and the
 * week's lifts and runs (`sessionWeek`), and the lifts themselves and the
 * plan for its muscles card (`useLiftWeek` is the same read for the saved
 * workout's page).
 *
 * Read once the session is saved, so the session is in it, and read again
 * only if its day moves to another week. A one-off read, as the finish
 * screen's "Your week so far" was (`useWeekPulse`): the screen lives a
 * minute, and a listener for it would sit beside Home's own. The plan is
 * read first, since how far back the runs are read depends on it
 * (`claimWindowStart`, Home's window for the claim map).
 */
import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { weekBounds } from "@/lib/weeklyReviewViewModel";
import { fetchSavedRuns } from "@/lib/savedRuns";
import { fetchSavedWorkouts, type Workout } from "@/lib/savedWorkouts";
import { sessionWeek, type SessionWeek } from "@/lib/sessionWeek";
import { claimWindowStart } from "@/hooks/useClaimMapForProgram";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import type { ProgramState } from "@/features/program/programTypes";
import { logger } from "@/lib/logger";

/** The week's lifts and the plan, which are read before the runs are. */
export interface SessionWeekLifts {
  /** The week's saved lifts, as read: the muscles card counts each
   *  muscle's week from them (Hist7 call 2). */
  lifts: Workout[];
  /** The plan, which the muscles card's ranges are read against. */
  plan: ProgramState | null;
}

export type SessionWeekRead =
  /* `early`: the lifts are in and the runs are not, or could not be read.
     The muscles card needs only the lifts, so it does not wait: on a weak
     signal its bars stood empty under a session that said Saved. */
  | { status: "loading"; early?: SessionWeekLifts }
  | { status: "failed"; early?: SessionWeekLifts }
  | ({ status: "ready"; week: SessionWeek } & SessionWeekLifts);

const LOADING: SessionWeekRead = { status: "loading" };
const FAILED: SessionWeekRead = { status: "failed" };

export function useSessionWeek(
  /** The local day the session counts for ("yyyy-MM-dd"), once it is
   *  saved; null before, and nothing is read. */
  sessionDay: string | null
): SessionWeekRead {
  const { user, profile } = useAuth();
  const today = useLocalDateKey();
  const weekKey = sessionDay ? localWeekKey(parseLocalDate(sessionDay)) : null;
  const [read, setRead] = useState<{
    key: string;
    result: SessionWeekRead;
  } | null>(null);
  const uid = user?.uid ?? null;
  const key = uid && weekKey ? `${uid}:${weekKey}` : null;

  useEffect(() => {
    if (!uid || !weekKey || !key) return;
    let cancelled = false;
    (async () => {
      let early: SessionWeekLifts | undefined;
      try {
        const { start, end } = weekBounds(weekKey);
        const [planSnap, workouts] = await Promise.all([
          getDoc(doc(db, "users", uid, "programState", "current")),
          fetchSavedWorkouts(uid, { since: start, until: end }),
        ]);
        const programState = planSnap.exists()
          ? (planSnap.data() as ProgramState)
          : null;
        early = { lifts: workouts, plan: programState };
        if (!cancelled) setRead({ key, result: { status: "loading", early } });
        const windowStart = claimWindowStart(
          today,
          programState?.runDays ?? [],
          programState?.runPlan
        );
        const runs = await fetchSavedRuns(uid, {
          since: windowStart < start ? windowStart : start,
          until: today > end ? today : end,
        });
        if (cancelled) return;
        setRead({
          key,
          result: {
            status: "ready",
            week: sessionWeek({
              weekKey,
              today,
              profile,
              programState,
              workouts: workouts.map((w) => ({ id: w.id, date: w.date })),
              runs,
            }),
            lifts: workouts,
            plan: programState,
          },
        });
      } catch (err) {
        logger.warn("[useSessionWeek] read failed", err);
        if (!cancelled) setRead({ key, result: { status: "failed", early } });
      }
    })();
    return () => {
      cancelled = true;
    };
    // Read once per account and week: the profile and the day key are what
    // the read is laid out with, not reasons to read again mid-screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!weekKey) return LOADING;
  if (!key) return FAILED;
  return read && read.key === key ? read.result : LOADING;
}
