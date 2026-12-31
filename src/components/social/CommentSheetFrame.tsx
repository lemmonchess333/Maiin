import type { ReactNode, Ref } from "react";
import { ArrowUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { PRESS_BUTTON } from "@/components/ui/buttonClasses";
import { Spinner } from "@/components/ui/Spinner";
import VerifyEmailNotice from "./VerifyEmailNotice";
import RestrictedNotice from "./RestrictedNotice";
import { COMMENT_MAX_CHARS } from "@/lib/commentLimit";
import { haptic } from "@/lib/haptic";

export interface CommentComposerProps {
  replyName?: string;
  cancelReply?: () => void;
  targetPending?: boolean;
  targetGone?: boolean;
  sendError?: string;
  text: string;
  onTextChange: (text: string) => void;
  onSend: () => void;
  sending: boolean;
  /** Comments are public: an unverified email reads but can't add one. */
  needsVerification: boolean;
  onRecheck: () => Promise<boolean>;
  /** A restricted account reads the thread but can't add to it (S4e). */
  isRestricted: boolean;
  /** Quick replies, offered on a session's post only. */
  quickChips?: string[];
  inputRef?: Ref<HTMLInputElement>;
}

interface CommentSheetFrameProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The count the card that opened the sheet shows. */
  commentCount: number;
  /** A comment being acted on (CommentPanels), shown in place of the list. */
  panel: ReactNode;
  /** The list before it has a comment to show, or null once it has one. */
  status: "loading" | "failed" | "empty" | null;
  onRetry: () => void;
  composer: CommentComposerProps;
  /** The box the comments scroll in. */
  listRef?: Ref<HTMLDivElement>;
  /** The comments, and anything under them. */
  children: ReactNode;
}

/**
 * The comment sheet, whichever post it opens on. A session in the feed
 * and a post in a Space read their comments from different callables and
 * draw their rows differently (only the feed's take reactions), but the
 * sheet around them is this one: the same title with the count, the same
 * empty, loading and failed states, and the same field and Send button
 * under the list, which scrolls while they stay put.
 */
export default function CommentSheetFrame({
  open,
  onOpenChange,
  commentCount,
  panel,
  status,
  onRetry,
  composer,
  listRef,
  children,
}: CommentSheetFrameProps) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={`Comments${commentCount > 0 ? ` (${commentCount})` : ""}`}
      maxHeight="max-h-[70dvh]"
    >
      {panel ? (
        // Report, Block user and Delete happen in the sheet, in place of
        // the list (CommentPanels says why a dialog cannot go over it).
        <div className="flex-1 min-h-0 overflow-y-auto px-[16px] py-3">
          {panel}
        </div>
      ) : (
        <>
          <div
            ref={listRef}
            className="flex-1 min-h-0 overflow-y-auto px-[16px] py-3 space-y-3"
          >
            <CommentListStatus status={status} onRetry={onRetry} />
            {children}
          </div>
          <CommentComposer {...composer} />
        </>
      )}
    </BottomSheet>
  );
}

/** A thread before it has a comment to show: loading, failed with Try
 *  again, or empty. The sheet's and the post page's (ActivityPostComments). */
export function CommentListStatus({
  status,
  onRetry,
}: {
  status: "loading" | "failed" | "empty" | null;
  onRetry: () => void;
}) {
  if (status === "loading")
    return (
      <div className="flex justify-center py-8">
        <Spinner size="sm" variant="muted" label="Loading comments" />
      </div>
    );
  if (status === "failed")
    return (
      <div className="text-center py-8 space-y-2" role="alert">
        <p className="text-sm font-medium text-foreground">
          Couldn’t load comments
        </p>
        <p className="text-xs text-muted-foreground">
          Check your connection and try again.
        </p>
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  if (status === "empty")
    return (
      <div className="text-center py-8 space-y-1">
        <p className="text-sm font-medium text-foreground">No comments yet</p>
        <p className="text-xs text-muted-foreground">
          Be the first to leave a comment
        </p>
      </div>
    );
  return null;
}

/** The field and Send under a post's comments: at the foot of the sheet,
 *  and pinned above the tab bar on the post's own page
 *  (ActivityPostComments). */
export function CommentComposer({
  text,
  onTextChange,
  onSend,
  sending,
  needsVerification,
  onRecheck,
  isRestricted,
  quickChips,
  inputRef,
  replyName,
  cancelReply,
  targetGone,
  targetPending,
  sendError,
}: CommentComposerProps) {
  const held = sending || needsVerification || isRestricted || targetPending;
  return (
    <div className="px-[16px] pt-3 pb-4 space-y-2">
      {isRestricted ? (
        <RestrictedNotice />
      ) : (
        needsVerification && (
          <VerifyEmailNotice action="comment" onRecheck={onRecheck} />
        )
      )}
      {cancelReply && (
        <div className="flex flex-wrap items-center justify-between gap-x-2 text-sm">
          <p className="min-w-0 flex-1 break-words" role="status">
            {targetPending
              ? "Checking comment…"
              : targetGone
                ? "Original comment unavailable. You can copy your text."
                : "Replying to " + replyName}
          </p>
          <Button
            variant="ghost"
            disabled={sending || targetPending}
            onClick={cancelReply}
          >
            {targetGone ? "Discard reply" : "Cancel reply"}
          </Button>
        </div>
      )}
      {sendError && !targetGone && (
        <div role="alert" className="flex items-center justify-between text-sm">
          <span>{sendError}</span>
          <Button variant="ghost" disabled={held} onClick={onSend}>
            Try again
          </Button>
        </div>
      )}
      {quickChips && quickChips.length > 0 && !isRestricted && !targetGone && (
        <div
          data-no-page-swipe
          className="-mx-[16px] flex gap-2 overflow-x-auto px-[16px] pt-0.5 pb-1.5"
        >
          {quickChips.map((chip) => (
            <button
              type="button"
              key={chip}
              onClick={() => {
                haptic("select");
                onTextChange(chip);
              }}
              /* White plates on the page's grey: a grey pill beside a
                 field read as one already picked. */
              className={cn(
                "shrink-0 min-h-[44px] px-[14px] rounded-full bg-card surface-flat text-sm font-medium text-foreground dark:bg-muted dark:chip-edge focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                PRESS_BUTTON
              )}
            >
              {chip}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          // Enter sends, unless it is ending a word being composed (IME).
          onKeyDown={(e) =>
            e.key === "Enter" && !e.nativeEvent.isComposing && onSend()
          }
          enterKeyHint="send"
          maxLength={COMMENT_MAX_CHARS}
          placeholder="Add a comment…"
          aria-label="Add a comment"
          disabled={held}
          readOnly={targetGone}
          className="ds-input min-w-0 flex-1 rounded-full px-[16px] text-base"
        />
        <IconButton
          variant="primary"
          onClick={onSend}
          disabled={held || targetGone || !text.trim()}
          aria-label="Send"
          icon={<ArrowUp strokeWidth={2.5} />}
          className="self-end rounded-full disabled:bg-foreground/8 disabled:text-muted-foreground disabled:opacity-100"
        />
      </div>
    </div>
  );
}
