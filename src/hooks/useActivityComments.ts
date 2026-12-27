import {
  chooseParent,
  clearThread,
  forgetDraft,
  readDraft,
  storeDraft,
  subscribeDrafts,
} from "@/lib/commentDrafts";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DocumentSnapshot } from "firebase/firestore";
import { useAuth } from "@/lib/auth";
import {
  getComments,
  readActivityComment,
  addComment,
  deleteComment,
  toggleCommentReaction,
  isPermissionDenied,
  type CommentReaction,
} from "@/lib/socialApi";
import { OBJECTIONABLE_COMMENT_MESSAGE } from "@/lib/objectionableMessages";
import { loadWordFilter } from "@/lib/wordFilter";
import { haptic } from "@/lib/haptic";
import { toast } from "@/lib/toast";
import { logger } from "@/lib/logger";
import { describeRejection } from "@/lib/callableErrors";
import { useEmailVerificationGate } from "@/hooks/useEmailVerificationGate";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import {
  isRestrictedRefusal,
  showRestrictedToast,
} from "@/lib/accountRestriction";
import type { CommentPanel } from "@/components/social/CommentPanels";

export interface ActivityComment {
  id: string;
  parentCommentId?: string;
  authorId?: string;
  authorName?: string;
  authorPhotoURL?: string;
  text?: string;
  createdAt?: { toDate?: () => Date };
  /** One-tap reactions — uid arrays per key (server-written). */
  reactions?: Partial<Record<CommentReaction, string[]>>;
}

/**
 * One post's comments: reading them a page at a time, adding one, deleting
 * your own, reacting, and the comment being acted on (CommentPanels). The
 * feed's sheet (CommentSheet) and the post's own page (ActivityPost) both
 * run on it, through the same callables, so the two never disagree about
 * what a comment may say or who may see it.
 *
 * `active` starts the read: the sheet's open state, or true on the page.
 * `onUnavailable` is told when the post can no longer be read, after the
 * comments are cleared, so the surface can go.
 */
