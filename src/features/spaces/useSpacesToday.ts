/**
 * What each joined Space's card on the Feed says above its newest post: who
 * shared a session there today, and its week in totals.
 *
 * Read as the Space's own Sessions tab reads (`useSpaceSessions`): the
 * server's rows first, then each post on its own, where the rules check who
 * may see it and a block either way, and only a post still public counts.
 * People blocked either way and posts the viewer hid are left out at
 * render, so a block made on this page takes effect at once.
 *
 * A visit reads, for each Space, at most SPACE_TODAY_ROWS rows from the
 * start of the viewer's day, those rows' posts (one shared in two Spaces is
 * read once) and the week's one document. The answer is kept for the
 * session and stands for five minutes (`keptRead`), so a look round the
 * tabs reads nothing again.
 *
 * A read that fails leaves its line out: the card never says that nobody
 * trained, so there is nothing to put right on screen.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
} from "firebase/firestore";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { activityToFeedItem } from "@/lib/activityFeedItem";
import type { FeedItem } from "@/lib/activityFeedTypes";
import { useUid } from "@/lib/auth";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { captureError } from "@/lib/errorReporting";
import {
  readFeedSnapshot,
  visibleFeedItems,
  writeFeedSnapshot,
} from "@/lib/feedSnapshots";
import { db } from "@/lib/firebase";
import { keptRead } from "@/lib/keptRead";
import { fetchActivitiesByIds } from "@/lib/socialApi";
import type { SpaceWeek } from "./spaceWeek";
import { readSpaceWeek } from "./useSpaceWeek";

/** Rows read for one Space: enough to name two people and say there were
 *  others, whatever the size of the Space. */
export const SPACE_TODAY_ROWS = 6;

export interface SpaceToday {
  /** Today's public sessions, newest first. */
  sessions: FeedItem[];
  /** The page of rows was full, so the day may hold more. */
  more: boolean;
  week: SpaceWeek | null;
}

interface Read {
  /** The account and the Spaces it was read for. */
  key: string;
  day: string;
  /** When it came; 0 when part of it failed, so the next look asks again. */
  at: number;
  spaces: Record<string, SpaceToday>;
}
const SOURCE = "spaces-today";
const NOTHING: SpaceToday = { sessions: [], more: false, week: null };

/** The post ids of a Space's newest rows since the day began. */
async function rowsSince(spaceId: string, since: Date): Promise<string[]> {
  const snap = await getDocs(
    query(
      collection(db, "spaces", spaceId, "sessions"),
      where("createdAt", ">=", Timestamp.fromDate(since)),
      orderBy("createdAt", "desc"),
      limit(SPACE_TODAY_ROWS)
    )
  );
  return snap.docs.map((d) => d.id);
}

type SpaceRead = {
  sessions: { items: FeedItem[]; more: boolean } | null;
  week: { value: SpaceWeek | null } | null;
};

async function readToday(
  ids: string[],
  day: string
): Promise<Record<string, SpaceRead>> {
  const since = parseLocalDate(day);
  const weekKey = localWeekKey(since);
  const errors: unknown[] = [];
  const failed = (error: unknown) => {
    errors.push(error);
    return null;
  };
  const [rows, weeks] = await Promise.all([
    Promise.all(ids.map((id) => rowsSince(id, since).catch(failed))),
    Promise.all(
      ids.map((id) =>
        readSpaceWeek(id, weekKey).then((value) => ({ value }), failed)
      )
    ),
  ]);
  const posts = await fetchActivitiesByIds([
    ...new Set(rows.flatMap((r) => r ?? [])),
  ]).catch(failed);
  // One report for the visit: with no connection every read fails alike.
  if (errors.length > 0)
    captureError(
      errors[0] instanceof Error ? errors[0] : new Error(String(errors[0])),
      "network",
      { hook: "useSpacesToday" }
    );
  return Object.fromEntries(
    ids.map((id, i): [string, SpaceRead] => {
      const row = rows[i];
      return [
        id,
        {
          week: weeks[i],
          sessions:
            row && posts
              ? {
                  more: row.length >= SPACE_TODAY_ROWS,
                  items: row.flatMap((postId) => {
                    const post = posts[postId];
                    return post?.visibility === "public"
                      ? [activityToFeedItem(postId, post)]
                      : [];
                  }),
                }
              : null,
        },
      ];
    })
  );
}

export function useSpacesToday(
  enabled: boolean,
  spaceIds: string[],
  { blocked, hidden }: { blocked: Set<string>; hidden: Set<string> }
) {
  const uid = useUid();
  const day = useLocalDateKey();
  const idsKey = spaceIds.join(",");
  const key = `${uid ?? "signed-out"}:${idsKey}`;
  const [read, setRead] = useState<Read | null>(null);
  const reading = useRef<string | null>(null);

  const load = useCallback(async () => {
    const mine = `${key}:${day}`;
    reading.current = mine;
    const fresh = await readToday(idsKey.split(","), day);
    // Another account, another set of Spaces or another day asked since.
    if (reading.current !== mine) return;
    reading.current = null;
    const whole = Object.values(fresh).every((s) => s.sessions && s.week);
    setRead((prev) => {
      // What an earlier read today found stands where this one failed.
      const before = prev?.key === key && prev.day === day ? prev.spaces : {};
      return {
        key,
        day,
        at: whole ? Date.now() : 0,
        spaces: Object.fromEntries(
          Object.entries(fresh).map(([id, s]) => {
            const kept = before[id] ?? NOTHING;
            return [
              id,
              {
                sessions: s.sessions?.items ?? kept.sessions,
                more: s.sessions?.more ?? kept.more,
                week: s.week ? s.week.value : kept.week,
              },
            ];
          })
        ),
      };
    });
  }, [key, idsKey, day]);

  useEffect(() => {
    if (!enabled || !uid || !idsKey) return;
    if (reading.current === `${key}:${day}`) return;
    const kept = readFeedSnapshot<Read>(uid, SOURCE);
    if (
      kept &&
      keptRead({ asked: [kept.key, kept.day], at: kept.at }, [key, day])
    )
      return;
    void load();
  }, [enabled, uid, idsKey, key, day, load]);

  useEffect(() => {
    if (uid && read?.key === key) writeFeedSnapshot<Read>(uid, SOURCE, read);
  }, [uid, key, read]);

  /* Coming back to Social: start from the read kept for these Spaces. */
  if (read?.key !== key) {
    const kept = readFeedSnapshot<Read>(uid, SOURCE);
    if (kept?.key === key) setRead(kept);
  }

  const today = useMemo<Record<string, SpaceToday>>(() => {
    if (read?.key !== key || read.day !== day) return {};
    return Object.fromEntries(
      Object.entries(read.spaces).map(([id, s]) => [
        id,
        { ...s, sessions: visibleFeedItems(s.sessions, blocked, hidden) },
      ])
    );
  }, [read, key, day, blocked, hidden]);

  return {
    today,
    /** These Spaces have been read, so a line that is not there is not on
     *  its way. It stays true as the day turns and the new one is read. */
    loaded: !uid || idsKey === "" || read?.key === key,
    refresh: useCallback(async () => {
      if (uid && idsKey) await load();
    }, [uid, idsKey, load]),
  };
}
