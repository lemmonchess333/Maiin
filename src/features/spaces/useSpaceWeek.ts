import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { localWeekKey } from "@/lib/dateHelpers";
import { logger } from "@/lib/logger";
import { parseSpaceWeek, type SpaceWeek } from "./spaceWeek";

export interface SpaceWeekRead {
  /** The read for this Space and week has not settled. */
  loading: boolean;
  /** The week's figures; null while it loads, when it could not be read,
   *  and while too few members trained for the server to store any. */
  week: SpaceWeek | null;
}

/** The week a Space's stored figures give, or null where they say nothing. */
export async function readSpaceWeek(
  spaceId: string,
  weekKey: string
): Promise<SpaceWeek | null> {
  const snap = await getDoc(doc(db, "spaces", spaceId, "weeks", weekKey));
  return snap.exists() ? parseSpaceWeek(snap.data()) : null;
}

/**
 * A Space's figures for the viewer's current week,
 * `spaces/{spaceId}/weeks/{weekKey}` (Run27 call 11), read once per Space
 * and week. The week is null while it loads, when it could not be read,
 * and while too few members trained for the server to store any figure:
 * the page then says nothing about the week. `loading` tells the first of
 * those from the others, so the page holds the line's place only while
 * the read is still out.
 */
export function useSpaceWeek(spaceId: string | undefined): SpaceWeekRead {
  const weekKey = localWeekKey();
  const key = spaceId ? `${spaceId}:${weekKey}` : null;
  const [read, setRead] = useState<{
    key: string;
    week: SpaceWeek | null;
  } | null>(null);

  useEffect(() => {
    if (!spaceId || !key) return;
    let live = true;
    readSpaceWeek(spaceId, weekKey)
      .then((week) => {
        if (live) setRead({ key, week });
      })
      .catch((err) => {
        logger.warn("[spaceWeek] read failed", err);
        if (live) setRead({ key, week: null });
      });
    return () => {
      live = false;
    };
  }, [spaceId, weekKey, key]);

  if (!key) return { loading: false, week: null };
  if (read?.key !== key) return { loading: true, week: null };
  return { loading: false, week: read.week };
}
