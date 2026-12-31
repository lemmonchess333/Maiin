import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { DocumentSnapshot } from "firebase/firestore";
import { MoreHorizontal, Trash2 } from "lucide-react";
import { describeRejection } from "@/lib/callableErrors";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import Avatar from "@/components/Avatar";
import ProfileLink from "@/components/social/ProfileLink";
import CommentPanels, {
  type CommentPanel,
} from "@/components/social/CommentPanels";
import CommentSheetFrame from "@/components/social/CommentSheetFrame";
import { useAuth } from "@/lib/auth";
import {
  addSpacePostComment,
  deleteSpacePostComment,
  getSpacePostComments,
  type SpacePostComment,
} from "@/lib/socialApi";
import { OBJECTIONABLE_COMMENT_MESSAGE } from "@/lib/objectionableMessages";
import { loadWordFilter } from "@/lib/wordFilter";
import { spacePostCommentReportTargetId } from "@/lib/reportTargetIds";
import { getTimeAgo } from "@/lib/timeAgo";
import { toast } from "@/lib/toast";
import { haptic } from "@/lib/haptic";
import { logger } from "@/lib/logger";
import { useEmailVerificationGate } from "@/hooks/useEmailVerificationGate";
import { useBlockedUsers } from "@/hooks/useBlockedUsers";
import { useRestrictedStatus } from "@/hooks/useRestrictedStatus";
import {
  isRestrictedRefusal,
  showRestrictedToast,
} from "@/lib/accountRestriction";

/**
 * SOC-P2g — comments on a Space post. The rows are drawn here against
 * the space callables rather than parameterising the activity
 * CommentSheet across two backends with different capabilities (space
 * comments ship without reactions in v1 — an honest smaller surface, not
 * a downgrade). The sheet around them is the activity sheet's own,
 * CommentSheetFrame: the same title with the count, the same empty and
 * failed states, the same field and Send button.
 *
 * Moderation is the same as on the activity sheet (App Review 1.2):
 * someone else's comment can be reported (target `space_post_comment`)
 * and its author blocked, a blocked author's comments drop out of the
 * list, and the post's author can delete anyone's. Those happen in the
 * sheet, in place of the list (CommentPanels). Objectionable text is
 * refused before it is sent, with the sentence the callable refuses it with.
 *
 * Reads are tap-gated by construction: the sheet only mounts its fetch
 * when opened. It lists the newest comments, oldest first, and reads the
 * ones before them on a tap; with some to read, it opens at its end, where
 * the newest are. Adds/deletes report a count delta up so the
 * card's commentCount stays truthful without refetching the post.
 */
