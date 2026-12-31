import type { ReactNode } from "react";
import type { WarmupNeed } from "@/lib/adaptiveTdee";

/** The line under the bar: the one thing it is furthest from having, and
 *  never a count of it (Nutr2 Q2). */
const NEED_LINE: Record<WarmupNeed, string> = {
  firstWeighIn: "It starts with a weigh-in.",
  weighIns: "It needs more weigh-ins, a few a week.",
  food: "It needs food logged on more days.",
  // Said when the food logged comes to less than the body uses at rest.
  wholeDays:
    "Some days may be only part logged. Open a day’s Details to mark it as partial.",
  time: "Keep logging. It takes about two weeks.",
};

/**
 * Nutr2 / #981 — the "Learning your metabolism" warmup indicator.
 *
 * Tier-1 ambient/inline (NOT a popup or toast): a thin progress bar in its
 * own card at the foot of the page (`MetabolismCard`) while the adaptive-TDEE estimator collects
 * enough data. `fraction` is the gate-completeness (0..1) and only reaches 1
 * when the gate truly clears, so the bar can't promise an unlock it won't
 * honor. Under it, one line says what it is waiting for (`need`), with the
 * action beside it where there is one: at 0% with every meal logged, the bar
 * gave no hint that it was a weigh-in short. `stalled` (the user has fallen
 * behind the rolling window) says the gentle "keep logging" nudge instead.
 *
 * Purely presentational — all logic lives in `useAdaptiveTdee` + the pure
 * `adaptiveTdee`/`adaptiveTarget` helpers.
 */
export default function AdaptiveWarmupBar({
  fraction,
  stalled,
  need = null,
  action,
}: {
  /** 0..1 fill (already latched/clamped upstream). */
  fraction: number;
  /** True when progress has slipped behind the window. */
  stalled: boolean;
  /** What the estimate is furthest from having. */
  need?: WarmupNeed | null;
  /** The way to give it that, beside the line ("Weigh in"). */
  action?: ReactNode;
}) {
  const pct = Math.round(Math.max(0, Math.min(fraction, 1)) * 100);
  const line = stalled
    ? "Keep logging meals and weigh-ins to keep learning."
    : need && NEED_LINE[need];

  return (
    <div role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-foreground">
          Learning your metabolism
        </span>
        <span
          className="text-micro font-mono text-muted-foreground"
          aria-hidden="true"
        >
          {pct}%
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-track">
        <div
          className="h-full rounded-full bg-nutrition motion-safe:transition-[width] motion-safe:duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
      {line && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-3">
          <p className="min-w-[min(10em,100%)] flex-1 text-micro leading-snug text-muted-foreground">
            {line}
          </p>
          {action}
        </div>
      )}
    </div>
  );
}
