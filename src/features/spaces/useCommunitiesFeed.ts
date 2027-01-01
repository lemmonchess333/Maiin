import { useCallback, useEffect, useRef, useState } from "react";
import { collection, getDocs, limit, orderBy, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { logger } from "@/lib/logger";
import { useUid } from "@/lib/auth";
import { readFeedSnapshot, writeFeedSnapshot } from "@/lib/feedSnapshots";
import { withEdit, type SpacePostEdited } from "./publishSpacePost";
import { isMemberFacing, type SpacePostDoc } from "./spaceTypes";

export interface CommunityFeedItem {
  spaceId: string;
  postId: string;
  post: SpacePostDoc;
}

/** One read of the stream: every post it found, newest first, and the
 *  Spaces a card cannot say "No posts yet" about. */
interface SpacesRead {
  items: CommunityFeedItem[];
  /** Spaces whose posts could not be read, with none kept from before. */
  unread: string[];
  /** Spaces with more posts than the page read. */
  more: string[];
}
const NOTHING: SpacesRead = { items: [], unread: [], more: [] };

/** What the session keeps of the stream's last read (`feedSnapshots`),
 *  and the joined Spaces it was for. */
interface SpacesSnapshot extends SpacesRead {
  idsKey: string;
}
const SOURCE = "spaces";

const PER_SPACE_LIMIT = 10;
export const MAX_SPACES_IN_FEED = 6;

const newestFirst = (a: CommunityFeedItem, b: CommunityFeedItem) =>
  (b.post.createdAt?.toMillis?.() ?? 0) - (a.post.createdAt?.toMillis?.() ?? 0);

/**
 * SOC-P3a — the Feed's Spaces source (Phase 3 of the Runna-model
 * social arc): recent posts from the caller's JOINED spaces, merged
 * newest-first. This is the context stream — members' posts reach the
 * Feed tab without visiting each space. The retired weekly coach posts
 * are dropped (`isMemberFacing`).
 *
 * Every post read is handed back: a card per Space shows that Space's
 * newest, and a cap taken here would leave a quiet Space's out behind a
 * busy one's (`splitSpacePosts` caps what is drawn).
 *
 * v1 scope (deliberate): space posts only. Challenge events interleave
 * later if this stream earns it — the critics' sequencing was content
 * first (coach prompts), engagement second (likes/comments), stream
 * last, and adding a second heterogeneous source before the first one
 * proves out is speculative complexity.
 *
 * Read discipline: fires only when `enabled` (the sub-tab is active) —
 * bounded at MAX_SPACES_IN_FEED joined spaces × PER_SPACE_LIMIT posts per
 * refresh, one-shot reads (no listeners), merged client-side.
 *
 * Read earlier this session for the same joined Spaces, the stream starts
 * from that read, shown at once, and reads again behind it
 * (`feedSnapshots`); a read for other Spaces is never shown.
 */
export function useCommunitiesFeed(enabled: boolean, joinedSpaceIds: string[]) {
  const uid = useUid();
  const [result, setResult] = useState<SpacesRead & { key: string }>({
    key: "",
    ...NOTHING,
  });
  const [readCount, setReadCount] = useState(0);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const genRef = useRef(0);

  const idsKey = joinedSpaceIds.slice(0, MAX_SPACES_IN_FEED).join(",");
  // Two accounts can join the same Spaces. Their cached feed state and
  // in-flight reads must still be separate.
  const readKey = `${uid ?? "signed-out"}:${idsKey}`;

  const load = useCallback(async () => {
    const ids = idsKey ? idsKey.split(",") : [];
    const myGen = ++genRef.current;
    if (ids.length === 0) {
      setResult({ key: readKey, ...NOTHING });
      setErrorKey(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const more: string[] = [];
      const failed: string[] = [];
      const perSpace = await Promise.all(
        ids.map(async (spaceId) => {
          try {
            const snap = await getDocs(
              query(
                collection(db, "spaces", spaceId, "posts"),
                orderBy("createdAt", "desc"),
                limit(PER_SPACE_LIMIT)
              )
            );
            // With no signal, a phone that never read this Space answers
            // with no posts. That is not a Space nobody has posted in.
            if (snap.empty && snap.metadata.fromCache)
              throw new Error("No connection, and no posts kept on the phone");
            if (snap.docs.length >= PER_SPACE_LIMIT) more.push(spaceId);
            return snap.docs
              .map((d) => ({
                spaceId,
                postId: d.id,
                post: d.data() as SpacePostDoc,
              }))
              .filter((item) => isMemberFacing(item.post));
          } catch (err) {
            // One failed space must not blank the stream.
            failed.push(spaceId);
            logger.error(`[CommunitiesFeed] ${spaceId} load failed`, err);
            return [] as CommunityFeedItem[];
          }
        })
      );
      if (genRef.current !== myGen) return; // superseded refresh/account
      if (failed.length === ids.length) {
        setErrorKey(readKey);
        // Preserve any cached snapshot for this readKey instead of wiping it
        // with [] on an offline failure.
        setResult((prev) =>
          prev.key === readKey ? prev : { key: readKey, ...NOTHING }
        );
        return;
      }
      setErrorKey(null);
      setReadCount((n) => n + 1);
      setResult((prev) => {
        // A Space that failed this time keeps the posts it had.
        const kept =
          prev.key === readKey
            ? prev.items.filter((i) => failed.includes(i.spaceId))
            : [];
        return {
          key: readKey,
          items: [...perSpace.flat(), ...kept].sort(newestFirst),
          unread: failed.filter((id) => !kept.some((i) => i.spaceId === id)),
          more,
        };
      });
    } finally {
      if (genRef.current === myGen) setLoading(false);
    }
  }, [idsKey, readKey]);

  const loadedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled) return;
    if (loadedKeyRef.current === readKey) return;
    loadedKeyRef.current = readKey;
    void load();
  }, [enabled, readKey, load]);

  /* Keep the read for the session, so the stream comes back with it. */
  useEffect(() => {
    if (!uid || !idsKey || result.key !== readKey || errorKey === readKey)
      return;
    writeFeedSnapshot<SpacesSnapshot>(uid, SOURCE, {
      idsKey,
      items: result.items,
      unread: result.unread,
      more: result.more,
    });
  }, [uid, idsKey, readKey, result, errorKey]);

  /* Read earlier this session for these same Spaces: start from that
     read (adjust-state idiom), and the load above reads again behind it.
     A read for other Spaces, or another account's, is never taken. */
  if (result.key !== readKey && idsKey) {
    const kept = readFeedSnapshot<SpacesSnapshot>(uid, SOURCE);
    if (kept?.idsKey === idsKey) {
      const { items, unread, more } = kept;
      setResult({ key: readKey, items, unread, more });
    }
  }
  const shown = result.key === readKey ? result : NOTHING;

  return {
    items: shown.items,
    unread: shown.unread,
    more: shown.more,
    /** One more with each read that lands: the props and comments a card
     *  added to the last read's counts are in this one's. */
    readCount,
    /** The stream is known: read for these Spaces here or earlier in the
     *  session, or there are no Spaces to read. A read in flight is then a
     *  refresh behind it, not a reason for a placeholder. */
    loaded: result.key === readKey || idsKey.length === 0,
    loading:
      enabled && (loading || (idsKey.length > 0 && result.key !== readKey)),
    error: errorKey === readKey,
    refresh: useCallback(async () => {
      loadedKeyRef.current = readKey;
      await load();
    }, [load, readKey]),
    /** A post's words as its author has just changed them. */
    edit: (spaceId: string, postId: string, now: SpacePostEdited) =>
      setResult((prev) =>
        prev.key === readKey
          ? {
              ...prev,
              items: prev.items.map((i) =>
                i.spaceId === spaceId && i.postId === postId
                  ? { ...i, post: withEdit(i.post, now) }
                  : i
              ),
            }
          : prev
      ),
    /** Drop a post locally (author delete from the feed card). */
    remove: (spaceId: string, postId: string) =>
      setResult((prev) =>
        prev.key === readKey
          ? {
              ...prev,
              items: prev.items.filter(
                (i) => i.spaceId !== spaceId || i.postId !== postId
              ),
            }
          : prev
      ),
  };
}
