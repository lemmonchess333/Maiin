import { Sparkles, ChevronRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Held } from "@/components/LoadingSkeleton";
import { useScanUsage } from "@/hooks/useScanUsage";
import { haptic } from "@/lib/haptic";
import { formatTimeOfDay } from "@/utils/formatters";

/**
 * F1b lock pin #6 — Settings page daily-usage pill.
 *
 * Shows how many of the day's AI reads a Pro account has used: one count
 * for photos, labels and typed meals. Free users have no AI, so they see
 * a line saying it is part of Pro instead; the row is tappable and routes
 * to /upgrade. Pro users see the count with no upgrade CTA.
 *
 * The hook (`useScanUsage`) is the source of truth for the
 * limit and the count; the row only renders the display.
 * The server-side counter (`functions/lib/aiScanQuota.js`) is
 * authoritative for the actual gate — this pill is informational.
 *
 * Trial users (isInTrial=true) are treated as Pro by the hook so
 * they see the Pro view here as well — the trial experience
 * showcases the value Sub1a P1 set up for them.
 *
 * The count is for the UTC day (src/lib/scanQuotaDay.ts), so the row
 * names the local time it starts again.
 */
export default function AiUsageSection() {
  const navigate = useNavigate();
  /* The plan, the limit and the reset time come from the profile, which
     is in hand before the page draws. Only the count waits on a read. So
     the row is drawn at once, at its own height, and a Pro row holds its
     count's place until it arrives; a free row shows no count and waits
     on nothing. */
  const { isPro, used, limit, resetDate, loading: counting } = useScanUsage();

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
            AI reads:{" "}
            <span className="font-mono tabular-nums">
              <Held on={counting}>{used}</Held> / {limit}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            Resets at{" "}
            <span className="font-mono tabular-nums">
              {formatTimeOfDay(resetDate)}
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
