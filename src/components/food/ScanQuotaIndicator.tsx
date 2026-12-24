import { formatTimeOfDay } from "@/utils/formatters";

interface ScanQuotaIndicatorProps {
  /** Reads a day on the account's plan. 0 = AI is not on this plan. */
  limit: number;
  remaining: number;
  loading: boolean;
  resetDate: Date;
}

/**
 * The day's AI reads, when they are nearly gone: one muted line under the
 * composer's field (wave2 B).
 *
 * Shown at the last read and once they are used, and not before: no
 * standing furniture while there is headroom. Only a Pro account can see
 * it, since only Pro has reads to run out of (a free account's limit is 0,
 * and the scanner's photo tabs carry that gate). So it is a statement with
 * no button: there is no plan with more to send anyone to. Until 23
 * December 2026 it was hidden from Pro and offered an upgrade, so nobody
 * saw it, and a Pro account reached the limit with no warning.
 *
 * The time is there because the count starts again at 00:00 UTC
 * (src/lib/scanQuotaDay.ts), which for most people is not their midnight.
 */
export default function ScanQuotaIndicator({
  limit,
  remaining,
  loading,
  resetDate,
}: ScanQuotaIndicatorProps) {
  if (loading || limit === 0 || remaining > 1) return null;
  const at = formatTimeOfDay(resetDate);
  return (
    <p className="mt-1.5 text-center text-micro text-muted-foreground">
      {remaining === 1
        ? `1 AI read left today · resets at ${at}`
        : `You’ve used today’s ${limit} AI reads · they come back at ${at}`}
    </p>
  );
}
