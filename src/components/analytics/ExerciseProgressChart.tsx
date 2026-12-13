import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
} from "recharts";
import { useMemo, useRef, useState, type PointerEvent } from "react";
import { CHART_TOOLTIP_STYLE, CHART_AXIS_TICK } from "./chartStyles";
import { formatDayMonth, formatDayMonthYear } from "@/utils/formatters";
import { formatBinLabel } from "@/lib/chartGranularity";
import { useChartEntrance } from "@/hooks/useChartEntrance";
import { haptic } from "@/lib/haptic";

export interface ExerciseProgressPoint {
  date: string;
  value: number;
  // Whether this session was a new all-time best for the active metric.
  // Drives a distinctive star-like dot so "here's where I PR'd" reads
  // from a glance — the pattern Hevy + Caliber use on their per-exercise
  // charts.
  isPR: boolean;
}

interface Props {
  data: ExerciseProgressPoint[];
  accent: string;
  metricLabel: string;
  unit: string;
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

// Custom dot factory: larger gold milestone marker for PR sessions, small dot
// for regular ones. Recharts passes cx/cy already adjusted to the chart
// coordinate system, so the drawing code here is geometry-only.
function dotRenderer(accent: string) {
  const nonPrFill = `${accent}CC`; // slight transparency on normal dots
  return (props: {
    cx?: number;
    cy?: number;
    payload?: { isPR?: boolean };
  }) => {
    const { cx, cy, payload } = props;
    if (cx == null || cy == null) return <g />;
    if (payload?.isPR) {
      // Gold milestone ring — gold means a new best across Tropos (DS3).
      return (
        <g>
          <circle
            cx={cx}
            cy={cy}
            r={6.5}
            fill="hsl(var(--achievement))"
            opacity={0.22}
          />
          <circle
            cx={cx}
            cy={cy}
            r={4}
            fill="hsl(var(--achievement))"
            stroke="hsl(var(--card))"
            strokeWidth={1.5}
          />
        </g>
      );
    }
    return <circle cx={cx} cy={cy} r={2.5} fill={nonPrFill} />;
  };
}

export default function ExerciseProgressChart({
  data,
  accent,
  metricLabel,
  unit,
}: Props) {
  /* One formatter for every date axis in the app. This copy was
     CORRECT — the "T12:00:00" suffix forced a local parse to match the
     local `getDate()` — but two of its four siblings were not, and four
     hand-rolled copies of the same three lines is how one of them
     drifts. `chartGranularityUsage.test.ts` bans new copies. */
  const tickFormatter = (v: string) => formatBinLabel(v, "daily");
  const DotFn = useMemo(() => dotRenderer(accent), [accent]);
  /* The line draws from the first session to the last, then its dots
     land, once a visit; a metric or a range chosen afterwards redraws it
     where it stands. Recharts' own entrance stays off on the line
     (`isAnimationActive={false}`): it is a requestAnimationFrame loop. */
  const entrance = useChartEntrance<HTMLDivElement>("exercise-progress", {
    ready: data.length > 0,
  });

  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const lastIndexRef = useRef<number | null>(null);
  const lastHapticAtRef = useRef(0);

  if (data.length === 0) {
    return (
      <div className="h-40 flex items-center justify-center">
        <p className="text-xs text-muted-foreground">
          No sessions in this range
        </p>
      </div>
    );
  }

  // Screen-reader summary. Recharts renders raw SVG with no built-in
  // accessible name, so VoiceOver users hit a silent rectangle without
  // this. Includes session count, range, latest value, and PR count
  // — enough to convey the trend without the visual.
  const prCount = data.filter((d) => d.isPR).length;
  const firstDate = formatDayMonth(new Date(data[0].date + "T12:00:00"));
  const lastDate = formatDayMonth(
    new Date(data[data.length - 1].date + "T12:00:00")
  );
  const latestValue = formatValue(data[data.length - 1].value, unit, true);
  const ariaLabel = `Progression chart, ${metricLabel}. ${data.length} session${data.length === 1 ? "" : "s"} from ${firstDate} to ${lastDate}. Latest value: ${latestValue}. ${prCount} new best${prCount === 1 ? "" : "s"}.`;

  const canScrub = data.length >= 2;
  const active =
    canScrub &&
    scrubIndex != null &&
    scrubIndex >= 0 &&
    scrubIndex < data.length
      ? data[scrubIndex]
      : null;
  const activeDelta =
    active && scrubIndex != null && scrubIndex > 0
      ? Math.round((active.value - data[0].value) * 100) / 100
      : null;
  const scrubFraction =
    active && scrubIndex != null && data.length > 1
      ? scrubIndex / (data.length - 1)
      : 0;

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
    setScrubIndex(nextIdx);
  };

