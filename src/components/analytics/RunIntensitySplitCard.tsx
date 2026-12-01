import type { IntensitySplit } from "@/lib/runIntensitySplit";

/**
 * The range's run minutes, easy and hard, as measured (`runIntensitySplit`):
 * a bar and the two figures, and how they were measured. No verdict, no
 * target share (owner, 28 November; the running handoff: never hard-code
 * 80/20). Drawn inside the Running page's section, under its divider.
 */
export default function RunIntensitySplitCard({
  split,
  rangeLabel,
}: {
  split: IntensitySplit;
  /** The range the minutes cover, as the page's other cards name it. */
  rangeLabel: string;
}) {
  const easyMinutes = Math.round(split.easySeconds / 60);
  const hardMinutes = Math.round(split.hardSeconds / 60);
  const total = split.easySeconds + split.hardSeconds;
  const easyShare = total > 0 ? (split.easySeconds / total) * 100 : 0;
  return (
    <section
      aria-label="Easy and hard minutes"
      className="border-t border-border pt-4 space-y-2"
    >
      <div className="flex items-center justify-between gap-2 text-sm">
        <h3 className="font-medium text-foreground">Easy and hard minutes</h3>
        <span className="text-xs text-muted-foreground">{rangeLabel}</span>
      </div>
      <div
        aria-hidden="true"
        className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full bg-primary" style={{ width: `${easyShare}%` }} />
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Easy <span className="font-mono tabular-nums">{easyMinutes}</span> min
        </span>
        <span>
          Hard <span className="font-mono tabular-nums">{hardMinutes}</span> min
        </span>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        Measured by heart rate, or by pace against your tempo pace.
        {split.unmeasuredRuns > 0 && (
          <>
            {" "}
            <span className="font-mono tabular-nums">
              {split.unmeasuredRuns}
            </span>{" "}
            {split.unmeasuredRuns === 1 ? "run" : "runs"} had neither.
          </>
        )}
      </p>
    </section>
  );
}
