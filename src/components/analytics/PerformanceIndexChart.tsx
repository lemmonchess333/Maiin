// src/components/analytics/PerformanceIndexChart.tsx
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceArea,
  Line,
  Tooltip,
} from "recharts";
import { useRef, useState, type PointerEvent } from "react";
import type { PerformanceWeekDoc } from "@/lib/performanceTypes";
import { THEME, dataColour } from "@/lib/theme";
import { track as trackHistoryEvent } from "@/lib/historyAnalytics";
import {
  CHART_TOOLTIP_STYLE,
  CHART_TOOLTIP_SEPARATOR,
  CHART_GRID_PROPS,
  CHART_AXIS_TICK,
  CHART_TOP_ROOM,
  CHART_Y_AXIS_PROPS,
} from "./chartStyles";
import ChartAreaGradient from "./ChartAreaGradient";
import { formatDayMonthYear } from "@/utils/formatters";
import {
  averageCaption,
  averagePerformanceIndex,
  averageWeekCount,
  rollingAverageSeries,
} from "@/lib/performanceAverage";
import { formatBinLabel } from "@/lib/chartGranularity";
import { addLocalDays, parseLocalDate } from "@/lib/dateHelpers";
import { haptic } from "@/lib/haptic";

interface Props {
  weeks: PerformanceWeekDoc[];
}

const HAPTIC_COOLDOWN_MS = 60;
const PLOT_LEFT_PX = 32;
const PLOT_RIGHT_PX = 4;

/**
 * The bands, as y-ranges, read straight off `computeLoadBand`'s
 * thresholds. Written here as a table rather than re-derived so the
 * boundaries are legible beside the labels they carry; the cross-test
 * above keeps the two engines honest about the numbers themselves.
 */
const BANDS = [
  { label: "Deload", from: 0, to: 25, warn: false },
  { label: "Low", from: 25, to: 45, warn: false },
  { label: "Moderate", from: 45, to: 70, warn: false },
  { label: "High", from: 70, to: 85, warn: false },
  { label: "Overreach", from: 85, to: 100, warn: true },
] as const;

