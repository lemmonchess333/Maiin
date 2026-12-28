import { useId } from "react";
import Card from "@/components/ui/Card";
import { useCalorieRingMode } from "@/hooks/useCalorieRingMode";
import {
  ringFill,
  WHEEL_SIZE,
  WHEEL_START_DEG,
  WHEEL_SWEEP_FRACTION,
} from "@/lib/calorieRingFill";
import {
  portionAfter,
  portionLeftText,
  type DayBudget,
  type PortionFigures,
} from "@/lib/portionLeft";
import { cn } from "@/lib/utils";

/* The Food page's wheel on a 160 box, with a heavier stroke: at 76px its
   own 10 came out under 5, and the stripes ran together. */
const STROKE = 16;
const CENTRE = WHEEL_SIZE / 2;
const RADIUS = CENTRE - STROKE / 2;
const ROUND = 2 * Math.PI * RADIUS;
const ARC = ROUND * WHEEL_SWEEP_FRACTION;

/** One length of the arc, from a share of it to another. */
function Arc({
  from = 0,
  to,
  stroke,
  className,
}: {
  from?: number;
  to: number;
  stroke: string;
  className?: string;
}) {
  return (
    <circle
      cx={CENTRE}
      cy={CENTRE}
      r={RADIUS}
      fill="none"
      style={{ stroke }}
      strokeWidth={STROKE}
      strokeLinecap="round"
      strokeDasharray={`${ARC * (to - from)} ${ROUND + STROKE}`}
      strokeDashoffset={-ARC * from}
      className={className}
    />
  );
}

/**
 * What the day comes to with this portion (owner, 26 December 2026,
 * DESIGN_DECISIONS §14bd): the Food page's wheel, small, with what is
 * logged solid and the portion striped after it, and the same said in
 * words. It moves as the amount does. The stripes tell the two apart for
 * someone who cannot tell a lighter orange from a darker one.
 *
 * It was one line of words. The search result's, the barcode and photo
 * result's, the Log again portion's and the edit sheet's share it, and it
 * reads the wheel's left/logged view from the store the wheel writes. Over
 * the target the stripes stop at the end of the arc and the words say how
 * far over. Nothing renders without a day to count against.
 */
export default function AfterLogging({
  day,
  portion,
  editing = false,
  className,
}: {
  day?: DayBudget | null;
  portion: PortionFigures;
  /** The portion is an entry already in the diary. */
  editing?: boolean;
  className?: string;
}) {
  const mode = useCalorieRingMode();
  const stripes = `after${useId().replace(/\W/g, "")}`;
  const after = day ? portionAfter(day, portion, mode, !editing) : null;
  if (!day || !after) return null;
  const solid = ringFill(day.calories, day.calorieTarget);
  const total = ringFill(day.calories + portion.calories, day.calorieTarget);
  return (
    <Card
      size="compact"
      tone="flat"
      data-after-logging=""
      className={cn("@container", className)}
    >
      <p className="sr-only">{portionLeftText(day, portion, mode)}</p>
      <div
        aria-hidden="true"
        className="flex items-center gap-4 @max-[13em]:flex-col @max-[13em]:items-start @max-[13em]:gap-2"
      >
        <svg
          viewBox={`0 0 ${WHEEL_SIZE} ${WHEEL_SIZE}`}
          className="size-[76px] shrink-0"
        >
          <defs>
            {/* Slanted by the arc's own turn. */}
            <pattern
              id={stripes}
              width="11"
              height="11"
              patternUnits="userSpaceOnUse"
            >
              <rect width="6" height="11" className="fill-nutrition" />
            </pattern>
          </defs>
          <g transform={`rotate(${WHEEL_START_DEG} ${CENTRE} ${CENTRE})`}>
            <Arc to={1} stroke="hsl(var(--muted-foreground) / 0.2)" />
            {total > solid && (
              <Arc
                from={solid}
                to={total}
                stroke={`url(#${stripes})`}
                className="motion-safe:transition-[stroke-dasharray] duration-250 ease-out"
              />
            )}
            {solid > 0 && <Arc to={solid} stroke="hsl(var(--nutrition))" />}
          </g>
          {/* In the drawing's own units, so it stays inside the arc at any
              text size: the words beside it are the ones that grow. */}
          <text
            x={CENTRE}
            y={CENTRE}
            textAnchor="middle"
            dominantBaseline="central"
            fontSize={after.figure.length > 5 ? 28 : 35}
            className="fill-foreground font-figure font-bold tabular-nums"
          >
            {after.figure}
          </text>
        </svg>
        <span className="min-w-0 flex-1 text-left">
          <span className="block text-sm font-semibold text-foreground">
            {editing ? "After saving" : "After logging"}
          </span>
          <span className="block font-mono text-xs tabular-nums text-muted-foreground">
            {after.calories}
          </span>
          {after.protein && (
            <span className="block font-mono text-xs tabular-nums text-muted-foreground">
              {after.protein}
            </span>
          )}
        </span>
      </div>
    </Card>
  );
}
