import { useMemo } from "react";
import SectionLabel from "@/components/ui/SectionLabel";
import { IconButton } from "@/components/ui/IconButton";
import { chartWaitLine } from "@/lib/historyReadings";
import UITooltip from "@/components/ui/Tooltip";

/* The metric's definition and the gaps legend, moved off the surface.
   The caveat that follows the chart stays visible — see the title row
   for why the two halves of that paragraph parted company. */
const CALORIE_BALANCE_EXPLAINER = `Estimated maintenance − logged food, with today excluded. A gap in the chart is a day with less than ${FOOD_DAY_KCAL} ${CALORIE_UNIT} logged, short of a day’s eating.`;
import { Info } from "lucide-react";
import type { Meal } from "@/hooks/useMeals";
import { useAuth } from "@/lib/auth";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { useMacroPalette } from "@/hooks/useMacroPalette";
import { format, subDays } from "date-fns";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  ReferenceLine,
  Cell,
  Tooltip,
} from "recharts";
import { calcDayBalance, getBalanceColor } from "@/utils/calorieBalance";
import { calculateTDEE, type ActivityLevel } from "@/lib/tdee";
import { profileAge } from "@/lib/age";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";
import { FOOD_DAY_KCAL, isFoodDay } from "@/lib/foodDay";
import {
  formatDayMonth,
  formatDayMonthYear,
  withSign,
} from "@/utils/formatters";
import { computeDataConfidence, T5_BARS_MIN_COUNT } from "@/lib/dataConfidence";
import { AnimatePresence, m } from "framer-motion";
import { EASE_OUT } from "@/lib/motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useChartEntrance } from "@/hooks/useChartEntrance";
import {
  CHART_AXIS_TICK,
  CHART_TOOLTIP_STYLE,
} from "@/components/analytics/chartStyles";

/** The chart's window. Today is excluded — it is still in progress, and a
 *  partial log would read as a deficit — so the denominator beneath the
 *  chart is the window minus that day. Both used to be written out as
 *  literals in four places (14, 13, "14 days", "/ 13"), which is one
 *  number displayed from somewhere other than where it is decided. */
const DEFAULT_WINDOW_DAYS = 14;

function resolveBalanceWindow(
  timeRange: string | undefined,
  meals: Meal[],
  today: string
): { windowDays: number; weekly: boolean; label: string } {
  switch (timeRange) {
    case "1W":
      return { windowDays: 7, weekly: false, label: "7 days" };
    case "1M":
      return { windowDays: 30, weekly: false, label: "30 days" };
    case "3M":
      return { windowDays: 91, weekly: true, label: "13 weeks" };
    case "6M":
      return { windowDays: 182, weekly: true, label: "26 weeks" };
    case "1Y":
      return { windowDays: 364, weekly: true, label: "1 year" };
    case "All": {
      const earliest = meals
        .map((m) => m.date)
        .filter((d) => typeof d === "string" && d < today)
        .sort()[0];
      if (!earliest) {
        return {
          windowDays: DEFAULT_WINDOW_DAYS,
          weekly: false,
          label: "All time",
        };
      }
      const span = Math.max(
        DEFAULT_WINDOW_DAYS,
        Math.min(
          364,
          Math.round(
            (new Date(today + "T12:00:00").getTime() -
              new Date(earliest + "T12:00:00").getTime()) /
              86_400_000
          ) + 1
        )
      );
      return { windowDays: span, weekly: span > 35, label: "All time" };
    }
    default:
      return {
        windowDays: DEFAULT_WINDOW_DAYS,
        weekly: false,
        label: `${DEFAULT_WINDOW_DAYS} days`,
      };
  }
}

