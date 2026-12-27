import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

/**
 * One lap's pace against the run's average: a line down the middle for the
 * average, and a bar out from it, right for faster and left for slower.
 *
 * The bars started at zero until 24 December 2026, so 5:29 and 5:56 drew
 * 137px against 127px and every run's splits were a block of equal bars.
 */
export default function PaceBar({
  share,
  color,
  delayMs = 0,
  testId,
}: {
  /** From `paceBarShare`; null draws the line alone. */
  share: number | null;
  /** The route's shade for this lap; the plain coral without one. */
  color?: string;
  delayMs?: number;
  testId: string;
}) {
  const slower = share !== null && share < 0;
  return (
    <div className="relative h-full min-w-0 flex-1" aria-hidden="true">
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border" />
      {share !== null && (
        <span
          data-testid={testId}
          data-side={slower ? "slower" : "faster"}
          className={cn(
            "absolute top-1/2 block h-2 min-w-[4px] -translate-y-1/2 ds-split-bar-in",
            slower ? "right-1/2 rounded-l-full" : "left-1/2 rounded-r-full",
            color === undefined && "bg-running"
          )}
          style={
            {
              width: `${Math.abs(share) * 50}%`,
              "--bar-delay": `${delayMs}ms`,
              "--bar-origin": slower ? "right" : "left",
              background: color,
            } as CSSProperties
          }
        />
      )}
    </div>
  );
}
