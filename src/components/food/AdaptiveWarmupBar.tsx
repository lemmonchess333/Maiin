import { THEME } from "@/lib/theme";

/**
 * Nutr2 / #981 — the "Learning your metabolism" warmup indicator.
 *
 * Tier-1 ambient/inline (NOT a popup or toast): a thin progress bar that
 * annotates the calorie target while the adaptive-TDEE estimator collects
 * enough data. `fraction` is the gate-completeness (0..1) and only reaches 1
 * when the gate truly clears, so the bar can't promise an unlock it won't
 * honor. `stalled` (the user has fallen behind the rolling window) swaps the
 * sub-label for a gentle "keep logging" nudge.
 *
 * Purely presentational — all logic lives in `useAdaptiveTdee` + the pure
 * `adaptiveTdee`/`adaptiveTarget` helpers.
 */
export default function AdaptiveWarmupBar({
  fraction,
  stalled,
}: {
  /** 0..1 fill (already latched/clamped upstream). */
  fraction: number;
  /** True when progress has slipped behind the window. */
  stalled: boolean;
}) {
  const pct = Math.round(Math.max(0, Math.min(fraction, 1)) * 100);

  return (
    <div className="mt-2 mb-3" role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="text-micro font-medium text-muted-foreground">
          Learning your metabolism
        </span>
        <span
          className="text-caption font-mono tabular-nums text-muted-foreground"
          aria-hidden="true"
        >
          {pct}%
        </span>
      </div>
      <div
        className="h-1.5 rounded-full overflow-hidden"
        style={{ background: "hsl(var(--nutrition) / 0.12)" }}
      >
        <div
          className="h-full rounded-full motion-safe:transition-[width] motion-safe:duration-500"
          style={{ width: `${pct}%`, background: THEME.semantic.nutrition }}
        />
      </div>
      {stalled && (
        <p className="mt-1 text-micro leading-snug text-muted-foreground">
          Keep logging meals and weigh-ins to keep learning.
        </p>
      )}
    </div>
  );
}
