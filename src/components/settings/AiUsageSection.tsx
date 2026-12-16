import { Sparkles, ChevronRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Held } from "@/components/LoadingSkeleton";
import { useScanUsage } from "@/hooks/useScanUsage";
import { haptic } from "@/lib/haptic";
import { formatTimeOfDay } from "@/utils/formatters";

/**
 * F1b lock pin #6 — Settings page daily-usage pill.
 *
 * Shows the user's per-action AI scan counters (text_ai +
 * image_ai). Free users have no AI, so they see a line saying
 * it is part of Pro instead of counters; the row is tappable and
 * routes to /upgrade. Pro users see both counters with no upgrade CTA.
 *
 * The hook (`useScanUsage`) is the source of truth for the
 * limit + remaining values; the row only renders the display.
 * The server-side counter (`functions/lib/aiScanQuota.js`) is
 * authoritative for the actual gate — this pill is informational.
 *
 * Trial users (isInTrial=true) are treated as Pro by the hook so
 * they see the Pro view here as well — the trial experience
 * showcases the value Sub1a P1 set up for them.
 *
 * The counts are for the UTC day (src/lib/scanQuotaDay.ts), so the row
 * names the local time they start again rather than calling them
 * "today", which for most people they are not.
 */
export default function AiUsageSection() {
  const navigate = useNavigate();
  const textAi = useScanUsage("text_ai");
  const imageAi = useScanUsage("image_ai");

  // isUnlimited === Pro or trial. Hook handles the resolution; we
  // don't re-derive here so the trial bypass stays single-source.
  const isPro = textAi.isUnlimited;

  /* The plan, the limits and the reset time come from the profile, which
     is in hand before the page draws. Only the two counts wait on a read.
     So the row is drawn at once, at its own height, and a Pro row holds
     its counts' places until they arrive; a free row shows no count and
     waits on nothing. */
  const counting = textAi.loading || imageAi.loading;

  if (isPro) {
    return (
      <div
        className="w-full flex items-center gap-3 p-4 rounded-2xl bg-card surface-flat"
        role="group"
        aria-label="AI usage"
        aria-busy={counting || undefined}
      >
        <Sparkles className="size-5 text-primary" aria-hidden="true" />
        <div className="text-left">
          <p className="text-sm font-medium text-foreground">AI usage</p>
          {/* The figures take the numeral face; the words beside them
              keep the text face (numeralFaceWords.test.ts). */}
          <p className="text-xs text-muted-foreground">
            Text:{" "}
            <span className="font-mono tabular-nums">
              <Held on={counting}>{textAi.used}</Held> / {textAi.limit}
            </span>{" "}
            · Image:{" "}
            <span className="font-mono tabular-nums">
              <Held on={counting}>{imageAi.used}</Held> / {imageAi.limit}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            Resets at{" "}
            <span className="font-mono tabular-nums">
              {formatTimeOfDay(textAi.resetDate)}
            </span>
          </p>
        </div>
      </div>
    );
  }

  // Free user: no AI on the free plan, so there is no counter
  // to show. Whole row taps through to /upgrade — F1b lock pin #6 says
  // "tap → upgrade flow for free users".
  return (
    <button
      type="button"
      onClick={() => {
        haptic();
        navigate("/upgrade?from=settings");
      }}
      className="w-full flex items-center justify-between p-4 rounded-2xl bg-card surface-flat hover:bg-muted/30 motion-safe:transition-[transform,background-color] motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      aria-label="AI food logging is part of Pro. See Pro"
    >
      <div className="flex items-center gap-3">
        <Sparkles className="size-5 text-primary" aria-hidden="true" />
        <div className="text-left">
          <p className="text-sm font-medium text-foreground">AI food logging</p>
          <p className="text-xs text-muted-foreground">
            Logging a meal from a photo or a sentence is part of Pro
          </p>
        </div>
      </div>
      <ChevronRight
        className="size-4 text-muted-foreground"
        aria-hidden="true"
      />
    </button>
  );
}