export default function PerformanceIndexChart({ weeks }: Props) {
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const lastIndexRef = useRef<number | null>(null);
  const lastHapticAtRef = useRef(0);

  const average = rollingAverageSeries(weeks);
  const data = weeks.map((d, i) => ({
    week: d.weekKey,
    pi: d.performanceIndex,
    liftLoad: d.breakdown.liftLoadScore,
    runLoad: d.breakdown.runLoadScore,
    recovery: d.breakdown.recoveryScore,
    avg: average[i],
  }));

  if (data.length === 0) return null;

  const avgValue = averagePerformanceIndex(weeks);
  const avgWeeks = averageWeekCount(weeks);
  const canScrub = data.length >= 2;
  const active =
    canScrub &&
    scrubIndex != null &&
    scrubIndex >= 0 &&
    scrubIndex < data.length
      ? data[scrubIndex]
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
    <div className="p-4 rounded-2xl bg-card surface-flat">
      <div className="flex items-center justify-between gap-2 mb-3">
        {/* One name for the 0–100 number on Progress: "your score" (App1
            Q10), in sentence case. */}
        <h3 className="text-base font-bold text-foreground">
          Your score by week
        </h3>
        {active ? (
          <span
            data-testid="pi-scrub-readout"
            className="text-xs font-semibold font-mono tabular-nums text-foreground"
          >
            {formatBinLabel(active.week, "daily")} · {active.pi}
          </span>
        ) : (
          <span className="text-xs font-mono tabular-nums text-muted-foreground">
            0–100 · {data.length} {data.length === 1 ? "score" : "scores"}
          </span>
        )}
      </div>

      <div
        data-testid="pi-scrub-surface"
        data-no-page-swipe=""
        className={
          canScrub
            ? "relative touch-pan-y select-none cursor-ew-resize"
            : "relative"
        }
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
        {active && (
          <div
            aria-hidden="true"
            data-testid="pi-scrub-breakdown"
            className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-center gap-3 rounded-lg bg-card/95 px-2.5 py-1 text-xs ring-1 ring-border elevated-shadow"
          >
            <span className="text-muted-foreground">
              Lift{" "}
              <span className="font-mono tabular-nums font-semibold text-foreground">
                {active.liftLoad}
              </span>
            </span>
            <span className="text-muted-foreground">
              Run{" "}
              <span className="font-mono tabular-nums font-semibold text-foreground">
                {active.runLoad}
              </span>
            </span>
            <span className="text-muted-foreground">
              Recovery{" "}
              <span className="font-mono tabular-nums font-semibold text-foreground">
                {active.recovery}
              </span>
            </span>
          </div>
        )}

        <ResponsiveContainer width="100%" height={180}>
          <AreaChart
            aria-label="Your score over recent weeks, 0 to 100"
            data={data}
            /* No NEGATIVE left margin. Pulling the plot 10px left reclaims
             gutter on a chart whose labels are short, and this one's are
             not: the domain is fixed [0, 100] and the caption above says
             so, so the top gridline must render three digits. 28px of
             axis minus 10px of margin left 18, and "100" clipped to "00"
             — the chart could not draw the number it advertises. */
            margin={{ top: CHART_TOP_ROOM, right: 4, bottom: 0, left: 0 }}
            /* Hist5f S1: tap-attempt telemetry on the PI chart.
             onClick on the AreaChart fires when a data-point's
             activeDot is tapped. activePayload[0].payload is the
             tapped week's full record; we only emit chart + binKey
             (the week). The score itself is health data and stays
             out of analytics, as do its sub-scores.
             Recharts' typed MouseHandlerDataParam omits the
             `activePayload` field that exists at runtime — narrow
             via a local cast. */
            onClick={(state) => {
              const s = state as {
                activePayload?: Array<{ payload?: { week: string } }>;
              };
              const payload = s.activePayload?.[0]?.payload;
              if (!payload) return;
              trackHistoryEvent("history_chart_tap_attempted", {
                chart: "pi",
                binKey: payload.week,
              });
            }}
          >
            <ChartAreaGradient id="pi-gradient" color={dataColour("lifting")} />

            <CartesianGrid {...CHART_GRID_PROPS} />

            {/* The bands, in the plot, where they belong.

              `computeLoadBand` is a pure function of the PI value —
              85 / 70 / 45 / 25, identical in `src/lib/performanceEngine`
              and `functions/lib/perfScoring`, pinned by
              `performanceEngineParity.cross.test.ts`. So a band IS a
              y-range on this axis, and the two dashed threshold lines
              this replaces were already drawing two of its four
              boundaries. Drawing all five as zones states the same fact
              once, positionally, and retires the five-item dot legend
              that existed to decode a colour the y-position had already
              given away.

              NOT five hues. `performanceColour.ts` locks PI to two —
              brand purple, amber when backing off — and a rainbow behind
              a purple line would invent a sixth vocabulary on a surface
              that has two. The lower four zones are one neutral at
              alternating weight so the strips separate; only Overreach
              carries a colour, because only Overreach is a caution. */}
            {BANDS.map((b, i) => (
              <ReferenceArea
                key={b.label}
                y1={b.from}
                y2={b.to}
                fill={b.warn ? THEME.amber : "hsl(var(--muted-foreground))"}
                fillOpacity={b.warn ? 0.12 : i % 2 === 0 ? 0.09 : 0.05}
                stroke="none"
                /* Pinned to the zone's own top edge, not floated in its
                 middle. Filmed at `insideRight` first and the reader it
                 was drawn for walked straight into it: this account sits
                 at PI 88-92, so "Overreach" printed across its own data
                 line. A label on a boundary reads as an annotation of
                 that boundary; one in the middle of a band reads as
                 something the series has to get around.

                 Full opacity at the micro step, in rem so it follows the
                 phone's text size: the band fills carry the "reference
                 scale, not series" weighting, and a faded word falls
                 below AA. */
                label={{
                  value: b.label,
                  position: "insideTopRight",
                  fill: "hsl(var(--muted-foreground))",
                  fontSize: "0.75rem",
                }}
              />
            ))}

            <XAxis
              dataKey="week"
              tick={CHART_AXIS_TICK}
              axisLine={false}
              tickLine={false}
              /* The shared formatter. Its NaN guard moved into
               `formatBinLabel` with the parsing, so an unparseable key
               still yields an empty tick rather than "NaN/NaN". */
              tickFormatter={(v: string | number) =>
                formatBinLabel(
                  typeof v === "string" ? v : String(v ?? ""),
                  "daily"
                )
              }
            />

            <YAxis
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              {...CHART_Y_AXIS_PROPS}
              /* 32, not the 28 of a chart labelling single digits: three
               digits need the room. */
              width={32}
            />

            <Tooltip
              contentStyle={CHART_TOOLTIP_STYLE}
              separator={CHART_TOOLTIP_SEPARATOR}
              labelFormatter={(label) => {
                const s =
                  typeof label === "string" ? label : String(label ?? "");
                const d = parseLocalDate(s);
                if (Number.isNaN(d.getTime())) return "";
                // Each score covers the seven days ENDING on its date.
                return `${formatDayMonthYear(addLocalDays(d, -6))} to ${formatDayMonthYear(d)}`;
              }}
              formatter={(value, name) => {
                const labels: Record<string, string> = {
                  pi: "Score",
                  liftLoad: "Lift load",
                  runLoad: "Run load",
                  recovery: "Recovery",
                  // It showed as a raw "avg": the dashed line's key.
                  avg: "Average",
                };

                const n = typeof name === "string" ? name : String(name ?? "");
                const v =
                  typeof value === "number" ? value : Number(value ?? 0);

                return [v, labels[n] || n] as [number, string];
              }}
            />

            <Area
              type="monotone"
              dataKey="pi"
              stroke={dataColour("lifting")}
              strokeWidth={2.5}
              fill="url(#pi-gradient)"
              /* Recharts sweeps an area in from the left on mount, over
               about a second and a half, driven by requestAnimationFrame
               — so it is not a CSS animation and Playwright's
               `animations: "disabled"` does not touch it. Adding the
               average line shifted this chart's render timing enough for
               a capture to land mid-sweep: the frame showed the fill
               ending at x=233 of a 357-wide plot, with a hard vertical
               edge, which measured as a real difference against the
               pre-change frame rather than as noise.

               Off, for two reasons beyond the rig. Nothing gates it on
               `prefers-reduced-motion` — `useReducedMotion` covers
               framer, and Recharts has never been wired to it — so the
               sweep plays for a reader who asked the OS for no motion.
               And the chart's content is a six-point trend that is
               readable the instant it paints; an entrance that hides the
               left half of it for a second buys nothing.

               That last reason still holds now that Progress's charts come
               in (owner, 29 November 2026, `useChartEntrance`): this chart
               opens in place under "Score details", on a tap made to read
               it, so it stays still, and the cards beside it with it. */
              isAnimationActive={false}
              /* One colour, because the zone behind the dot now says what
               band the week was in. The dot was painted from
               `resolveLoadBand`, which resolves to `computeLoadBand(pi)`
               — so its colour was a function of its own height, and the
               legend under the chart existed to translate a y-position
               back into the y-position. That redundancy is what went.

               Still a custom renderer rather than a `dot` object, for
               the card-coloured cutout ring: `THEME.surface` (#1A1A1F)
               as a fixed stroke drew a dark halo on the white light-mode
               card, and the ring is what keeps the dots legible where
               the line doubles back on itself. */
              dot={(props) => {
                const { cx, cy, payload } = props as {
                  cx: number;
                  cy: number;
                  payload: { week: string };
                };
                return (
                  <circle
                    key={payload.week}
                    cx={cx}
                    cy={cy}
                    r={3.5}
                    strokeWidth={1.5}
                    style={{
                      fill: dataColour("lifting"),
                      stroke: "hsl(var(--card))",
                    }}
                  />
                );
              }}
              activeDot={{
                r: 5,
                stroke: dataColour("lifting"),
                strokeWidth: 2,
              }}
            />

            {/* P2d pin 5 — "dashed muted-gray average line vs solid
              colored PI series". Specified in the lock, never built.
              After the Area so it draws over the fill rather than under
              it, and `connectNulls` so a week with no baseline behind it
              leaves a gap instead of a drop to zero. */}
            <Line
              type="monotone"
              dataKey="avg"
              stroke="hsl(var(--muted-foreground))"
              strokeWidth={1.5}
              strokeDasharray="4 4"
              dot={false}
              activeDot={false}
              connectNulls={false}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>

        {active && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-7 bottom-6 w-[1.5px] -translate-x-1/2 opacity-75"
            style={{
              left: `calc(${PLOT_LEFT_PX}px + (100% - ${PLOT_LEFT_PX + PLOT_RIGHT_PX}px) * ${scrubFraction})`,
              background: dataColour("lifting"),
            }}
          />
        )}
      </div>

      {/* The five-item legend is gone with the dot colours it decoded.
          What stands here instead is pin 6's tertiary caption — "average
          is context not headline" — naming the figure and, crucially,
          the number of weeks it actually covers. */}
      {avgValue !== null && (
        <p className="text-xs text-muted-foreground mt-2 text-center">
          {averageCaption(avgValue, avgWeeks)}
        </p>
      )}
    </div>
  );
}
