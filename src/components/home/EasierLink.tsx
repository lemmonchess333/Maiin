import { SlidersHorizontal } from "lucide-react";
import { haptic } from "@/lib/haptic";

/**
 * "Go easier today", under the session's name on the morning after a missed
 * day (owner, 26 December 2026). It takes the place of the line that says
 * how the sets should go: someone coming back after a day off is offered a
 * smaller start before a harder one. The same easier session `ReadinessStrip`
 * offers on a Go easy day, so the hero never shows both.
 */
export default function EasierLink({
  summary,
  onEasier,
}: {
  /** What it changes, for a screen reader ("about 5 fewer sets"). */
  summary?: string;
  onEasier: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={summary ? `Go easier today · ${summary}` : "Go easier today"}
      onClick={() => {
        haptic("light");
        onEasier();
      }}
      className="pointer-events-auto -my-1.5 inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      <SlidersHorizontal className="size-4" aria-hidden="true" />
      <span className="underline underline-offset-4">Go easier today</span>
    </button>
  );
}
