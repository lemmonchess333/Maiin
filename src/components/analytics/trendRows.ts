/**
 * The overview's Trends rows, built from data the page already holds.
 * Pure, so each row's wording and its gates are tested without mounting
 * History. A row that has nothing true to say is left out rather than
 * shown with a dash.
 */
import type { AnalyticsPage } from "@/components/analytics/analyticsPages";
import type { WeightTrendPoint } from "@/hooks/useBodyweightTrend";
import { parseLocalDate } from "@/lib/dateHelpers";
import { finishTimeLabel } from "@/lib/runLabels";
import {
  formatBodyWeightDelta,
  formatStonePounds,
  formatWeightInUnit,
  type BodyWeightUnit,
} from "@/lib/weightUnits";
import { THEME, dataColour } from "@/lib/theme";
import { formatDayMonth, keepTogether } from "@/utils/formatters";
import { daysBetween, STEADY_KG, trendDirection } from "@/utils/weightTrend";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

export interface TrendRow {
  key: string;
  label: string;
  /** What the figure is, or how it moved: "Daily average · target 2,200". */
  detail: string;
  /** Empty when the figure is deliberately hidden (hide-the-number). */
  value: string;
  unit?: string;
  /** The shape over the range. Absent when too thin to draw honestly. */
  series?: readonly number[];
  color: string;
  /** The page the row opens. */
  page: AnalyticsPage;
}

/** How a race prediction's benchmark was set, as the row's second line. A
 *  derived one comes from an effort (Pgm8 R1). */
const PREDICTION_SOURCE: Record<string, string> = {
  derived: "From a race, time trial or tempo you ran",
  manual: "From a time you set",
  race: "From a race result",
  estimate: "Estimated",
};

export function weightRow({
  points,
  sinceKey,
  unit,
  hideNumber,
}: {
  points: readonly WeightTrendPoint[];
  /** The range's first day, "YYYY-MM-DD". */
  sinceKey: string;
  unit: BodyWeightUnit;
  /** #984: no weight figure anywhere, only which way it is going. */
  hideNumber: boolean;
}): TrendRow | null {
  // The weight chart's own floor for drawing a trend.
  if (points.length < 3) return null;
  const last = points[points.length - 1];
  const inRange = points.filter((p) => p.date >= sinceKey);
  const base = inRange.length >= 2 ? inRange[0] : null;

  let detail: string;
  if (!base) {
    // Nothing to compare inside the range: say when, not a change.
    detail = `Last weighed ${keepTogether(
      formatDayMonth(parseLocalDate(last.date))
    )}`;
  } else {
    const change = last.trend - base.trend;
    // The detail wraps under the label: each figure keeps its unit.
    const since = keepTogether(formatDayMonth(parseLocalDate(base.date)));
    const way = trendDirection(change, daysBetween(base.date, last.date));
    if (hideNumber ? way === "flat" : Math.abs(change) < STEADY_KG)
      detail = `Steady since ${since}`;
    else if (hideNumber) detail = `Trending ${way} since ${since}`;
    else if (unit === "st")
      detail = `${change < 0 ? "Down" : "Up"} ${keepTogether(
        formatBodyWeightDelta(change, "st", 1)
      )} since ${since}`;
    else
      detail = `${change < 0 ? "Down" : "Up"} ${keepTogether(
        `${formatWeightInUnit(Math.abs(change), unit)} ${unit}`
      )} since ${since}`;
  }

  return {
    key: "weight",
    label: "Body weight",
    detail,
    value: hideNumber
      ? ""
      : unit === "st"
        ? formatStonePounds(last.trend)
        : formatWeightInUnit(last.trend, unit),
    unit: hideNumber || unit === "st" ? undefined : unit,
    series: base ? inRange.map((p) => p.trend) : undefined,
    // Teal is the body's, as its row's icon is (§14ba).
    color: dataColour("teal"),
    page: "body",
  };
}

export function nutritionRows({
  daysLogged,
  avgCalories,
  avgProtein,
  caloriesSeries,
  proteinSeries,
  showSeries,
  targetCalories,
  targetProtein,
  proteinColor = THEME.macros.protein,
  caloriesColor = THEME.semantic.nutrition,
}: {
  daysLogged: number;
  avgCalories: number;
  avgProtein: number;
  caloriesSeries: readonly number[];
  proteinSeries: readonly number[];
  /** The page's own density gate for drawing an intake line. */
  showSeries: boolean;
  targetCalories: number;
  targetProtein: number;
  /** Protein's colour in the theme on screen (`useMacroPalette`): the
   *  same colour Progress › Food draws it in (DS10 call 3). */
  proteinColor?: string;
  /** Calories' sparkline colour in the theme on screen (`useMacroPalette`). */
  caloriesColor?: string;
}): TrendRow[] {
  if (daysLogged === 0) return [];
  const rows: TrendRow[] = [
    {
      key: "calories",
      label: "Calories",
      detail:
        targetCalories > 0
          ? `Daily average, ${keepTogether(
              `target ${formatCalories(targetCalories)}`
            )}`
          : "Daily average",
      value: formatCalories(avgCalories),
      unit: CALORIE_UNIT,
      series: showSeries ? caloriesSeries : undefined,
      color: caloriesColor,
      page: "food",
    },
  ];
  if (avgProtein > 0) {
    rows.push({
      key: "protein",
      label: "Protein",
      detail:
        targetProtein > 0
          ? `Daily average, ${keepTogether(
              `target ${Math.round(targetProtein)} g`
            )}`
          : "Daily average",
      value: String(Math.round(avgProtein)),
      unit: "g",
      series: showSeries ? proteinSeries : undefined,
      // Protein is protein's colour, as on its Food page (DS10 call 3).
      color: proteinColor,
      page: "food",
    });
  }
  return rows;
}

export function predictionRow({
  distance,
  seconds,
  source,
}: {
  /** The one shown here: the 10K, or a free account's 5K
   *  (`overviewPrediction`). */
  distance: "5k" | "10k";
  /** Its predicted time, or null with no benchmark to predict from. */
  seconds: number | null;
  source: string | null | undefined;
}): TrendRow | null {
  if (seconds === null || !(seconds > 0)) return null;
  const name = distance === "10k" ? "10K" : "5K";
  return {
    key: "prediction",
    label: `${name} prediction`,
    detail: (source && PREDICTION_SOURCE[source]) || "Estimated",
    value: finishTimeLabel(seconds),
    unit: name,
    color: dataColour("running"),
    page: "running",
  };
}
