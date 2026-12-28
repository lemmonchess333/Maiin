import { sparklineDomain } from "@/lib/sparklineDomain";
import { useChartEntrance } from "@/hooks/useChartEntrance";

/**
 * A small trend line with no axis: the SHAPE of a series, for a row that
 * already states its figure in words and numbers (DS3's Trends rows, the
 * overview's Performance card).
 *
 * Inline SVG rather than a Recharts chart. Each Recharts chart mounts a
 * ResizeObserver and a tab stop (`role="application"`, which then needs a
 * name); a row of five of them is five focusable regions announcing the
 * same thing the row's text already says. This is decoration, so it is
 * hidden from assistive technology and costs nothing to lay out.
 *
 * The band comes from `sparklineDomain`, so a flat series sits mid-height
 * instead of pinned to the top edge.
 *
 * Given an `entranceId`, the line draws in from the left once a visit, as
 * every chart's does (`useChartEntrance`); its end dot lands after.
 */
export default function Sparkline({
  values,
  color,
  width = 56,
  height = 20,
  fluid = false,
  endDot = false,
  target,
  entranceId,
  className,
}: {
  values: readonly number[];
  color: string;
  width?: number;
  height?: number;
  /** Fill the container's width, keeping the drawing's proportions. */
  fluid?: boolean;
  /** Mark the latest value, where the line ends. */
  endDot?: boolean;
  /** What the series is held to, drawn dashed across it. The band widens
   *  to hold it, so the gap between the two is the true one. */
  target?: number;
  /** The line's name on its page, for its entrance; without one it is
   *  drawn as it stands. */
  entranceId?: string;
  className?: string;
}) {
  const finite = values.filter((v) => Number.isFinite(v));
  const entrance = useChartEntrance<SVGSVGElement>(entranceId ?? "", {
    ready: entranceId !== undefined && finite.length >= 2,
  });
  // One point has no shape to draw.
  if (finite.length < 2) return null;
  const held = target !== undefined && Number.isFinite(target);
  const [lo, hi] = sparklineDomain(held ? [...finite, target] : finite);
  const span = hi - lo || 1;
  // Inset by the stroke's half-width (or the dot's radius) so nothing is
  // clipped at the edges.
  const inset = endDot ? 4 : 1.5;
  const step = (width - inset * 2) / (finite.length - 1);
  const xy = finite.map((v, i) => [
    inset + i * step,
    inset + (1 - (v - lo) / span) * (height - inset * 2),
  ]);
  const points = xy
    .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
    .join(" ");
  const [lastX, lastY] = xy[xy.length - 1];
  return (
    <svg
      ref={entrance}
      viewBox={`0 0 ${width} ${height}`}
      width={fluid ? "100%" : width}
      height={fluid ? undefined : height}
      aria-hidden="true"
      focusable="false"
      className={className}
    >
      {held && (
        <line
          x1={0}
          x2={width}
          y1={inset + (1 - (target - lo) / span) * (height - inset * 2)}
          y2={inset + (1 - (target - lo) / span) * (height - inset * 2)}
          stroke="hsl(var(--muted-foreground))"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
      )}
      <polyline
        data-chart-line=""
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {endDot && (
        <circle data-chart-dots="" cx={lastX} cy={lastY} r={3.5} fill={color} />
      )}
    </svg>
  );
}
