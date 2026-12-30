import type { ReactNode } from "react";
import {
  Globe,
  MapPinOff,
  ShieldCheck,
  WifiOff,
  type LucideIcon,
} from "lucide-react";
import PostRouteMap from "@/components/social/PostRouteMap";
import RestrictedNotice from "@/components/social/RestrictedNotice";
import VerifyEmailNotice from "@/components/social/VerifyEmailNotice";
import AnswerRows, { type Answer } from "@/components/ui/AnswerRows";
import { Card } from "@/components/ui/Card";
import InlineNumerals from "@/components/ui/InlineNumerals";
import { CAPTION_MAX } from "@/lib/activityPost";
import type {
  ActivityPreview,
  PostRoute,
  ShareType,
} from "@/lib/shareComposer";
import { cn } from "@/lib/utils";
import { joinFacts } from "@/utils/formatters";

/** What the post keeps back of the route, true to the person's settings
 *  and to this run: a short one loses a tenth at each end, not 200 m. */
function routeLine(hidden: PostRoute["hidden"]): {
  icon: LucideIcon;
  text: string;
} {
  if (hidden === "all")
    return {
      icon: MapPinOff,
      text: "No map: your privacy settings couldn’t load",
    };
  const metres = Math.floor(hidden / 10) * 10;
  return metres > 0
    ? {
        icon: ShieldCheck,
        text: `Your first and last ${metres} m are hidden`,
      }
    : { icon: Globe, text: "Your whole route shows, start and finish too" };
}

function PostPreview({ preview }: { preview: ActivityPreview }) {
  const { route } = preview;
  const drawn = !!route && route.routePreview.length > 1;
  const line =
    route && (drawn || route.hidden === "all") && routeLine(route.hidden);
  return (
    <Card tone="flat" padded={false} className="overflow-hidden">
      {drawn && <PostRouteMap route={route} />}
      <div className="px-[14px] pb-3 pt-2.5">
        <p className="text-base font-bold leading-snug break-words">
          {preview.title}
        </p>
        {preview.meta.length > 0 && (
          <p className="text-sm text-muted-foreground">
            <InlineNumerals>{joinFacts(preview.meta)}</InlineNumerals>
          </p>
        )}
        {line && (
          <p className="mt-2 flex items-start gap-1.5 text-xs">
            {/* On the first line's middle, however large the text. */}
            <span className="flex h-[1lh] shrink-0 items-center">
              <line.icon
                aria-hidden="true"
                className={cn(
                  "size-[17px]",
                  line.icon === ShieldCheck
                    ? "text-success-strong"
                    : "text-muted-foreground"
                )}
              />
            </span>
            <span className="min-w-0">
              <InlineNumerals>{line.text}</InlineNumerals>
            </span>
          </p>
        )}
      </div>
    </Card>
  );
}

/**
 * What both share sheets hold (owner, 26 December 2026, DESIGN_DECISIONS
 * §14bc): the post as it will be seen, a note, and who sees it, one tap an
 * answer. The answers are drawn alike on purpose: this is a choice about
 * who sees someone's training, and a filled "Share to followers" pushed it.
 */
export default function ShareSheetBody({
  type,
  preview,
  caption,
  onCaption,
  profane,
  hold,
  offline,
  scope,
  answers,
  picked,
  done,
  onPick,
}: {
  type: ShareType;
  preview: ActivityPreview;
  caption: string;
  onCaption: (caption: string) => void;
  /** The note holds a word a post may not. */
  profane: boolean;
  /** Why nothing can be posted yet, said over the answers it holds. */
  hold:
    | { kind: "restricted" }
    | { kind: "verify"; recheck: () => Promise<boolean> }
    | null;
  /** What happens offline; null while online. */
  offline: string | null;
  /** The answer's reach: this session, or every one from now on. */
  scope?: ReactNode;
  answers: readonly Answer[];
  picked: string | null;
  done: boolean;
  onPick: (id: string) => void;
}) {
  return (
    <div className="min-h-0 space-y-3 overflow-y-auto px-[16px] pb-6 pt-1">
      <PostPreview preview={preview} />
      <div className="relative">
        <textarea
          value={caption}
          onChange={(e) => onCaption(e.target.value.slice(0, CAPTION_MAX))}
          placeholder={`Add a note about this ${type}`}
          rows={1}
          aria-label="Add a note (optional)"
          aria-invalid={profane}
          className="ds-input field-sizing-content max-h-[9rem] resize-none text-base"
        />
        {/* Only near the end of the room there is. */}
        {caption.length > CAPTION_MAX - 60 && (
          <span className="absolute bottom-1 right-3 text-caption font-mono text-muted-foreground">
            {caption.length}/{CAPTION_MAX}
          </span>
        )}
      </div>
      {profane && (
        <p
          role="alert"
          className="px-1 text-xs font-medium text-destructive-strong"
        >
          Remove objectionable language before sharing.
        </p>
      )}
      {scope}
      {hold?.kind === "restricted" && <RestrictedNotice />}
      {hold?.kind === "verify" && (
        <VerifyEmailNotice onRecheck={hold.recheck} />
      )}
      {offline && (
        <p className="flex items-start gap-2 px-1 text-sm">
          <span className="flex h-[1lh] shrink-0 items-center">
            <WifiOff
              aria-hidden="true"
              className="size-[18px] text-warning-strong"
            />
          </span>
          <span className="min-w-0">{offline}</span>
        </p>
      )}
      <AnswerRows
        label="Who can see it"
        answers={answers}
        picked={picked}
        done={done}
        onPick={onPick}
      />
    </div>
  );
}