export default function SpaceCommentSheet({
  spaceId,
  postId,
  postAuthorId,
  open,
  onOpenChange,
  commentCount,
  onCountChange,
}: {
  spaceId: string;
  postId: string;
  /** Who wrote the post: they may delete anyone's comment on it. Asked of
   *  every caller, so none leaves it out unseen. */
  postAuthorId: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The count the post's card shows, for the sheet's title. */
  commentCount: number;
  /** +1 per posted comment, -1 per deleted — the card's optimistic delta. */
  onCountChange: (delta: number) => void;
}) {
  const { user, profile } = useAuth();
  const gate = useEmailVerificationGate(user);
  const { blocked, ready: blockedReady = true } = useBlockedUsers();
  // A restricted account can read the comments but not add one (S4e).
  const { isRestricted } = useRestrictedStatus(user?.uid);
  const [comments, setComments] = useState<SpacePostComment[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** Where the comments before the ones listed start; null without any. */
  const [earlier, setEarlier] = useState<DocumentSnapshot | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  /** The comment at the top of the list and where it stood, while earlier
   *  ones go in above it. */
  const keepPlaceRef = useRef<{ id: string; top: number } | null>(null);
  /** A long thread has landed and has not been shown yet. */
  const openAtEndRef = useRef(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  // The comment being sent and its id, until it is known to have gone: the
  // same words sent again after a lost answer are the same comment.
  const attemptRef = useRef<{ text: string; clientId: string } | null>(null);
  const mountedRef = useRef(true);
  const scopeKey = `${spaceId}/${postId}`;
  const scopeKeyRef = useRef(scopeKey);
  useEffect(() => {
    scopeKeyRef.current = scopeKey;
  }, [scopeKey]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  /* One comment being acted on (options, report, block, delete) shows in
     place of the list; null is the list. A closed sheet reopens on the
     list. */
  const [panel, setPanel] = useState<CommentPanel | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setPanel(null);
  }
  const loadedForRef = useRef<string | null>(null);
  /** The post's comments are on the list, rather than still being read or
   *  failed: a comment just sent can go straight in among them. */
  const listedRef = useRef(false);
  /** Counts the reads, so one overtaken by a later one changes nothing. */
  const readRef = useRef(0);

  const load = useCallback(async () => {
    const keyAtStart = `${spaceId}/${postId}`;
    const read = ++readRef.current;
    const overtaken = () =>
      !mountedRef.current ||
      scopeKeyRef.current !== keyAtStart ||
      readRef.current !== read;
    listedRef.current = false;
    setComments(null);
    setEarlier(null);
    setFailed(false);
    try {
      const page = await getSpacePostComments(spaceId, postId);
      if (overtaken()) return;
      listedRef.current = true;
      openAtEndRef.current = page.earlier !== null;
      setComments(page.comments);
      setEarlier(page.earlier);
    } catch (err) {
      if (overtaken()) return;
      // Said in the sheet, with Try again, not as "No comments yet".
      logger.error("[SpaceComments] load failed", err);
      loadedForRef.current = null;
      setFailed(true);
    }
  }, [spaceId, postId]);

  const rowTop = (id: string) =>
    listRef.current
      ?.querySelector(`[data-comment="${CSS.escape(id)}"]`)
      ?.getBoundingClientRect().top;

  const showEarlier = async () => {
    if (!earlier || loadingEarlier) return;
    const keyAtStart = scopeKey;
    setLoadingEarlier(true);
    try {
      const page = await getSpacePostComments(spaceId, postId, earlier);
      if (!mountedRef.current || scopeKeyRef.current !== keyAtStart) return;
      const first = visibleComments?.[0]?.id;
      const top = first && rowTop(first);
      keepPlaceRef.current =
        first && typeof top === "number" ? { id: first, top } : null;
      setComments((prev) => [...page.comments, ...(prev ?? [])]);
      setEarlier(page.earlier);
    } catch (err) {
      logger.error("[SpaceComments] earlier comments failed", err);
      if (!mountedRef.current || scopeKeyRef.current !== keyAtStart) return;
      toast.error("Couldn’t load earlier comments. Try again.");
    } finally {
      if (mountedRef.current) setLoadingEarlier(false);
    }
  };

  // The comment being read stays where it was: an iPhone does not hold a
  // list's place when rows go in above it.
  useLayoutEffect(() => {
    const kept = keepPlaceRef.current;
    keepPlaceRef.current = null;
    const now = kept && rowTop(kept.id);
    if (kept && typeof now === "number" && listRef.current)
      listRef.current.scrollTop += now - kept.top;
  }, [comments]);

  // Someone told of a new comment is here for the last one, which would
  // otherwise be a few screens down. The list waits for the blocks.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!openAtEndRef.current || !blockedReady || !list) return;
    openAtEndRef.current = false;
    list.scrollTop = list.scrollHeight;
  }, [comments, blockedReady]);

  // The word filter loads with the sheet, so Send rarely waits for it.
  useEffect(() => {
    if (open) void loadWordFilter().catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const key = `${spaceId}/${postId}`;
    if (loadedForRef.current === key) return;
    loadedForRef.current = key;
    void load();
  }, [open, spaceId, postId, load]);

  const send = async () => {
    const trimmed = text.trim();
    // Comments are public content: the callable refuses an unverified
    // email. Held here as well as on the button.
    if (
      !user ||
      !trimmed ||
      sending ||
      sendingRef.current ||
      gate.needsVerification ||
      isRestricted
    )
      return;
    const keyAtStart = scopeKey;
    sendingRef.current = true;
    // The word filter, caught before the round-trip. The callable is the
    // boundary and refuses the same text with the same sentence.
    setSending(true);
    const filter = await loadWordFilter().catch(() => null);
    if (!mountedRef.current || scopeKeyRef.current !== keyAtStart) {
      sendingRef.current = false;
      return;
    }
    if (!filter || filter.containsProfanity(trimmed)) {
      sendingRef.current = false;
      setSending(false);
      toast.error(
        filter
          ? OBJECTIONABLE_COMMENT_MESSAGE
          : "Couldn’t post the comment. Try again."
      );
      haptic("error");
      return;
    }
    haptic("light");
    const attempt =
      attemptRef.current?.text === trimmed
        ? attemptRef.current
        : { text: trimmed, clientId: crypto.randomUUID() };
    attemptRef.current = attempt;
    try {
      const { commentId, alreadyPosted } = await addSpacePostComment(
        spaceId,
        postId,
        trimmed,
        profile?.displayName || undefined,
        profile?.photoURL || undefined,
        attempt.clientId
      );
      if (attemptRef.current === attempt) attemptRef.current = null;
      // Read since the first send went through, it is counted and listed.
      if (!alreadyPosted || !comments?.some((c) => c.id === commentId))
        onCountChange(1);
      if (!mountedRef.current || scopeKeyRef.current !== keyAtStart) return;
      setText("");
      if (!listedRef.current) {
        // On its own it would read as the only comment on the post.
        loadedForRef.current = keyAtStart;
        void load();
        return;
      }
      setComments((prev) => [
        ...(prev ?? []).filter((c) => c.id !== commentId),
        {
          id: commentId,
          authorId: user.uid,
          authorName: profile?.displayName || "You",
          ...(profile?.photoURL ? { authorPhotoURL: profile.photoURL } : {}),
          text: trimmed,
          createdAt: { toDate: () => new Date() },
        },
      ]);
    } catch (err) {
      if (!mountedRef.current || scopeKeyRef.current !== keyAtStart) return;
      logger.error("[SpaceComments] send failed", err);
      if (isRestrictedRefusal(err)) {
        showRestrictedToast();
      } else {
        const reason = describeRejection(err);
        toast.error(
          reason
            ? `Couldn’t post the comment. ${reason}`
            : "Couldn’t post the comment. Try again."
        );
      }
    } finally {
      sendingRef.current = false;
      if (mountedRef.current && scopeKeyRef.current === keyAtStart) {
        setSending(false);
      }
    }
  };

  const remove = async (commentId: string) => {
    const keyAtStart = scopeKey;
    try {
      await deleteSpacePostComment(spaceId, postId, commentId);
      onCountChange(-1);
      haptic("light");
      if (!mountedRef.current || scopeKeyRef.current !== keyAtStart) return;
      setComments((prev) => (prev ?? []).filter((c) => c.id !== commentId));
    } catch (err) {
      if (!mountedRef.current || scopeKeyRef.current !== keyAtStart) return;
      logger.error("[SpaceComments] delete failed", err);
      const reason = describeRejection(err);
      toast.error(
        reason
          ? `Couldn’t delete the comment. ${reason}`
          : "Couldn’t delete the comment. Try again."
      );
    }
  };

  /* Comments by someone either side of a block with you drop out, as
     their posts drop out of the space (Space.tsx). Your own are never in
     the blocked set. Wait until blockedReady so a blocked author cannot flash. */
  const visibleComments =
    blockedReady && comments !== null
      ? comments.filter((c) => !c.authorId || !blocked.has(c.authorId))
      : null;

  return (
    <CommentSheetFrame
      open={open}
      onOpenChange={onOpenChange}
      commentCount={commentCount}
      panel={
        panel && (
          <CommentPanels
            panel={panel}
            onChange={setPanel}
            reportTarget={(comment) => ({
              targetType: "space_post_comment",
              targetId: spacePostCommentReportTargetId(
                spaceId,
                postId,
                comment.id
              ),
            })}
            onDelete={(comment) => void remove(comment.id)}
            ownPost={!!user && user.uid === postAuthorId}
          />
        )
      }
      status={
        visibleComments === null
          ? failed
            ? "failed"
            : "loading"
          : visibleComments.length === 0 && !earlier
            ? "empty"
            : null
      }
      onRetry={() => void load()}
      composer={{
        text,
        onTextChange: setText,
        onSend: send,
        sending,
        needsVerification: gate.needsVerification,
        onRecheck: gate.recheck,
        isRestricted,
      }}
      listRef={listRef}
    >
      {visibleComments && earlier && (
        <Button
          variant="ghost"
          fullWidth
          loading={loadingEarlier}
          onClick={() => void showEarlier()}
        >
          Show earlier comments
        </Button>
      )}
      {visibleComments?.map((c) => {
        const isOwn = user?.uid === c.authorId;
        return (
          <div
            key={c.id}
            data-comment={c.id}
            className="flex items-start gap-2.5"
          >
            <ProfileLink
              uid={c.authorId}
              ariaLabel={`View ${c.authorName || "athlete"}’s profile`}
              onClick={() => onOpenChange(false)}
              className="shrink-0"
            >
              <Avatar
                photoURL={c.authorPhotoURL}
                displayName={c.authorName || "Athlete"}
                size="sm"
              />
            </ProfileLink>
            <div className="flex-1 min-w-0">
              <div className="flex items-baseline gap-2 min-w-0">
                <ProfileLink
                  uid={c.authorId}
                  onClick={() => onOpenChange(false)}
                  className="block min-w-0 text-sm font-semibold text-foreground truncate hover:underline"
                >
                  {c.authorName || "Athlete"}
                </ProfileLink>
                <span className="text-micro text-muted-foreground shrink-0">
                  {c.createdAt?.toDate ? getTimeAgo(c.createdAt.toDate()) : ""}
                </span>
              </div>
              <p className="text-sm text-foreground/90 leading-snug whitespace-pre-wrap break-words">
                {c.text}
              </p>
            </div>
            {/* The row's control is 44 px at every text size, so the
                comment keeps the width the text gains. */}
            {isOwn ? (
              <IconButton
                aria-label="Delete comment"
                onClick={() => setPanel({ kind: "delete", comment: c })}
                icon={<Trash2 className="size-4" />}
                className="size-[44px] text-muted-foreground"
              />
            ) : c.authorId ? (
              // Someone else's comment: Report and Block user, and Delete
              // on your own post.
              <IconButton
                aria-label={
                  c.authorName
                    ? `More options for ${c.authorName}’s comment`
                    : "More options for this comment"
                }
                onClick={() => setPanel({ kind: "options", comment: c })}
                icon={<MoreHorizontal className="size-4" />}
                className="size-[44px] text-muted-foreground"
              />
            ) : null}
          </div>
        );
      })}
    </CommentSheetFrame>
  );
}
