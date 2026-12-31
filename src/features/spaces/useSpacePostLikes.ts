import { useCallback, useEffect, useRef, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { setSpacePostLike } from "@/lib/socialApi";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import {
  isRestrictedRefusal,
  showRestrictedToast,
} from "@/lib/accountRestriction";

/**
 * SOC-P2c — the viewer's like state for a Space page's posts.
 *
 * Reads: one `likes/{uid}` doc per rendered post, batched in a single
 * Promise.all when the post list lands — the Space detail page is a
 * tap-gated surface with a bounded post list, so this stays a small,
 * predictable read set (no listeners).
 *
 * Toggle: optimistic — the hand fills and the count moves instantly;
 * the server's answer reconciles, and a failure reverts + toasts. Each
 * tap asks for the state it shows, liked or not: the failure may be only
 * the answer's, and the tap that follows must not undo what was saved.
 * The counter itself is server-owned (the callable's transaction); the
 * local delta map only adjusts what THIS session displays.
 *
 * uid-scoped: an account switch resets all local state (queues/caches
 * never leak across accounts — the standing rule).
 *
 * A restricted account can take a like back but not give one (S4e): the
 * tap says why rather than flipping.
 */
export function useSpacePostLikes(
  spaceId: string,
  postIds: string[],
  reloadNonce = 0
) {
  const { user, profile } = useAuth();
  const uid = user?.uid ?? null;
  const { isRestricted } = useRestrictedStatus(uid ?? undefined);
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [deltas, setDeltas] = useState<Record<string, number>>({});
  const busyRef = useRef<Set<string>>(new Set());

  // Track which (uid, spaceId) pair the seeded set belongs to so account
  // or space switches clear all state, while pagination ("Load more") only
  // reads likes/{uid} for the newly appended post IDs.
  const scopeRef = useRef<string>(`${uid ?? ""}:${spaceId}`);
  const seededIdsRef = useRef<Set<string>>(new Set());
  const reloadRef = useRef<number>(reloadNonce);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const scope = `${uid ?? ""}:${spaceId}`;
    const scopeChanged = scopeRef.current !== scope;
    const reloaded = reloadRef.current !== reloadNonce;
    if (!scopeChanged && !reloaded) return;
    scopeRef.current = scope;
    reloadRef.current = reloadNonce;
    setDeltas({});
    if (scopeChanged) {
      seededIdsRef.current = new Set();
      busyRef.current.clear();
      setLiked(new Set());
    }
  }, [uid, spaceId, reloadNonce]);

  // Seed liked state once per unseen postId within the current (uid, space).
  // Mark IDs seeded only after the read settles without cancellation so a
  // StrictMode double-invoke or fast postIds update never permanently skips them.
  useEffect(() => {
    if (!uid || postIds.length === 0) return;
    const unseen = postIds.filter((id) => !seededIdsRef.current.has(id));
    if (unseen.length === 0) return;
    let cancelled = false;
    Promise.all(
      unseen.map(async (postId) => {
        try {
          const snap = await getDoc(
            doc(db, "spaces", spaceId, "posts", postId, "likes", uid)
          );
          return { postId, ok: true, liked: snap.exists() };
        } catch {
          return { postId, ok: false, liked: false };
        }
      })
    ).then((results) => {
      if (cancelled) return;
      const found: string[] = [];
      for (const r of results) {
        if (r.ok) seededIdsRef.current.add(r.postId);
        if (r.liked) found.push(r.postId);
      }
      if (found.length === 0) return;
      setLiked((prev) => {
        const next = new Set(prev);
        for (const id of found) next.add(id);
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [uid, spaceId, postIds]);

  // Read once per render and closed over below: the callback's memo
  // then depends on the name it sends, not on the whole profile object.
  const fromName = profile?.displayName || "Someone";

  const toggle = useCallback(
    async (postId: string) => {
      if (!uid || busyRef.current.has(postId)) return;
      const wasLiked = liked.has(postId);
      if (!wasLiked && isRestricted) {
        haptic("error");
        showRestrictedToast();
        return;
      }
      const startScope = `${uid}:${spaceId}`;
      busyRef.current.add(postId);
      haptic("light");
      // Optimistic flip.
      setLiked((prev) => {
        const next = new Set(prev);
        if (wasLiked) next.delete(postId);
        else next.add(postId);
        return next;
      });
      setDeltas((prev) => ({
        ...prev,
        [postId]: (prev[postId] ?? 0) + (wasLiked ? -1 : 1),
      }));
      try {
        const serverLiked = await setSpacePostLike(spaceId, postId, !wasLiked, {
          fromName,
        });
        if (!mountedRef.current || scopeRef.current !== startScope) return;
        // Reconcile if the server disagrees.
        if (serverLiked === wasLiked) {
          setLiked((prev) => {
            const next = new Set(prev);
            if (serverLiked) next.add(postId);
            else next.delete(postId);
            return next;
          });
          setDeltas((prev) => ({
            ...prev,
            [postId]: (prev[postId] ?? 0) + (serverLiked ? 1 : -1),
          }));
        }
      } catch (err) {
        if (!mountedRef.current || scopeRef.current !== startScope) return;
        // Revert the optimistic flip — honest failure, no silent lie.
        logger.error("[SpaceLikes] toggle failed:", err);
        setLiked((prev) => {
          const next = new Set(prev);
          if (wasLiked) next.add(postId);
          else next.delete(postId);
          return next;
        });
        setDeltas((prev) => ({
          ...prev,
          [postId]: (prev[postId] ?? 0) + (wasLiked ? 1 : -1),
        }));
        if (isRestrictedRefusal(err)) showRestrictedToast();
        else toast.error("Couldn’t update. Try again.");
      } finally {
        if (scopeRef.current === startScope) {
          busyRef.current.delete(postId);
        }
      }
    },
    [uid, spaceId, liked, fromName, isRestricted]
  );

  return { liked, deltas, toggle };
}
