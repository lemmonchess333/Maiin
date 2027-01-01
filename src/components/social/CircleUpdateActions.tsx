import { useLayoutEffect, useRef, useState } from "react";
import { Flag, Hand, Target } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { GOAL_SPACE_TEXT_MAX } from "@/features/goalSpace/goalSpaceTypes";
import { haptic } from "@/lib/haptic";
import { EVENT_COPY } from "@/features/goalSpace/circleEventCopy";

export type UpdateKind = "milestone" | "needs_support";

/** The caller keys this editor to the account and Circle. Closing the
 * sheet or opening another Circle discards the note, even on a slow send. */
export default function CircleUpdateActions({
  author,
  title,
  busy,
  onFocus,
  onShare,
  refused,
}: {
  author: string;
  title: string;
  busy: boolean;
  onFocus: () => void;
  onShare: (kind: UpdateKind, note: string) => Promise<boolean>;
  refused: () => boolean;
}) {
  const [draft, setDraft] = useState<{ kind: UpdateKind; note: string } | null>(
    null
  );
  const editor = useRef<HTMLDivElement>(null);
  const milestone = useRef<HTMLButtonElement>(null);
  const nudge = useRef<HTMLButtonElement>(null);
  const previous = useRef<UpdateKind | null>(null);
  const kind = draft?.kind;
  // Announce the preview without opening the keyboard for an optional
  // note. Restore the initiating control on Cancel or a successful send.
  useLayoutEffect(() => {
    if (kind && previous.current !== kind) {
      previous.current = kind;
      editor.current?.focus();
    } else if (!kind && previous.current && !busy) {
      const trigger = previous.current === "milestone" ? milestone : nudge;
      previous.current = null;
      trigger.current?.focus();
    }
  }, [kind, busy]);

  const startUpdate = (choice: UpdateKind) => {
    if (busy || refused()) return;
    haptic("light");
    setDraft({ kind: choice, note: "" });
  };
  const send = async () => {
    if (draft && (await onShare(draft.kind, draft.note.trim()))) setDraft(null);
  };
  return draft ? (
    <div
      ref={editor}
      tabIndex={-1}
      className="outline-none space-y-3 rounded-2xl bg-card p-[16px] surface-flat"
      role="group"
      aria-label="Circle update"
    >
      <p className="text-body break-words">
        <strong className="font-semibold">{author}</strong>{" "}
        {EVENT_COPY[draft.kind]}.
      </p>
      <textarea
        aria-label="Optional note"
        className="ds-input text-sm resize-none"
        rows={2}
        disabled={busy}
        placeholder={
          draft.kind === "milestone"
            ? "What did you achieve? (optional)"
            : "How could the circle help? (optional)"
        }
        maxLength={GOAL_SPACE_TEXT_MAX}
        value={draft.note}
        onChange={(e) => setDraft({ ...draft, note: e.target.value })}
      />
      <div className="flex flex-wrap gap-2 items-center">
        <Button variant="ghost" disabled={busy} onClick={() => setDraft(null)}>
          Cancel
        </Button>
        <Button
          className="flex-1 min-w-[min(10em,100%)] [overflow-wrap:anywhere]"
          loading={busy}
          onClick={() => void send()}
        >
          Share with {title}
        </Button>
      </div>
    </div>
  ) : (
    <div className="@container flex flex-wrap gap-1 border-y border-border/50 py-1">
      <Button
        variant="ghost"
        className="flex-1 basis-0 @max-[19em]:basis-full flex-col gap-1 px-1 py-2 text-xs"
        onClick={() => {
          haptic("light");
          onFocus();
        }}
      >
        <Target className="size-5" aria-hidden />
        Weekly focus
      </Button>
      <Button
        variant="ghost"
        className="min-w-fit flex-1 flex-col gap-1 px-1 py-2 text-xs"
        disabled={busy}
        ref={milestone}
        onClick={() => startUpdate("milestone")}
      >
        <Flag className="size-5" aria-hidden />
        Milestone
      </Button>
      <Button
        variant="ghost"
        className="min-w-fit flex-1 flex-col gap-1 px-1 py-2 text-xs"
        disabled={busy}
        ref={nudge}
        onClick={() => startUpdate("needs_support")}
      >
        <Hand className="size-5" aria-hidden />
        Need a nudge
      </Button>
    </div>
  );
}
