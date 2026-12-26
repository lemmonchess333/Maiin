import { Sparkles } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Held } from "@/components/LoadingSkeleton";
import { useScanUsage } from "@/hooks/useScanUsage";
import { SettingsGroup, SettingsRow } from "./SettingsList";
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
      <div role="group" aria-label="AI usage" aria-busy={counting || undefined}>
        <SettingsGroup>
          <SettingsRow
            icon={Sparkles}
            iconClassName="text-foreground"
            label="AI usage"
            description={
              <>
                <span data-ai-counts="" className="block">
                  AI reads:{" "}
                  <span className="font-figure tabular-nums">
                    <Held on={counting}>{used}</Held> / {limit}
                  </span>
                </span>
                <span className="block">
                  Resets at <span>{formatTimeOfDay(resetDate)}</span>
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
