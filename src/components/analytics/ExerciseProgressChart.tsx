import { ResponsiveContainer, LineChart, Line, XAxis, YAxis } from "recharts";
import { useMemo, useRef, type PointerEvent } from "react";
import {
  CHART_AXIS_TICK,
  CHART_TOP_ROOM,
  CHART_Y_AXIS_PROPS,
} from "./chartStyles";
import { formatDayMonth } from "@/utils/formatters";
import { formatBinLabel } from "@/lib/chartGranularity";
import { useChartEntrance } from "@/hooks/useChartEntrance";
import { haptic } from "@/lib/haptic";

export interface ExerciseProgressPoint {
  date: string;
  value: number;
  // Whether this session holds the all-time best for the active metric:
  // the one gold point on the line.
  isPR: boolean;
}

interface Props {
  data: ExerciseProgressPoint[];
  accent: string;
  metricLabel: string;
  unit: string;
  /** The session the page is showing, and a tap or a drag that picks
   *  another. It stays picked when the finger lifts: the page's figure and
   *  the way to that workout are the readout, so nothing is drawn over the
   *  line. */
  pickedIndex?: number;
  onPick?: (index: number) => void;
}

const HAPTIC_COOLDOWN_MS = 60;
const PLOT_LEFT_PX = 40;
const PLOT_RIGHT_PX = 12;

function formatValue(value: number, unit: string, spoken = false) {
  const number = value.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (unit === "s") {
    return spoken ? `${number} second${value === 1 ? "" : "s"}` : `${number} s`;
  }
  return `${number} ${unit === "reps" && value === 1 ? "rep" : unit}`;
}

// Custom dot factory: one larger gold point on the standing best, a small
// dot in the line's colour on the rest. Recharts passes cx/cy already adjusted to the chart
// coordinate system, so the drawing code here is geometry-only.
function dotRenderer(accent: string, pickedDate: string | undefined) {
  return (props: {
    cx?: number;
    cy?: number;
    payload?: { isPR?: boolean; date?: string };
  }) => {
    const { cx, cy, payload } = props;
    if (cx == null || cy == null) return <g />;
    if (payload?.date === pickedDate) {
      return (
        <circle
          cx={cx}
          cy={cy}
          r={6.5}
          fill="hsl(var(--background))"
          stroke={payload?.isPR ? "hsl(var(--achievement))" : accent}
          strokeWidth={3.5}
        />
      );
    }
    if (payload?.isPR) {
      // Gold means a best across Tropos (DS3). The ring is the page's own
      // colour, which lifts the point off the line it sits on.
      return (
        <circle
          cx={cx}
          cy={cy}
          r={5}
          fill="hsl(var(--achievement))"
          stroke="hsl(var(--background))"
          strokeWidth={1.5}
        />
      );
    }
    return <circle cx={cx} cy={cy} r={3} fill={accent} />;
  };
}

