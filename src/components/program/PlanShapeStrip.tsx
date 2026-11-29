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
import type {
  PlanShape,
  PlanShapeOutline,
} from "@/features/program/planShapeLayout";
import PlanShapeBars from "./PlanShapeBars";
import { planShapeLinkLabel } from "./planShapeView";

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
  return (
    <Link
      to={to}
      state={state}
      aria-label={planShapeLinkLabel(outline)}
      data-testid="plan-shape-strip"
      className="-mx-1 block min-h-[44px] rounded-lg px-1 py-0.5 focus-visible:outline-2 focus-visible:outline-primary"
    >
      <PlanShapeBars outline={outline} shape={shape} height={48} />
    </Link>
  );
}