export function useActivityComments({
  activityId,
  targetCommentId,
  activityAuthorId,
  active,
  onCountChange,
  onUnavailable,
}: {
  activityId: string;
  targetCommentId?: string;
  activityAuthorId?: string;
  active: boolean;
  onCountChange?: (delta: number) => void;
  onUnavailable: () => void;
}) {
  const { user, profile } = useAuth();
  const gate = useEmailVerificationGate(user);
  const { blocked, ready: blockedReady = true } = useBlockedUsers();
  // A restricted account can read the thread but not add to it (S4e).
  const { isRestricted } = useRestrictedStatus(user?.uid);
  const [comments, setComments] = useState<ActivityComment[]>([]);
  const threadKey = JSON.stringify([user?.uid, activityId]);
  const draft = useSyncExternalStore(subscribeDrafts, () =>
    readDraft(threadKey)
  );
  const { text, parent } = draft;
  function setText(value: string) {
    if (!sendingRef.current) storeDraft(threadKey, { parent, text: value });
  }
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const loadingMoreRef = useRef(false);
  const reactingRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);
  const activityIdRef = useRef(activityId);
  useEffect(() => {
    activityIdRef.current = activityId;
  }, [activityId]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const [hasMore, setHasMore] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  /* One comment being acted on (options, report, block, delete) shows in
     place of the list; null is the list. */
  const [panel, setPanel] = useState<CommentPanel | null>(null);
  const lastDocRef = useRef<DocumentSnapshot | undefined>(undefined);
  /* Which read the list answers. Until the current one settles an empty
     list means "not loaded yet", not "no comments": the sheet said "No
     comments yet" under "Comments (3)" while it loaded, and kept saying
     it when the read failed. */
  const [attempt, setAttempt] = useState(0);
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) setAttempt((n) => n + 1);
  }
  const loadKey = JSON.stringify([threadKey, targetCommentId, attempt]);
  const watchParent = useRef(parent);
  useEffect(() => {
    watchParent.current = parent;
  }, [parent]);
  const [settled, setSettled] = useState<{ key: string; failed: boolean }>();
  const loading = settled?.key !== loadKey || !blockedReady;
  const failed = !loading && settled.failed;

  // The word filter loads with the comments, so Send rarely waits for it.
  useEffect(() => {
    if (active) void loadWordFilter().catch(() => {});
  }, [active]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    getComments(activityId)
      .then(async (result) => {
        const rows = [...result.comments] as ActivityComment[];
        const targets = [...new Set([targetCommentId, watchParent.current])];
        for (const id of targets) {
          if (!id || rows.some((c) => c.id === id)) continue;
          const target = await readActivityComment(activityId, id);
          if (target) rows.push(target);
        }
        if (cancelled) return;
        setComments(rows);
        lastDocRef.current = result.lastDoc;
        setHasMore(result.hasMore);
        setSettled({ key: loadKey, failed: false });
      })
      .catch((err) => {
        if (cancelled) return;
        // Packet 13 — the activity became inaccessible after the comments
        // opened. Clear them and say so neutrally rather than leave
        // now-private text on screen.
        if (isPermissionDenied(err)) {
          clearThread(threadKey);
          setComments([]);
          setHasMore(false);
          onUnavailable();
          toast.error("This activity is unavailable.");
        } else {
          logger.error("[comments] load failed", err);
        }
        setSettled({ key: loadKey, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [activityId, active, onUnavailable, loadKey, targetCommentId, threadKey]);

  const loadMore = async () => {
    if (!lastDocRef.current || loadingMoreRef.current) return;
    const targetActivityId = activityId;
    loadingMoreRef.current = true;
    try {
      const result = await getComments(
        targetActivityId,
        20,
        lastDocRef.current
      );
      if (!mountedRef.current || activityIdRef.current !== targetActivityId)
        return;
      setComments((prev) => {
        const seen = new Set(prev.map((c) => c.id));
        const next = (result.comments as ActivityComment[]).filter(
          (c) => !seen.has(c.id)
        );
        return [...prev, ...next];
      });
      lastDocRef.current = result.lastDoc;
      setHasMore(result.hasMore);
    } catch (err) {
      if (!mountedRef.current || activityIdRef.current !== targetActivityId)
        return;
      if (isPermissionDenied(err)) {
        setComments([]);
        setHasMore(false);
        onUnavailable();
        toast.error("This activity is unavailable.");
      } else {
        logger.error("[comments] load more failed", err);
      }
    } finally {
      loadingMoreRef.current = false;
    }
  };

  const send = async () => {
    const trimmed = text.trim();
    // Comments are public content: the callable refuses an unverified
    // email. Held here too so Enter cannot bypass the disabled button.
    if (
      !user ||
      !trimmed ||
      (parent && !replyTo) ||
      sending ||
      sendingRef.current ||
      gate.needsVerification ||
      isRestricted
    )
      return;
    const targetActivityId = activityId;
    sendingRef.current = true;
    // Client-side profanity check — UX-only; the server is the
    // trust boundary (addCommentCallable refuses the same text with
    // the same sentence, and the onCommentCreated trigger deletes
    // anything that got past it). Catching it here saves a round-trip.
    setSending(true);
    const filter = await loadWordFilter().catch(() => null);
    if (!mountedRef.current || activityIdRef.current !== targetActivityId) {
      sendingRef.current = false;
      return;
    }
    if (!filter || filter.containsProfanity(trimmed)) {
      sendingRef.current = false;
      setSending(false);
      toast.error(
        filter
          ? OBJECTIONABLE_COMMENT_MESSAGE
          : "Couldn’t post comment. Try again."
      );
      haptic("error");
      return;
    }
    haptic("light");
    const attemptDraft = {
      ...draft,
      error: undefined,
      clientId: draft.clientId ?? crypto.randomUUID(),
    };
    storeDraft(threadKey, attemptDraft);
    try {
      const result = await addComment(
        targetActivityId,
        user.uid,
        profile?.displayName || "User",
        trimmed,
        activityAuthorId,
        profile?.photoURL || undefined,
        {
          clientId: attemptDraft.clientId,
          ...(parent ? { parentCommentId: parent } : {}),
        }
      );
      forgetDraft(threadKey, attemptDraft);
      if (
        !result?.alreadyPosted ||
        !comments.some((c) => c.id === result.commentId)
      )
        onCountChange?.(1);
      if (!mountedRef.current || activityIdRef.current !== targetActivityId)
        return;
      // Isolate the post-add refresh so a transient read failure never
      // falsely claims the already-posted comment failed.
      try {
        const result = await getComments(targetActivityId);
        if (!mountedRef.current || activityIdRef.current !== targetActivityId)
          return;
        const refreshed = [...result.comments] as ActivityComment[];
        // A reply can land on page one while its parent is on a later page.
        if (parent && !refreshed.some((c) => c.id === parent)) {
          const ancestor = await readActivityComment(targetActivityId, parent);
          if (!mountedRef.current || activityIdRef.current !== targetActivityId)
            return;
          if (ancestor) refreshed.push(ancestor);
        }
        setComments(refreshed);
        lastDocRef.current = result.lastDoc;
        setHasMore(result.hasMore);
      } catch (refreshErr) {
        logger.error("[comments] refresh after send failed", refreshErr);
      }
    } catch (err) {
      if (!mountedRef.current || activityIdRef.current !== targetActivityId)
        return;
      if (readDraft(threadKey) === attemptDraft) {
        storeDraft(threadKey, {
          ...attemptDraft,
          error: parent ? "Reply didn’t send." : "Comment didn’t send.",
        });
      }
      if (parent && isPermissionDenied(err)) setAttempt((n) => n + 1);
      logger.error("[comments] send failed", err);
      if (isRestrictedRefusal(err)) {
        showRestrictedToast();
      } else {
        const reason = describeRejection(err);
        toast.error(
          reason
            ? `Couldn’t post comment. ${reason}`
            : "Couldn’t post comment. Try again."
        );
      }
      haptic("error");
    } finally {
      sendingRef.current = false;
      if (mountedRef.current && activityIdRef.current === targetActivityId) {
        setSending(false);
      }
    }
  };

  const remove = async (commentId: string) => {
    const targetActivityId = activityId;
    setDeletingId(commentId);
    try {
      await deleteComment(targetActivityId, commentId);
      onCountChange?.(-1);
      haptic("light");
      if (!mountedRef.current || activityIdRef.current !== targetActivityId)
        return;
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    } catch (err) {
      if (!mountedRef.current || activityIdRef.current !== targetActivityId)
        return;
      // The callable's failed-precondition sentence is the diagnosis; a
      // swallowed error leaves the row in place with no explanation.
      logger.error("[comments] delete failed", err);
      const reason = describeRejection(err);
      toast.error(
        reason
          ? `Couldn’t delete comment. ${reason}`
          : "Couldn’t delete comment. Try again."
      );
      haptic("error");
    } finally {
      if (mountedRef.current && activityIdRef.current === targetActivityId) {
        setDeletingId(null);
      }
    }
  };

  // Optimistic reaction toggle — flip locally, reconcile via the callable,
  // revert on failure (same optimistic pattern as the feed's props).
  const applyReaction = (
    prev: ActivityComment[],
    commentId: string,
    reaction: CommentReaction,
    uid: string
  ): ActivityComment[] =>
    prev.map((c) => {
      if (c.id !== commentId) return c;
      const current = c.reactions?.[reaction] ?? [];
      const next = current.includes(uid)
        ? current.filter((u) => u !== uid)
        : [...current, uid];
      return { ...c, reactions: { ...c.reactions, [reaction]: next } };
    });

  const react = async (commentId: string, reaction: CommentReaction) => {
    if (!user) return;
    const reactKey = `${activityId}:${commentId}:${reaction}`;
    if (reactingRef.current.has(reactKey)) return;
    // A restricted account can take a reaction back, not add one (S4e).
    const adding = !(
      comments.find((c) => c.id === commentId)?.reactions?.[reaction] ?? []
    ).includes(user.uid);
    if (adding && isRestricted) {
      haptic("error");
      showRestrictedToast();
      return;
    }
    const targetActivityId = activityId;
    reactingRef.current.add(reactKey);
    haptic("light");
    setComments((prev) => applyReaction(prev, commentId, reaction, user.uid));
    try {
      await toggleCommentReaction(targetActivityId, commentId, reaction);
    } catch (err) {
      if (!mountedRef.current || activityIdRef.current !== targetActivityId)
        return;
      // Revert the optimistic flip (toggle is symmetric).
      setComments((prev) => applyReaction(prev, commentId, reaction, user.uid));
      haptic("error");
      if (isRestrictedRefusal(err)) showRestrictedToast();
      // The haptic alone says nothing on the web.
      else toast.error("Couldn’t update your reaction. Try again.");
    } finally {
      reactingRef.current.delete(reactKey);
    }
  };

  /* Comments by someone you blocked, or who blocked you, drop out of the
     list, as their posts drop out of the feed (S4a: a block takes effect
     on the next render). Your own are never in the blocked set. */
  const visible =
    blockedReady && !loading && !failed
      ? comments.filter((c) => !c.authorId || !blocked.has(c.authorId))
      : [];
  const replyTo = parent ? visible.find((c) => c.id === parent) : undefined;

  return {
    targetCommentId,
    reply: (id: string) => {
      if (!sendingRef.current) chooseParent(threadKey, id);
    },
    viewerUid: user?.uid ?? null,
    comments: visible,
    status: !blockedReady
      ? ("loading" as const)
      : visible.length > 0
        ? null
        : loading
          ? ("loading" as const)
          : failed
            ? ("failed" as const)
            : ("empty" as const),
    retry: () => setAttempt((n) => n + 1),
    hasMore,
    loadMore,
    panel,
    setPanel,
    deletingId,
    remove,
    react,
    composer: {
      replyName: replyTo ? replyTo.authorName || "Member" : undefined,
      targetPending: !!parent && (loading || failed),
      targetGone: !!parent && !loading && !failed && !replyTo,
      sendError: draft.error,
      cancelReply: parent
        ? () => {
            if (!sendingRef.current) {
              if (!replyTo || !text) forgetDraft(threadKey, draft);
              else chooseParent(threadKey);
            }
          }
        : undefined,
      text,
      onTextChange: setText,
      onSend: send,
      sending,
      needsVerification: gate.needsVerification,
      onRecheck: gate.recheck,
      isRestricted,
    },
  };
}

export type ActivityComments = ReturnType<typeof useActivityComments>;