  const clearScrub = () => {
    draggingRef.current = false;
    if (lastIndexRef.current === null && scrubIndex === null) return;
    lastIndexRef.current = null;
    setScrubIndex(null);
  };

  return (
    <div
      ref={entrance}
      data-testid="exercise-progress-scrub-surface"
      data-no-page-swipe=""
      className={
        canScrub
          ? "relative h-44 touch-pan-y select-none cursor-ew-resize"
          : "relative h-44"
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
      onPointerUp={canScrub ? clearScrub : undefined}
      onPointerCancel={canScrub ? clearScrub : undefined}
    >
      {/* Thumb-free pinned scrub readout at the top of the plot while dragging
          so fingers never obscure the session value, delta, or PR tag. */}
      {active && (
        <div
          aria-hidden="true"
          data-testid="exercise-scrub-readout"
          className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 rounded-lg bg-card/95 px-2.5 py-1 text-xs ring-1 ring-border shadow-sm"
        >
          <span className="truncate text-muted-foreground">
            {formatDayMonthYear(new Date(active.date + "T12:00:00"))}
          </span>
          <span className="flex items-center gap-1.5 shrink-0">
            <span
              className="font-mono tabular-nums font-semibold"
              style={{ color: accent }}
            >
              {formatValue(active.value, unit)}
            </span>
            {activeDelta !== null && activeDelta !== 0 && (
              <span className="font-mono tabular-nums text-muted-foreground">
                ({activeDelta > 0 ? "+" : "−"}
                {formatValue(Math.abs(activeDelta), unit)})
              </span>
            )}
            {active.isPR && (
              <span className="rounded-full bg-achievement/15 px-1.5 py-0.5 text-xs font-semibold text-achievement-strong">
                Best
              </span>
            )}
          </span>
        </div>
      )}

      <ResponsiveContainer width="100%" height={176}>
        {/* `accessibilityLayer={false}`, because the wrapper above has
            already done this properly: it declares the graphic atomic
            with `role="img"` and gives it the full text alternative —
            session count, range, latest value, PR count.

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
          margin={{ top: 10, right: 12, bottom: 5, left: 0 }}
        >
          <XAxis
            dataKey="date"
            tick={CHART_AXIS_TICK}
            tickFormatter={tickFormatter}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={CHART_AXIS_TICK}
            axisLine={false}
            tickLine={false}
            width={40}
            domain={["auto", "auto"]}
          />
          <Tooltip
            cursor={{ stroke: "hsl(var(--border))", strokeWidth: 1 }}
            content={(props) => {
              // Suppress floating Recharts tooltip while touch-scrubbing so
              // the pinned header readout stays clean and thumb-free.
              if (active || !props.active || !props.payload?.length)
                return null;
              const point = props.payload[0].payload as ExerciseProgressPoint;
              const label = formatDayMonthYear(
                new Date(point.date + "T12:00:00")
              );
              // Container style comes from the shared token so this
              // chart's tooltip matches the other analytics charts — it
              // had drifted into a fourth bespoke treatment (bordered,
              // shadowed, different padding).
              return (
                <div style={CHART_TOOLTIP_STYLE}>
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>
                    {label}
                  </div>
                  <div
                    className="font-mono tabular-nums"
                    style={{ color: accent }}
                  >
                    {formatValue(point.value, unit)}
                    {point.isPR && (
                      <span
                        style={{
                          marginLeft: 6,
                          fontSize: "0.75rem",
                          fontWeight: 700,
                        }}
                      >
                        Best
                      </span>
                    )}
                  </div>
                </div>
              );
            }}
          />
          <Line
            type="monotone"
            dataKey="value"
            stroke={accent}
            strokeWidth={2}
            dot={DotFn}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>

      {active && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-7 bottom-7 w-[1.5px] -translate-x-1/2 opacity-75"
          style={{
            left: `calc(${PLOT_LEFT_PX}px + (100% - ${PLOT_LEFT_PX + PLOT_RIGHT_PX}px) * ${scrubFraction})`,
            background: accent,
          }}
        />
      )}
    </div>
  );
}
