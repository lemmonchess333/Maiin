import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { m, AnimatePresence } from "framer-motion";
import { DURATION_BASE, EASE_OUT } from "@/lib/motion";
import { useMotionSafe } from "@/hooks/useMotionSafe";
import MotionMaxRoot from "@/components/MotionMaxRoot";
import { MoreHorizontal, Trash2 } from "lucide-react";
import type { CommentReaction } from "@/lib/socialApi";
import { getTimeAgo } from "@/lib/timeAgo";
import BlockAwareAvatar from "./BlockAwareAvatar";
import ProfileLink from "./ProfileLink";
import type { ActivityComments } from "@/hooks/useActivityComments";

const REACTION_EMOJI: Record<CommentReaction, string> = {
  muscle: "💪",
  fire: "🔥",
};
const REACTION_KEYS = Object.keys(REACTION_EMOJI) as CommentReaction[];

/**
 * A post's comments, one row each: the author, the text, when, the two
 * reactions, and Delete on your own or the options for someone else's.
 * Drawn the same in the feed's comment sheet and on the post's own page.
 */
export default function ActivityCommentRows({
  thread,
  onReply,
}: {
  onReply?: () => void;
  thread: ActivityComments;
}) {
  const { comments, viewerUid, deletingId, setPanel, react } = thread;
  const motionSafe = useMotionSafe();
  const highlight = useRef<HTMLDivElement>(null);
  const targetFound = comments.some((c) => c.id === thread.targetCommentId);
  useEffect(() => {
    if (!targetFound || !highlight.current) return;
    highlight.current.scrollIntoView?.({ block: "center" });
    const el = highlight.current;
    const timer = window.setTimeout(
      () => el.removeAttribute("data-highlight"),
      1430
    );
    return () => window.clearTimeout(timer);
  }, [targetFound, thread.targetCommentId]);
  const byId = new Map(comments.map((c) => [c.id, c]));
  // Keep whole families together when the parent is in this page.
  const children = new Map<string, ActivityComments["comments"]>();
  for (const c of comments)
    if (c.parentCommentId && byId.has(c.parentCommentId)) {
      children.set(c.parentCommentId, [
        ...(children.get(c.parentCommentId) ?? []),
        c,
      ]);
    }
  const ordered: typeof comments = [];
  const seen = new Set<string>();
  function append(c: (typeof comments)[number]) {
    if (seen.has(c.id)) return;
    seen.add(c.id);
    ordered.push(c);
    for (const reply of children.get(c.id) ?? []) append(reply);
  }
  comments
    .filter((c) => !c.parentCommentId || !byId.has(c.parentCommentId))
    .forEach(append);
  comments.forEach(append);
  return (
    <MotionMaxRoot>
      {/* initial={false}: the thread opens settled; a comment added or
          deleted while it is open still animates. */}
      <AnimatePresence initial={false}>
        {ordered.map((c) => {
          const timeAgo = c.createdAt?.toDate
            ? getTimeAgo(c.createdAt.toDate())
            : "";
          const isOwn = viewerUid === c.authorId;

          return (
            <m.div
              key={c.id}
              ref={c.id === thread.targetCommentId ? highlight : undefined}
              data-highlight={c.id === thread.targetCommentId ? "" : undefined}
              /* Position only: a row whose height changes (its reactions
                 wrapping) is redrawn at its size, not stretched to it. */
              layout="position"
              initial={motionSafe({ opacity: 0, y: 10 })}
              animate={{ opacity: 1, y: 0 }}
              exit={motionSafe({ opacity: 0, x: -100, height: 0 })}
              transition={{ duration: DURATION_BASE, ease: EASE_OUT }}
              className={
                "flex gap-2 group rounded-xl data-[highlight]:bg-foreground/10 motion-safe:transition-colors " +
                (c.parentCommentId ? "ml-5 border-l border-border pl-2" : "")
              }
            >
              <ProfileLink
                uid={c.authorId}
                ariaLabel={`View ${c.authorName}’s profile`}
                className="shrink-0"
              >
                <BlockAwareAvatar
                  uid={c.authorId}
                  photoURL={c.authorPhotoURL}
                  displayName={c.authorName}
                  size="sm"
                />
              </ProfileLink>
              {/* Phase-6 hierarchy fix (visual audit W9): the message is
              the primary content — it reads at text-sm in foreground,
              with author (semibold) and timestamp (caption) as the
              supporting metadata. */}
              <div className="flex-1 min-w-0">
                {c.parentCommentId && (
                  <p className="text-xs text-muted-foreground">
                    {byId.get(c.parentCommentId)?.authorName
                      ? "Reply to " + byId.get(c.parentCommentId)?.authorName
                      : "Reply"}
                  </p>
                )}
                <p className="text-sm leading-snug break-words">
                  <ProfileLink
                    uid={c.authorId}
                    className="text-xs font-semibold text-foreground hover:underline"
                  >
                    {c.authorName}
                  </ProfileLink>{" "}
                  <span className="text-foreground/90">{c.text}</span>
                </p>
                {/* The time and the reactions wrap under each other when
                    the column is too narrow for both (large text on a
                    small phone) rather than running past the edge. */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-0.5">
                  <p className="text-micro text-muted-foreground">{timeAgo}</p>
                  {!thread.composer.isRestricted && (
                    <Button
                      variant="ghost"
                      disabled={thread.composer.sending}
                      className="px-1 text-xs"
                      aria-label={"Reply to " + (c.authorName || "member")}
                      onClick={() => {
                        thread.reply(c.id);
                        onReply?.();
                      }}
                    >
                      Reply
                    </Button>
                  )}
                  {/* One-tap reactions. p-2.5/-m-1.5 inflates each chip's
                  hit area toward the 44px floor without bloating the
                  row visually (the sibling hand's -m trick). */}
                  {REACTION_KEYS.map((k) => {
                    const uids = c.reactions?.[k] ?? [];
                    const mine = !!viewerUid && uids.includes(viewerUid);
                    const word = k === "muscle" ? "strong" : "fire";
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => react(c.id, k)}
                        aria-pressed={mine}
                        /* With a count drawn beside the emoji, the name
                           starts with it ("2 fire reactions, add yours"),
                           as Voice Control is spoken to with the words on
                           the screen (WCAG 2.5.3), then what a tap does. */
                        aria-label={
                          uids.length > 0
                            ? `${uids.length} ${word} ${uids.length === 1 ? "reaction" : "reactions"}, ${mine ? "remove yours" : "add yours"}`
                            : `Add ${word} reaction`
                        }
                        className="p-2.5 -m-1.5"
                      >
                        <span
                          className={`inline-flex items-center gap-1 h-6 px-2 rounded-full text-xs transition-colors ${
                            mine
                              ? "bg-primary/10 text-foreground"
                              : uids.length > 0
                                ? "bg-muted/70 text-foreground/80"
                                : "bg-muted/40 text-muted-foreground"
                          }`}
                        >
                          {REACTION_EMOJI[k]}
                          {uids.length > 0 && (
                            <span className="font-medium">{uids.length}</span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              {/* Always visible (W10): there is no hover on a phone. 44 px
              at every text size, so the comment keeps the width the text
              gains. */}
              {isOwn ? (
                <button
                  type="button"
                  onClick={() => setPanel({ kind: "delete", comment: c })}
                  disabled={deletingId === c.id}
                  className="size-[44px] inline-flex items-center justify-center text-muted-foreground hover:text-destructive-strong active:text-destructive-strong transition-colors shrink-0"
                  aria-label="Delete comment"
                >
                  <Trash2 className="size-3.5" />
                </button>
              ) : c.authorId ? (
                // Someone else's comment: Report and Block user (App
                // Review 1.2), and Delete on your own post, one tap away
                // like the feed card's menu.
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
            </m.div>
          );
        })}
      </AnimatePresence>

      {thread.hasMore && (
        <button
          type="button"
          onClick={() => void thread.loadMore()}
          className="text-xs text-foreground font-medium hover:underline w-full text-center min-h-[44px] inline-flex items-center justify-center"
        >
          Load more comments
        </button>
      )}
    </MotionMaxRoot>
  );
}
