import { formatDayMonth, formatDayMonthYear } from "@/utils/formatters";
import { useRef, useState } from "react";

import { BodyWeightIcon } from "@/components/icons/TroposIcons";
import EmptyState from "@/components/ui/EmptyState";
import { useAuth } from "@/lib/auth";
import { haptic } from "@/lib/haptic";
import {
  useBodyweightTrend,
  type WeightTrendPoint,
} from "@/hooks/useBodyweightTrend";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useChartEntrance } from "@/hooks/useChartEntrance";
import { userGoalWeightKg, projectGoalDate } from "@/utils/weightTrend";
import {
  formatBodyWeight,
  formatBodyWeightDelta,
  formatBodyWeightValue,
  formatWeightInUnit,
  kgToStone,
  resolveBodyWeightUnit,
  weightUnitLabel,
  type BodyWeightUnit,
} from "@/lib/weightUnits";
import {
  localDateString,
  parseLocalDate,
  rollingWindowStart,
} from "@/lib/dateHelpers";
import { formatBinLabel } from "@/lib/chartGranularity";
import {
  computeDataConfidence,
  T3_PROJECTION_MIN_POINTS,
} from "@/lib/dataConfidence";
import {
  CHART_AXIS_TICK,
  CHART_TOP_ROOM,
  CHART_Y_AXIS_PROPS,
  CHART_TOOLTIP_STYLE,
} from "@/components/analytics/chartStyles";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Scatter,
  XAxis,
  YAxis,
  ReferenceLine,
  Tooltip,
} from "recharts";

const WEIGHT_RANGE_DAYS: Record<string, number> = {
  "1W": 7,
  "1M": 30,
  "3M": 90,
  "6M": 180,
  "1Y": 365,
};

/** The gutter the axis's figures stand in. */
const AXIS_WIDTH = 36;

/** A weight at the size of what the page is about. Stone and pounds carry
 *  their own units. */
function BigWeight({ kg, unit }: { kg: number; unit: BodyWeightUnit }) {
  return (
    <p
      className="text-display font-extrabold font-figure text-foreground"
      data-testid="weight-figure"
    >
      {formatBodyWeightValue(kg, unit)}
      {unit !== "st" && (
        <>
          {" "}
          <span className="font-sans text-h3 font-medium text-muted-foreground">
            {weightUnitLabel(unit)}
          </span>
        </>
      )}
    </p>
  );
}

