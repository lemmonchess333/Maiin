import { Sparkles } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Held } from "@/components/LoadingSkeleton";
import { useScanUsage } from "@/hooks/useScanUsage";
import { SettingsGroup, SettingsRow } from "./SettingsList";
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
      <div role="group" aria-label="AI usage" aria-busy={counting || undefined}>
        <SettingsGroup>
          <SettingsRow
            icon={Sparkles}
            iconClassName="text-foreground"
            label="AI usage"
            description={
              <>
                <span data-ai-counts="" className="block">
                  Text:{" "}
                  <span className="font-figure tabular-nums">
                    <Held on={counting}>{textAi.used}</Held> / {textAi.limit}
                  </span>{" "}
                  · Image:{" "}
                  <span className="font-figure tabular-nums">
                    <Held on={counting}>{imageAi.used}</Held> / {imageAi.limit}
                  </span>
                </span>
                <span className="block">
                  Resets at <span>{formatTimeOfDay(textAi.resetDate)}</span>
                </span>
              </>
            }
          />
        </SettingsGroup>
      </div>
    );
  }

  // Free user: no AI on the free plan, so there is no counter
  // to show. Whole row taps through to /upgrade — F1b lock pin #6 says
  // "tap → upgrade flow for free users".
  return (
    <SettingsGroup>
      <SettingsRow
        icon={Sparkles}
        iconClassName="text-foreground"
        label="AI food logging"
        description="Logging a meal from a photo or a sentence is part of Pro"
        aria-label="AI food logging is part of Pro. See Pro"
        onClick={() => navigate("/upgrade?from=settings")}
      />
    </SettingsGroup>
  );
}
