import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Lock, X } from "lucide-react";
import IconButton from "@/components/ui/IconButton";
import { useProCtaLabel } from "@/hooks/useProCtaLabel";
import { haptic } from "@/lib/haptic";
import { track, type PaywallEventMetadata } from "@/lib/paywallAnalytics";
import { canSellInThisBuild } from "@/lib/purchaseProvider";
import { cn } from "@/lib/utils";

/**
 * One quiet line that says what is part of Pro here, with the way to it and
 * a dismissal: Food's photo logging (`FoodProHint`) and the Run page's live
 * race (`LiveGhostHint`). It takes nothing away and blocks nothing, so it
 * is small text and never a filled button.
 */
export default function ProHint({
  children,
  to,
  event,
  onDismiss,
  className,
}: {
  children: ReactNode;
  /** The offer, tagged with where it was opened from. */
  to: string;
  event: PaywallEventMetadata;
  onDismiss: () => void;
  className?: string;
}) {
  const navigate = useNavigate();
  const rawCtaLabel = useProCtaLabel();
  const ctaLabel = canSellInThisBuild() ? rawCtaLabel : "See Pro";
  return (
    <div
      role="note"
      className={cn(
        "flex flex-wrap items-center gap-x-1.5 px-1 text-micro text-muted-foreground",
        className
      )}
    >
      <Lock className="size-3 shrink-0" strokeWidth={2.5} aria-hidden="true" />
      {/* Wraps, and the offer and the close drop under it when 8em will
          not fit beside them: cut to one line at larger text it read "P",
          and on the smallest phone it vanished, leaving "Try Pro free"
          with nothing to say what for. */}
      <span className="min-w-[min(100%,8em)] flex-1">{children}</span>
      <div className="ml-auto flex items-center">
        <button
          type="button"
          onClick={() => {
            haptic();
            track("paywall_cta_clicked", event);
            navigate(to);
          }}
          className="min-h-11 px-1 font-semibold text-foreground active:scale-[0.97] transition-transform"
        >
          {ctaLabel}
        </button>
        <IconButton
          aria-label="Dismiss"
          onClick={() => {
            haptic("light");
            onDismiss();
          }}
          className="-mr-2"
          icon={<X className="size-3.5" />}
        />
      </div>
    </div>
  );
}