export default function CalorieBalanceChart({
  meals,
  learnedMaintenance = null,
  timeRange,
}: {
  meals: Meal[];
  /** The maintenance the person's targets are learned from, when they are:
   *  the balance is then measured against the same number the targets use,
   *  not the formula's. */
  learnedMaintenance?: number | null;
  /** Optional Analytics time range pill. Omitted defaults to the 14-day view. */
  timeRange?: string;
}) {
  const { profile } = useAuth();
  const { text: macroText } = useMacroPalette();
  const maintenance =
    learnedMaintenance ??
    calculateTDEE(
      profile?.weightKg ?? 70,
      profile?.heightCm ?? 175,
      profileAge(profile) ?? 30,
      (profile?.activityLevel as ActivityLevel) ?? "moderate",
      "recomp",
      // None stored takes the midpoint (`tdee.ts`), never male.
      profile?.sex
    ).tdee;
  const today = useLocalDateKey();
  const {
    windowDays,
    weekly,
    label: windowLabel,
  } = useMemo(
    () => resolveBalanceWindow(timeRange, meals, today),
    [timeRange, meals, today]
  );
  const pastDays = windowDays - 1;

  const { dailyData, chartData } = useMemo(() => {
    const now = new Date(today + "T12:00:00");
    const consumedByDay = new Map<string, number>();
    for (const meal of meals) {
      consumedByDay.set(
        meal.date,
        (consumedByDay.get(meal.date) ?? 0) + (meal.totalCalories || 0)
      );
    }
    const daily = Array.from({ length: windowDays }, (_, i) => {
      const date = subDays(now, pastDays - i);
      const dateStr = format(date, "yyyy-MM-dd");
      const consumed = consumedByDay.get(dateStr) ?? 0;
      const point = calcDayBalance(
        dateStr,
        windowDays > 14 ? formatDayMonth(date) : format(date, "EEE"),
        consumed,
        maintenance
      );
      return {
        ...point,
        balance:
          isFoodDay(consumed) && dateStr !== today ? point.balance : null,
      };
    });
    if (!weekly) {
      return { dailyData: daily, chartData: daily };
    }
    const weeks: typeof daily = [];
    for (let i = 0; i < daily.length; i += 7) {
      const slice = daily.slice(i, i + 7);
      const logged = slice.filter((d) => d.balance !== null);
      const avgBalance =
        logged.length > 0
          ? Math.round(
              logged.reduce((s, d) => s + (d.balance ?? 0), 0) / logged.length
            )
          : null;
      const anchor = slice[0];
      const anchorDate = new Date(anchor.date + "T12:00:00");
      weeks.push({
        ...anchor,
        day: formatDayMonth(anchorDate),
        balance: avgBalance,
      });
    }
    return { dailyData: daily, chartData: weeks };
  }, [meals, maintenance, today, windowDays, pastDays, weekly]);

  const data = chartData;
  const loggedDays = dailyData.filter((day) => day.balance !== null);
  const loggedBars = chartData.filter((bar) => bar.balance !== null);
  const average = loggedDays.length
    ? Math.round(
        loggedDays.reduce((sum, day) => sum + (day.balance ?? 0), 0) /
          loggedDays.length
      )
    : null;

  const hasChart = computeDataConfidence({
    pointsInWindow: weekly ? loggedBars.length : loggedDays.length,
    pointsInPriorWindow: 0,
    windowDays,
  }).hasBars;
  const xAxisInterval =
    data.length > 20 ? Math.max(1, Math.floor(data.length / 6) - 1) : 1;
  const reduced = useReducedMotion();
  const fade = reduced ? 0 : 0.2;
  const entrance = useChartEntrance<HTMLDivElement>("calorie-balance", {
    ready: hasChart,
  });

  return (
    <div className="p-4 rounded-2xl bg-card space-y-3 surface-flat">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <SectionLabel>Calorie balance</SectionLabel>
          <UITooltip content={CALORIE_BALANCE_EXPLAINER}>
            <IconButton
              variant="ghost"
              aria-label="How calorie balance is measured"
              className="-my-2 size-[44px] text-muted-foreground hover:text-foreground"
              icon={<Info className="size-3.5" />}
            />
          </UITooltip>
        </div>
        <span className="text-xs text-muted-foreground">{windowLabel}</span>
      </div>
      {/* The plot area holds its height in both states, so the card does
          not jump when the third day lands and the capture rig does not
          film two different card sizes for the same surface. */}
      <div className="h-44">
        <AnimatePresence initial={false} mode="wait">
          {hasChart ? (
            <m.div
              ref={entrance}
              key="chart"
              className="h-full"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: fade, ease: EASE_OUT }}
            >
              <ResponsiveContainer width="100%" height={176}>
                <BarChart
                  aria-label="Calorie balance: estimated maintenance minus logged food, by day"
                  data={data}
                  margin={{ top: 5, right: 5, bottom: 5, left: 5 }}
                >
                  <XAxis
                    dataKey="day"
                    tick={CHART_AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    interval={xAxisInterval}
                  />
                  <YAxis
                    tick={CHART_AXIS_TICK}
                    axisLine={false}
                    tickLine={false}
                    width={35}
                    tickFormatter={(value) =>
                      Math.abs(value) >= 1000
                        ? `${(value / 1000).toFixed(1)}k`
                        : String(value)
                    }
                  />
                  <ReferenceLine y={0} stroke="hsl(var(--border))" />
                  <Tooltip
                    cursor={false}
                    content={(props) => {
                      if (!props.active || !props.payload?.length) return null;
                      const entry = props.payload[0];
                      if (entry.value == null) return null;
                      const value = Number(entry.value);
                      if (!Number.isFinite(value)) return null;
                      const point = entry.payload as { date: string };
                      const dateText = formatDayMonthYear(
                        new Date(point.date + "T12:00:00")
                      );
                      return (
                        <div style={CHART_TOOLTIP_STYLE}>
                          <p className="font-semibold">
                            {weekly ? `Week of ${dateText}` : dateText}
                          </p>
                          <p>
                            Estimated gap:{" "}
                            {withSign(value, formatCalories(Math.abs(value)))}{" "}
                            {CALORIE_UNIT}
                            {weekly ? "/day avg" : ""}
                          </p>
                          <p className="text-muted-foreground">
                            Based on logged food; entries may be incomplete.
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar
                    dataKey="balance"
                    radius={[3, 3, 3, 3]}
                    maxBarSize={14}
                    isAnimationActive={false}
                  >
                    {data.map((entry) => (
                      <Cell
                        key={entry.date}
                        fill={getBalanceColor(
                          entry.balance ?? 0,
                          profile?.program?.goal,
                          macroText.nutrition
                        )}
                        opacity={0.9}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </m.div>
          ) : (
            /* Hist5d pin 4's ghost preview, verbatim: a `bg-muted` block
               with the caveat below it. The pin names what it is NOT —
               no dashed border, no diagonal stripes, no opacity tricks —
               and records why: a desaturated or half-transparent chart
               fails `prefers-contrast: more` and
               `prefers-reduced-transparency: reduce`. A solid token block
               is the treatment that survives both, which is also why pin
               5's boxed-empty-state fallback for those queries needs no
               separate branch here: there is no decorative treatment to
               fall back FROM.

               Not an `EmptyState` hexagon. T5's own words are "omit when
               fewer, NO SUBSTITUTE" — the chart goes, and nothing takes
               its place in the plot area. The figures stay below, which
               is pin 3 ("raw numbers always shown — suppression only
               abstracts visual decorations"). */
            <m.div
              key="ghost"
              className="h-full flex flex-col"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: fade, ease: EASE_OUT }}
            >
              <div className="flex-1 rounded-xl bg-muted" aria-hidden="true" />
              {/* Pin 6: one muted line, at most 30 characters. Pin 7:
                  action framing, because a bar chart is gated on what the
                  user does rather than on time passing.

                  `suppressionCaveatCopy("bars")` is NOT called, and the
                  reason is worth stating: it returns the hard-coded "Log
                  first run", which is right for a running chart and
                  nonsense here — a run does not unblock calorie bars.
                  Cross-cut pin 5 puts per-surface wrappers at the surface,
                  so the line is written here and held to the same budget
                  by this card's own test. */}
              <p className="text-xs text-muted-foreground pt-2">
                {chartWaitLine(
                  weekly ? loggedBars.length : loggedDays.length,
                  T5_BARS_MIN_COUNT,
                  {
                    one: weekly ? "week" : "day",
                    many: weekly ? "weeks" : "days",
                  }
                )}
              </p>
            </m.div>
          )}
        </AnimatePresence>
      </div>
      <div className="flex items-center justify-around border-t border-border/30 pt-2">
        <div className="text-center">
          <p className="text-xs text-muted-foreground">
            Average logged-day gap
          </p>
          <p className="text-sm font-bold font-mono tabular-nums text-foreground">
            {average === null
              ? "Not enough data"
              : `${withSign(average, formatCalories(Math.abs(average)))} ${CALORIE_UNIT}`}
          </p>
        </div>
        <div className="text-center">
          <p className="text-xs text-muted-foreground">Past days logged</p>
          <p className="text-sm font-bold font-mono tabular-nums text-foreground">
            {loggedDays.length} / {pastDays}
          </p>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Partial logs can overstate a deficit, so this chart does not predict
        weight change or confirm progress toward your goal.
      </p>
    </div>
  );
}