export default function ExerciseProgressChart({
  data,
  accent,
  metricLabel,
  unit,
  pickedIndex = data.length - 1,
  onPick,
}: Props) {
  /* One formatter for every date axis in the app. This copy was
     CORRECT — the "T12:00:00" suffix forced a local parse to match the
     local `getDate()` — but two of its four siblings were not, and four
     hand-rolled copies of the same three lines is how one of them
     drifts. `chartGranularityUsage.test.ts` bans new copies. */
  const tickFormatter = (v: string) => formatBinLabel(v, "daily");
  const pickedDate = data.length > 1 ? data[pickedIndex]?.date : undefined;
  const DotFn = useMemo(
    () => dotRenderer(accent, pickedDate),
    [accent, pickedDate]
  );
  /* The line draws from the first session to the last, then its dots
     land, once a visit; a metric or a range chosen afterwards redraws it
     where it stands. Recharts' own entrance stays off on the line
     (`isAnimationActive={false}`): it is a requestAnimationFrame loop. */
  const entrance = useChartEntrance<HTMLDivElement>("exercise-progress", {
    ready: data.length > 0,
  });

  const draggingRef = useRef(false);
  const lastIndexRef = useRef<number | null>(null);
  const lastHapticAtRef = useRef(0);

  if (data.length === 0) {
    return (
      <div className="h-[200px] flex items-center justify-center">
        <p className="text-sm text-muted-foreground">
          No sessions in this range
        </p>
      </div>
    );
  }

  // Screen-reader summary. Recharts renders raw SVG with no built-in
  // accessible name, so VoiceOver users hit a silent rectangle without
  // this. Includes session count, range, latest value, and the best
  // — enough to convey the trend without the visual.
  const best = data.find((d) => d.isPR);
  const firstDate = formatDayMonth(new Date(data[0].date + "T12:00:00"));
  const lastDate = formatDayMonth(
    new Date(data[data.length - 1].date + "T12:00:00")
  );
  const latestValue = formatValue(data[data.length - 1].value, unit, true);
  const ariaLabel = `Progression chart, ${metricLabel}. ${data.length} session${data.length === 1 ? "" : "s"} from ${firstDate} to ${lastDate}. Latest value: ${latestValue}.${best ? ` Best: ${formatValue(best.value, unit, true)}, on ${formatDayMonth(new Date(best.date + "T12:00:00"))}.` : ""}`;

  const canScrub = data.length >= 2;
  const active = canScrub ? (data[pickedIndex] ?? null) : null;
  const scrubFraction = active ? pickedIndex / (data.length - 1) : 0;

  const updateScrub = (e: PointerEvent<HTMLDivElement>) => {
    if (!canScrub) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const plotWidth = rect.width - PLOT_LEFT_PX - PLOT_RIGHT_PX;
    if (plotWidth <= 0) return;
    const fraction = Math.max(
      0,
      Math.min(1, (e.clientX - rect.left - PLOT_LEFT_PX) / plotWidth)
    );
    const nextIdx = Math.round(fraction * (data.length - 1));
    if (nextIdx === lastIndexRef.current) return;
    lastIndexRef.current = nextIdx;
    const now = Date.now();
    if (now - lastHapticAtRef.current >= HAPTIC_COOLDOWN_MS) {
      lastHapticAtRef.current = now;
      haptic("select");
    }
    onPick?.(nextIdx);
  };

  const endScrub = () => {
    draggingRef.current = false;
    lastIndexRef.current = null;
  };

  return (
    <div
      ref={entrance}
      data-testid="exercise-progress-scrub-surface"
      data-no-page-swipe=""
      className={
        canScrub
          ? "relative h-[200px] touch-pan-y select-none cursor-ew-resize"
          : "relative h-[200px]"
      }
      role="img"
      aria-label={ariaLabel}
      onPointerDown={
        canScrub
          ? (e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture?.(e.pointerId);
              updateScrub(e);
            }
          : undefined
      }
      onPointerMove={
        canScrub
          ? (e) => {
              if (!draggingRef.current) return;
              updateScrub(e);
            }
          : undefined
      }
      onPointerUp={canScrub ? endScrub : undefined}
      onPointerCancel={canScrub ? endScrub : undefined}
    >
      {active && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1 bottom-7 border-l border-dashed border-muted-foreground/70"
          style={{
            left: `calc(${PLOT_LEFT_PX}px + (100% - ${PLOT_LEFT_PX + PLOT_RIGHT_PX}px) * ${scrubFraction})`,
          }}
        />
      )}

      <ResponsiveContainer width="100%" height={200}>
        {/* `accessibilityLayer={false}`, because the wrapper above has
            already done this properly: it declares the graphic atomic
            with `role="img"` and gives it the full text alternative —
            session count, range, latest value, best.

            Recharts 3 defaults the layer to TRUE, which puts
            `tabIndex="0"` and `role="application"` on the <svg> INSIDE
            that `role="img"`. A focusable application region inside an
            element the author declared to be a single image is the same
            shape as a tab stop inside `aria-hidden`: the reader is
            invited into a subtree that is not supposed to be entered,
            and once there its own navigation keys stop working. The
            sentence above is the accessible version of this chart; a
            second, unnamed way in is not an improvement. */}
        <LineChart
          accessibilityLayer={false}
          data={data}
          margin={{ top: CHART_TOP_ROOM, right: 12, bottom: 5, left: 0 }}
        >
          <XAxis
            dataKey="date"
            tick={CHART_AXIS_TICK}
            tickFormatter={tickFormatter}
            axisLine={false}
            tickLine={false}
          />
          <YAxis {...CHART_Y_AXIS_PROPS} width={40} domain={["auto", "auto"]} />
          <Line
            type="monotone"
            dataKey="value"
            stroke={accent}
            strokeWidth={2.5}
            dot={DotFn}
            activeDot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
