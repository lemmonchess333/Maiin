/**
 * The viewer's own week in their Circles, counted from the sessions on
 * their phone (`ownCircleWeek`): one read of the week's saved lifts and
 * runs and the plan, as the finish screens read theirs (`useWeekPulse`).
 *
 * Null until it is read, and when it could not be: the Circle then shows
 * the server's count of the same week.
 */
import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useOptionalProfileSelector, type UserProfile } from "@/lib/auth";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { fetchSavedRuns } from "@/lib/savedRuns";
import { fetchSavedWorkouts } from "@/lib/savedWorkouts";
import { weekBounds } from "@/lib/weeklyReviewViewModel";
import type { ProgramState } from "@/features/program/programTypes";
import { logger } from "@/lib/logger";
import { ownCircleWeek } from "./circleWeek";
import type { CircleWeek } from "./goalSpaceTypes";

const wholeProfile = (profile: UserProfile | null) => profile;

export function useOwnCircleWeek({
  uid,
  today,
  round = 0,
}: {
  /** Undefined reads nothing: the person is in no live Circle. */
  uid: string | undefined;
  /** The local day, whose week is read. */
  today: string;
  /** Raised to read the week again. */
  round?: number;
}): CircleWeek | null {
  const profile = useOptionalProfileSelector(wholeProfile);
  const [read, setRead] = useState<{ key: string; week: CircleWeek } | null>(
    null
  );
  const weekKey = localWeekKey(parseLocalDate(today));
  const ready = !!uid && !!profile;
  const key = ready ? `${uid}:${weekKey}` : null;

  useEffect(() => {
    if (!uid || !profile || !key) return;
    let cancelled = false;
    (async () => {
      try {
        const { start, end } = weekBounds(weekKey);
        const [workouts, runs, plan] = await Promise.all([
          fetchSavedWorkouts(uid, { since: start, until: end }),
          fetchSavedRuns(uid, { since: start, until: end }),
          getDoc(doc(db, "users", uid, "programState", "current")),
        ]);
        if (cancelled) return;
        const week = ownCircleWeek({
          weekKey,
          profile,
          programState: plan.exists() ? (plan.data() as ProgramState) : null,
          workouts,
          runs,
        });
        setRead({ key, week });
      } catch (err) {
        logger.warn("[useOwnCircleWeek] read failed", err);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Read once per account, day and round: the profile is what the read is
    // counted with, not a reason to read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, today, round]);

  return read && read.key === key ? read.week : null;
}
