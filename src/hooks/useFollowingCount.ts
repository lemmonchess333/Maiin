import { useCallback, useEffect, useState } from "react";
import { collection, limit, onSnapshot, query } from "firebase/firestore";
import { useUid } from "@/lib/auth";
import { db } from "@/lib/firebase";
import { logger } from "@/lib/logger";
import { SOCIAL_GATES } from "@/lib/socialGates";
import { readString, writeString } from "@/lib/localStore";

/** Where an account's last count is kept on the phone. */
function countKey(uid: string): string {
  return `${uid}:tropos.social.followingCount`;
}

/** The count the phone last read for the account, or null with none kept. */
function keptCount(uid: string): number | null {
  const kept = readString(countKey(uid));
  if (kept === null) return null;
  const count = Number(kept);
  return Number.isInteger(count) && count >= 0 ? count : null;
}

/**
 * Live, bounded density signal. A successful follow must update the shell
 * without a remount; a failed read must not claim the account has no follows.
 *
 * `count` is the listener's answer and nothing else. `kept` is the count
 * the phone last read for the account, there from the first frame of the
 * next visit: it is for the shape of a placeholder (the Feed holds the
 * place of the line the count will bring), never for what the page says
 * or which feed it opens, since the person may have followed or
 * unfollowed someone on another phone since.
 */
export function useFollowingCount() {
  const uid = useUid();
  const [snapshot, setSnapshot] = useState<{
    uid: string;
    count: number;
  } | null>(null);
  const [revision, setRevision] = useState(0);
  const [failedUid, setFailedUid] = useState<string | null>(null);
  const refresh = useCallback(() => {
    setFailedUid(null);
    setRevision((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!uid) return;
    let active = true;
    const unsubscribe = onSnapshot(
      query(
        collection(db, "following", uid, "users"),
        limit(SOCIAL_GATES.FOLLOWING_FEED_MIN_FOLLOWS)
      ),
      (result) => {
        if (!active) return;
        // The same count again, as on each return to Social, draws nothing.
        setSnapshot((shown) =>
          shown?.uid === uid && shown.count === result.size
            ? shown
            : { uid, count: result.size }
        );
        setFailedUid(null);
        writeString(countKey(uid), String(result.size));
      },
      (error) => {
        if (!active) return;
        logger.error("[useFollowingCount] read failed", error);
        setFailedUid(uid);
      }
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [uid, revision]);

  const count = uid && snapshot?.uid === uid ? snapshot.count : null;
  return {
    count,
    /** The count this phone last read for the account, or null. */
    kept: uid ? keptCount(uid) : null,
    /** The read failed and no count is known: not the same as loading. */
    failed: Boolean(uid) && failedUid === uid && count === null,
    refresh,
  };
}
