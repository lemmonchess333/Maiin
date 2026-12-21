/**
 * The week Progress draws before the first session (`firstWeekPicture`),
 * read once when the page opens with nothing logged.
 *
 * One read, the plan: an account with nothing saved has no lift or run to
 * read. The Monday rollover is loaded from its own chunk and only when
 * this week holds no session, since it carries the plan's engine and most
 * days never need it. A one-off read, as the finish screen's week is
 * (`useSessionWeek`): the page shows this once in an account's life.
 */
import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import {
  nextWeekOf,
  pickFirstWeek,
  thisWeekOf,
  weekHoldsSession,
  type FirstWeek,
  type RollToWeek,
} from "@/lib/firstWeekPicture";
import { logger } from "@/lib/logger";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import type { ProgramState } from "@/features/program/programTypes";

export type FirstWeekRead =
  | { status: "loading" }
  | { status: "failed" }
  | ({
      status: "ready";
      /** The plan the week was laid out from, for a surface that names
       *  its sessions (the trial offer's plan card). */
      programState: ProgramState | null;
    } & FirstWeek);

const LOADING: FirstWeekRead = { status: "loading" };
const FAILED: FirstWeekRead = { status: "failed" };

/** The plan moved on as Monday's rollover moves it: the runs' week, then
 *  the lifts' (`useProgram`'s order). */
async function loadRoll(): Promise<RollToWeek> {
  const { rollLiftWeeks, rollRunWeeks } =
    await import("@/features/program/weekRollover");
  return (state, profile, weekKey) =>
    rollLiftWeeks(
      rollRunWeeks(state, profile, weekKey, "none").state,
      profile,
      weekKey
    ).state;
}

export function useFirstWeek(): { read: FirstWeekRead; today: string } {
  const { user, profile } = useAuth();
  const today = useLocalDateKey();
  const [read, setRead] = useState<{
    key: string;
    result: FirstWeekRead;
  } | null>(null);
  const uid = user?.uid ?? null;
  const key = uid ? `${uid}:${today}` : null;

  useEffect(() => {
    if (!uid || !key) return;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(
          doc(db, "users", uid, "programState", "current")
        );
        const programState = snap.exists()
          ? (snap.data() as ProgramState)
          : null;
        const input = { today, profile, programState };
        const thisWeek = thisWeekOf(input);
        const nextWeek =
          weekHoldsSession(thisWeek) || !programState || !profile
            ? null
            : nextWeekOf(input, await loadRoll());
        if (cancelled) return;
        setRead({
          key,
          result: {
            status: "ready",
            programState,
            ...pickFirstWeek(thisWeek, nextWeek),
          },
        });
      } catch (err) {
        logger.warn("[useFirstWeek] read failed", err);
        if (!cancelled) setRead({ key, result: FAILED });
      }
    })();
    return () => {
      cancelled = true;
    };
    // Read once per account and day: the profile is what the week is laid
    // out with, not a reason to read again mid-screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!key) return { read: FAILED, today };
  return { read: read && read.key === key ? read.result : LOADING, today };
}