export function TrendWeight({
  timeRange,
  points: externalPoints,
}: {
  timeRange?: string;
  /** Pre-loaded trend points from History so Body avoids a duplicate fetch. */
  points?: WeightTrendPoint[];
} = {}) {
  const { profile } = useAuth();
  const todayKey = useLocalDateKey();
  /* One reading per day, invalid weights dropped, then the EMA — shared
     with the Analytics overview's Body weight row, so the row quotes the
     figure this chart draws. */
  const { points: fetchedPoints } = useBodyweightTrend(
    externalPoints === undefined
  );
  const data = externalPoints ?? fetchedPoints;
  const { chartData, fellBackToAll } = (() => {
    const days = timeRange ? WEIGHT_RANGE_DAYS[timeRange] : undefined;
    if (!days || data.length < 3) {
      return { chartData: data, fellBackToAll: false };
    }
    const cutoff = localDateString(
      rollingWindowStart(days, parseLocalDate(todayKey))
    );
    const windowed = data.filter((p) => p.date >= cutoff);
    if (windowed.length >= 3) {
      return { chartData: windowed, fellBackToAll: false };
    }
    return { chartData: data, fellBackToAll: true };
  })();
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const draggingRef = useRef(false);
  const lastScrubIdxRef = useRef<number | null>(null);
  const lastHapticAtRef = useRef(0);
  /* The weigh-ins land one after another, then the trend draws through
     them, once a visit. Recharts' own entrance stays off on both series
     (`isAnimationActive={false}`): it is a requestAnimationFrame loop. */
  const entrance = useChartEntrance<HTMLDivElement>("weight-trend", {
    ready: data.length >= 3,
  });

  const unit = resolveBodyWeightUnit(profile?.preferredWeightUnit);
  // #984 "Hide the number" anti-anxiety mode. When on, every raw
  // weight FIGURE is suppressed (header readouts, Y-axis ticks,
  // tooltip values) and replaced with qualitative direction/progress
  // copy — but the trend line, EMA, goal ReferenceLine and projection
  // still RENDER (the shape conveys direction without a number).
  const hideNumber = !!profile?.hideWeightNumber;
  const convertAxis = (v: number) => {
    if (!Number.isFinite(v)) return 0;
    if (unit === "st") return Number(kgToStone(v).toFixed(1));
    return Number(formatWeightInUnit(v, unit));
  };

  // Single or two entries: show calm factual summary instead of blank empty state
  if (data.length === 1 || data.length === 2) {
    const latest = data[data.length - 1];
    const d = parseLocalDate(latest.date);
    const delta = data.length === 2 ? data[1].actual - data[0].actual : null;
    return (
      <div className="space-y-1">
        {hideNumber ? (
          <p className="text-h2 font-extrabold text-foreground">
            {data.length === 1 ? "First weigh-in" : "2 weigh-ins logged"}
          </p>
        ) : (
          <BigWeight kg={latest.actual} unit={unit} />
        )}
        <p className="text-sm text-muted-foreground">
          {data.length === 1 && !hideNumber ? "First weigh-in, " : ""}
          {formatDayMonth(d)}
          {!hideNumber && delta !== null && Math.abs(delta) >= 0.05 && (
            <>
              {"\u00a0· "}
              {delta > 0 ? "+" : "−"}
              {formatBodyWeightDelta(Math.abs(delta), unit, 1)} since{" "}
              {formatDayMonth(parseLocalDate(data[0].date))}
            </>
          )}
        </p>
        <p className="text-sm text-muted-foreground">
          {data.length === 1
            ? "Two more weigh-ins draw your trend line."
            : "One more weigh-in draws your trend line."}
        </p>
      </div>
    );
  }

  /* Zero entries — what every new user sees. */
  if (data.length < 3) {
    return (
      <div className="p-4 rounded-2xl bg-card surface-flat">
        <EmptyState
          compact
          icon={BodyWeightIcon}
          headline="Weight trend"
          sub="Log 3+ weigh-ins and your trend line, average and goal projection appear here."
        />
      </div>
    );
  }

  const latestPoint = chartData[chartData.length - 1];
  const moreForDate = T3_PROJECTION_MIN_POINTS - data.length;
  const currentTrend = chartData[chartData.length - 1].trend;
  // The goal the user set, shared with the Weekly Review so the two show
  // the same one (weightTrend.userGoalWeightKg).
  const goalWeight = userGoalWeightKg(profile);

  const goalDisplay =
    goalWeight && Number.isFinite(goalWeight)
      ? formatBodyWeight(goalWeight, unit, { stripTrailingZero: true })
      : null;
  const goalDiff =
    goalWeight && Number.isFinite(currentTrend) && Number.isFinite(goalWeight)
      ? formatBodyWeightDelta(Math.abs(currentTrend - goalWeight), unit, 1)
      : null;

  // Span the dataset covers. Used both by the projection gate
  // below AND by the Hist5d T3 thin-data check (≥1M window AND
  // ≥5 points OR the projection lies — see hasEnoughForProjection).
  const firstDate = data.length > 0 ? new Date(data[0].date) : null;
  const lastDate =
    data.length > 0 ? new Date(data[data.length - 1].date) : null;
  const daysSpan =
    firstDate && lastDate
      ? (lastDate.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24)
      : 0;

  /* Hist5d pin 3 / PR 3 — T3 projection gate, via the unified
     `computeDataConfidence` util. Single source of truth for the
     threshold across every surface that could lie about thin data.
     Replaces the prior 14-day / 2-point threshold which let
     TrendWeight emit a goal projection ("goal by 24 Jul") fitted to
     3-4 noisy points across a short window. Confidence input here
     uses weight data points as the unit (per-metric correct unit
     pattern from Hist5d pin 2) — distinct from the sport-day or
     logged-day units used by Running/Lifting/Nutrition surfaces.
     Plain function call (not useMemo) because the early returns
     above would shift hook order. The util is O(1) pure — fine to
     recompute per render. */
  const dataConfidence = computeDataConfidence({
    pointsInWindow: data.length,
    pointsInPriorWindow: 0,
    windowDays: daysSpan,
  });
  const hasEnoughForProjection = dataConfidence.hasProjection;

  // Projected goal-reach date. Linear extrapolation from the current
  // trend slope — not a prediction engine, just a motivational
  // "at this rate, about X weeks away." Only shown when:
  //   1. hasEnoughForProjection (T3 gate above),
  //   2. The trend is moving in the direction of the goal, and
  //   3. The projected ETA is under ~2 years (otherwise it becomes
  //      demotivating noise — "your goal is 847 days away").
  // Rev1: extracted to weightTrend.projectGoalDate (same gates: T3
  // confidence, direction match, <=730-day ETA) so the Weekly Review
  // reuses this exact projection instead of re-deriving it.
  const projectedGoal = projectGoalDate({
    trendSeries: data,
    goalWeight,
    hasProjection: hasEnoughForProjection,
  });

  // #984 — qualitative header copy for the hidden-number path. Reads
  // the trend slope (start vs current smoothed value) and, when a
  // goal exists, whether that movement is toward or away from it.
  // Never reads a figure aloud.
  const hiddenHeadline = (() => {
    if (!hideNumber) return null;
    const slope = chartData[chartData.length - 1].trend - chartData[0].trend;
    const isFlat = Math.abs(slope) < 0.2;
    if (goalWeight && Number.isFinite(goalWeight)) {
      const remaining = goalWeight - currentTrend;
      if (isFlat) return "Holding steady";
      const towardGoal = remaining > 0 === slope > 0;
      return towardGoal
        ? "Trending toward your goal"
        : "Trending away from goal";
    }
    if (isFlat) return "Holding steady";
    return slope < 0 ? "Trending down" : "Trending up";
  })();

  const activePoint =
    scrubIndex !== null && scrubIndex >= 0 && scrubIndex < chartData.length
      ? chartData[scrubIndex]
      : null;

  const updateScrub = (clientX: number, rect: DOMRect) => {
    const plotLeft = hideNumber ? 8 : AXIS_WIDTH;
    const plotWidth = Math.max(1, rect.width - plotLeft - 6);
    const ratio = Math.min(
      1,
      Math.max(0, (clientX - rect.left - plotLeft) / plotWidth)
    );
    const idx = Math.round(ratio * (chartData.length - 1));
    if (idx === lastScrubIdxRef.current) return;
    lastScrubIdxRef.current = idx;
    const now = Date.now();
    if (now - lastHapticAtRef.current >= 40) {
      lastHapticAtRef.current = now;
      haptic("select");
    }
    setScrubIndex(idx);
  };

  return (
    /* On the page, not in a card: this is what Body is opened for, and its
       one large figure. It was 12px in a card's corner while the page's
       largest number was the week's change. */
    <div className="space-y-4">
      <div className="space-y-1">
        {hideNumber ? (
          <p className="text-h2 font-extrabold text-foreground">
            {hiddenHeadline}
          </p>
        ) : (
          <BigWeight kg={(activePoint ?? latestPoint).trend} unit={unit} />
        )}
        <p className="text-sm text-muted-foreground" data-testid="weight-line">
          {activePoint ? (
            <>
              {hideNumber ? "" : "Trend weight, "}
              {formatBinLabel(activePoint.date, "daily")}
            </>
          ) : hideNumber ? (
            projectedGoal && (
              <>
                At this rate, goal by{" "}
                <span className="font-semibold text-foreground">
                  {projectedGoal.date}
                </span>
              </>
            )
          ) : (
            <>
              Trend weight.
              {goalDiff != null && (
                <>
                  {" "}
                  <span className="font-semibold text-foreground">
                    {goalDiff} to go
                  </span>
                  {projectedGoal &&
                    `, about ${projectedGoal.date} at this rate`}
                </>
              )}
            </>
          )}
        </p>
        {/* A goal with no date yet says why (Hist5d pin 3): the weigh-ins
            do not hold up a projection. Silent with no goal set. */}
        {!projectedGoal &&
          !activePoint &&
          goalWeight &&
          Number.isFinite(goalWeight) &&
          !hasEnoughForProjection && (
            <p className="text-sm text-muted-foreground">
              {moreForDate > 0
                ? `${moreForDate} more ${moreForDate === 1 ? "weigh-in" : "weigh-ins"} for a goal date`
                : "A month of weigh-ins for a goal date"}
            </p>
          )}
        {fellBackToAll && (
          <p className="text-xs text-muted-foreground">
            Showing all weigh-ins (&lt;3 in range)
          </p>
        )}
      </div>

      <div
        ref={entrance}
        data-no-page-swipe=""
        className="h-48 touch-pan-y select-none"
        onPointerDown={(e) => {
          draggingRef.current = true;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          updateScrub(e.clientX, e.currentTarget.getBoundingClientRect());
        }}
        onPointerMove={(e) => {
          if (!draggingRef.current) return;
          updateScrub(e.clientX, e.currentTarget.getBoundingClientRect());
        }}
        onPointerUp={() => {
          draggingRef.current = false;
          lastScrubIdxRef.current = null;
          setScrubIndex(null);
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
          lastScrubIdxRef.current = null;
          setScrubIndex(null);
        }}
      >
        <ResponsiveContainer width="100%" height={192}>
          <ComposedChart
            /* Static, and deliberately carries no figure: the
               hide-the-number mode suppresses every weight VALUE on this
               card, and a label naming one would leak it straight back
               out through the screen reader. */
            aria-label="Weight trend over time"
            data={chartData}
            margin={{ top: CHART_TOP_ROOM, right: 6, bottom: 5, left: 0 }}
          >
            <XAxis
              dataKey="date"
              allowDuplicatedCategory={false}
              tick={CHART_AXIS_TICK}
              /* Same UTC/local mix as the running chart had: `date` is
                 a "YYYY-MM-DD" log key, `new Date(key)` is UTC midnight,
                 `getDate()` is local. Every point west of UTC was
                 labelled a day early. */
              tickFormatter={(v) => formatBinLabel(String(v), "daily")}
              axisLine={false}
              tickLine={false}
            />
            {/* #984 — when hiding the number, suppress the Y-axis tick
                figures (the line shape still conveys direction) and the
                column they stood in. */}
            <YAxis
              domain={["auto", "auto"]}
              {...CHART_Y_AXIS_PROPS}
              tick={hideNumber ? false : CHART_AXIS_TICK}
              width={hideNumber ? 8 : AXIS_WIDTH}
              tickFormatter={hideNumber ? () => "" : (v) => `${convertAxis(v)}`}
            />
            {/* Custom tooltip content — Recharts' Scatter inside ComposedChart
                emits extra payload entries (including the date string as a value,
                which convert() turns into "0 kg"). Filtering to only actual/trend
                entries with valid positive values eliminates the phantom row. */}
            <Tooltip
              cursor={{ stroke: "hsl(var(--border))", strokeWidth: 1 }}
              offset={30}
              position={{ y: 0 }}
              allowEscapeViewBox={{ x: false, y: false }}
              wrapperStyle={{ outline: "none", zIndex: 10 }}
              content={(props) => {
                if (
                  scrubIndex !== null ||
                  !props.active ||
                  !props.payload?.length
                )
                  return null;

                const relevant = props.payload.filter(
                  (entry) =>
                    (entry.dataKey === "actual" || entry.dataKey === "trend") &&
                    Number.isFinite(Number(entry.value)) &&
                    Number(entry.value) > 0
                );
                if (relevant.length === 0) return null;

                const label = props.label
                  ? formatDayMonthYear(parseLocalDate(String(props.label)))
                  : "";

                return (
                  <div style={CHART_TOOLTIP_STYLE}>
                    <div
                      style={{
                        fontWeight: 600,
                        marginBottom: hideNumber ? 0 : 4,
                      }}
                    >
                      {label}
                    </div>
                    {/* #984 — hidden mode shows the date only, never
                        the weight figures. */}
                    {!hideNumber &&
                      relevant.map((entry, i) => (
                        <div
                          key={i}
                          style={{
                            fontWeight: entry.dataKey === "trend" ? 600 : 400,
                          }}
                        >
                          {entry.dataKey === "trend" ? "Trend" : "Actual"}:{" "}
                          {formatBodyWeight(Number(entry.value), unit)}
                        </div>
                      ))}
                  </div>
                );
              }}
            />

            {goalDisplay != null && (
              <ReferenceLine
                y={goalWeight!}
                /* The goal is usually outside the weights logged so far
                   (that is what makes it a goal), and an "auto" domain
                   drawn from the data alone left the line off the chart. */
                ifOverflow="extendDomain"
                stroke="hsl(var(--muted-foreground))"
                strokeDasharray="4 4"
                label={{
                  // #984 — keep the goal LINE (motivational shape) but
                  // drop the figure from its label when hidden.
                  value: hideNumber ? "Goal" : `Goal: ${goalDisplay}`,
                  /* Above its line at the left. To someone losing weight
                     the goal is the bottom of the axis, and under the
                     line it printed across the dates. */
                  position: "insideBottomLeft",
                  offset: 6,
                  fontSize: "0.75rem",
                  fill: "hsl(var(--muted-foreground))",
                }}
              />
            )}

            <Scatter
              dataKey="actual"
              fill="hsl(var(--muted-foreground))"
              /* Each is a weigh-in, so in light it holds 3:1 on the page's
                 grey as well as on a card; at 45% it was 1.9:1. */
              className="opacity-80 dark:opacity-45"
              r={3}
              isAnimationActive={false}
            />
            <Line
              dataKey="trend"
              stroke="hsl(var(--foreground))"
              strokeWidth={2}
              /* The line ends in a dot: the figure above is this point. */
              dot={({ cx, cy, index }) =>
                index === chartData.length - 1 ? (
                  <circle
                    key="now"
                    cx={cx}
                    cy={cy}
                    r={4.5}
                    fill="hsl(var(--foreground))"
                  />
                ) : (
                  <g key={index} />
                )
              }
              type="monotone"
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
