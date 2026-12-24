/**
 * Train's picture of the plan (owner, 29 November 2026): the plan's weeks
 * as small bars under the header line, this week dotted and race week
 * flagged, opening Your plan. It sits in the header, under the line that
 * names the week, and stays quiet beside the session hero below it (§14m,
 * one hero): no card, 40 px of bars, the colour the data’s own.
 *
 * Nothing shows where the plan has no shape to draw (`planShapeOutline`
 * is null: a new lifter on their own, a free runner with no lifts, a race
 * already run). While the weeks are worked out the strip holds its place
 * with each week's track, and the bars rise into it.
 */
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import type {
  PlanShape,
  PlanShapeOutline,
} from "@/features/program/planShapeLayout";
import { dataColour } from "@/lib/theme";
import { formatDuration } from "@/utils/formatters";
import PlanShapeBars from "./PlanShapeBars";
import { planShapeCount, planShapeLinkLabel } from "./planShapeView";

export default function PlanShapeStrip({
  outline,
  shape,
  to,
  state,
}: {
  outline: PlanShapeOutline;
  shape: PlanShape | null;
  /** Your plan, and the state its Back reads (`returnTo`). */
  to: string;
  state?: unknown;
}) {
  const nowWeek =
    shape && outline.now !== null ? (shape.weeks[outline.now] ?? null) : null;
  const hasLifts = Boolean(shape?.weeks.some((w) => w.liftMinutes > 0));
  const hasRuns = Boolean(shape?.weeks.some((w) => w.runMinutes > 0));
  const totalMinutes = nowWeek ? nowWeek.liftMinutes + nowWeek.runMinutes : 0;
  const dotStyle =
    hasLifts && hasRuns
      ? {
          backgroundImage: `conic-gradient(${dataColour("lifting")} 0deg 180deg, ${dataColour("running")} 180deg 360deg)`,
        }
      : undefined;

  return (
    <Link
      to={to}
      state={state}
      aria-label={planShapeLinkLabel(outline)}
      data-testid="plan-shape-strip"
      className="block min-h-[44px] rounded-xl border border-border/50 bg-card p-3 space-y-2 surface-flat transition-colors active:bg-muted/60 focus-visible:outline-2 focus-visible:outline-primary"
    >
      <div
        aria-hidden="true"
        className="flex items-center justify-between gap-2 text-xs"
      >
        <span className="flex min-w-0 items-center gap-1.5 font-semibold text-foreground">
          <span
            className={
              hasLifts && hasRuns
                ? "size-2 shrink-0 rounded-full"
                : hasRuns
                  ? "size-2 shrink-0 rounded-full bg-running"
                  : "size-2 shrink-0 rounded-full bg-lifting"
            }
            style={dotStyle}
          />
          <span className="truncate">{planShapeCount(outline)}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 font-mono tabular-nums text-muted-foreground">
          {totalMinutes > 0 && <span>{formatDuration(totalMinutes * 60)}</span>}
          <ChevronRight className="size-3.5" />
        </span>
      </div>
      <PlanShapeBars outline={outline} shape={shape} height={48} />
    </Link>
  );
}
