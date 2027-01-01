/**
 * The Circles someone is looking at, read in full: who is in each, its week,
 * its events and its meet-ups. One copy for the rows on Together and the
 * sheet over them, so a cheer sent from either shows in both.
 *
 * The Circles in `eager` are read as soon as they are known, again on a new
 * day, and whenever `reread` is called for them; any other is read when its
 * sheet opens. One-shot reads only: nothing here listens.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import type { GoalSpaceMember } from "./goalSpaceTypes";
import type { CircleDetail } from "./useGoalSpaces";

export interface CircleRead {
  /** Null when it could not be read, and was not before. */
  detail: CircleDetail | null;
  /** When it landed: the moment its meet-ups are over or not. */
  at: number;
}

export function useCircleDetails({
  uid,
  eager,
  loadDetail,
  refreshWeeks,
}: {
  uid: string;
  /** The Circles to read at once, by id. */
  eager: readonly string[];
  loadDetail: (spaceId: string) => Promise<CircleDetail | "left" | null>;
  /** Brings a Circle's weeks up to date, for the first look in a new week.
   *  Null when there is nothing newer. */
  refreshWeeks: (
    spaceId: string,
    members: readonly GoalSpaceMember[]
  ) => Promise<GoalSpaceMember[] | null>;
}) {
  /* By account and Circle, so another account's first render has none. */
  const [reads, setReads] = useState<Record<string, CircleRead>>({});
  /* The newest read or change of each: an older read that lands after it
     is out of date, and would take back what the person just did. */
  const turns = useRef(new Map<string, number>());

  const patch = useCallback(
    (spaceId: string, change: (detail: CircleDetail) => CircleDetail) => {
      const key = `${uid}:${spaceId}`;
      turns.current.set(key, (turns.current.get(key) ?? 0) + 1);
      setReads((prev) => {
        const held = prev[key]?.detail;
        return held
          ? { ...prev, [key]: { ...prev[key], detail: change(held) } }
          : prev;
      });
    },
    [uid]
  );

  const reread = useCallback(
    async (spaceId: string): Promise<CircleDetail | "left" | null> => {
      const key = `${uid}:${spaceId}`;
      const turn = (turns.current.get(key) ?? 0) + 1;
      turns.current.set(key, turn);
      const detail = await loadDetail(spaceId);
      if (turns.current.get(key) !== turn) return detail;
      const found = detail === "left" ? null : detail;
      setReads((prev) => ({
        ...prev,
        [key]: {
          // A read that failed leaves what is on show.
          detail:
            detail === "left" ? null : (found ?? prev[key]?.detail ?? null),
          at: Date.now(),
        },
      }));
      if (found)
        void refreshWeeks(spaceId, found.members).then((members) => {
          if (!members) return;
          const weeks = new Map(members.map((m) => [m.uid, m.week]));
          setReads((prev) => {
            const held = prev[key]?.detail;
            if (!held) return prev;
            return {
              ...prev,
              [key]: {
                ...prev[key],
                detail: {
                  ...held,
                  members: held.members.map((m) =>
                    weeks.has(m.uid) ? { ...m, week: weeks.get(m.uid) } : m
                  ),
                },
              },
            };
          });
        });
      return detail;
    },
    [uid, loadDetail, refreshWeeks]
  );

  const today = useLocalDateKey();
  const eagerIds = [...eager].sort().join(",");
  useEffect(() => {
    if (!eagerIds) return;
    for (const id of eagerIds.split(",")) void reread(id);
  }, [eagerIds, today, reread]);

  const read = (spaceId: string): CircleRead | undefined =>
    reads[`${uid}:${spaceId}`];

  return { read, reread, patch, today };
}
