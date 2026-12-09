import { Flame, Check } from "lucide-react";
import { THEME } from "@/lib/theme";
import { Button } from "@/components/ui/Button";
import BlockAwareAvatar from "@/components/social/BlockAwareAvatar";
import type { KudosCandidate } from "@/lib/postCompletionKudos";

/**
 * Phase 2 — post-completion props prompt. Calm, optional, shown only AFTER a
 * session completes when someone the user follows also trained recently. Pure
 * presentational; all logic + rate-limiting lives in usePostCompletionKudos.
 */
export default function PostCompletionKudos({
  candidate,
  sending,
  sent,
  onSend,
  onDismiss,
}: {
  candidate: KudosCandidate | null;
  sending: boolean;
  sent: boolean;
  onSend: () => void;
  onDismiss: () => void;
}) {
  if (!candidate) return null;
  const verb = candidate.type === "run" ? "ran" : "trained";
  const when = candidate.when ?? "today";
  const headline =
    when === "today"
      ? `${candidate.authorName} also ${verb} today`
      : when === "yesterday"
        ? `${candidate.authorName} ${verb} yesterday`
        : `${candidate.authorName} ${verb} recently`;

  return (
    <div className="rounded-2xl bg-card border border-border/60 dark:border-transparent surface-flat p-4">
      <div className="flex items-center gap-3">
        <BlockAwareAvatar
          uid={candidate.authorId}
          photoURL={candidate.authorPhotoURL}
          displayName={candidate.authorName}
          size="md"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground leading-snug">
            {headline}
          </p>
          <p className="text-xs text-muted-foreground leading-snug">
            Give them props?
          </p>
        </div>
      </div>

      {sent ? (
        <div
          className="mt-3 flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl text-sm font-semibold"
          style={{
            color: THEME.chrome.text,
            background: THEME.chrome.tint,
          }}
        >
          <Check size={16} />
          Props given
        </div>
      ) : (
        <div className="flex items-center gap-2 mt-3">
          <Button
            type="button"
            variant="primary"
            className="flex-1"
            loading={sending}
            leftIcon={<Flame className="size-4" aria-hidden="true" />}
            onClick={onSend}
          >
            {sending ? "Sending…" : "Give props"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={onDismiss}
          >
            Not now
          </Button>
        </div>
      )}
    </div>
  );
}
