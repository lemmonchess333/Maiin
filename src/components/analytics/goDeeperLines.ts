/**
 * The four rows under Progress's story, each with one live line: the thing
 * on that page most worth opening it for. A row that said "Volume,
 * sessions, muscles" described the page to someone who has not seen it;
 * this says what it holds for this user this range. Pure, so every line and
 * its fallback are tested without mounting History. A page with nothing
 * true to say keeps its plain description.
 */
import type { GoDeeperRow } from "./AnalyticsGoDeeper";
import type { AnalyticsPage } from "./analyticsPages";
import type { TrendRow } from "./trendRows";
import { NEW_BEST_DAYS, type LiftProgressRow } from "@/lib/liftProgress";
import type { LiftsMoved } from "@/lib/progressStory";
import {
  runKindOf,
  type InsightRun,
  type PaceByKindRow,
} from "@/lib/runInsights";
import { runEvidenceDate } from "@/lib/runExecutionEvidence";
import { isPaceEligible, isVolumeEligible } from "@/lib/runStatsEligibility";
import { dataColour } from "@/lib/theme";
import { paceIn, paceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import { distanceLabel } from "@/lib/runLabels";
import { kgToLb, type BodyWeightUnit } from "@/lib/weightUnits";
import { formatDuration, keepTogether } from "@/utils/formatters";
import {
  RATE_WINDOW_DAYS,
  STEADY_RATE_KG,
  trendDirection,
} from "@/utils/weightTrend";

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** The Lifting row: the muscles on target over the lifts that moved, the
 *  new bests as its figure (the lifts going up when there are none), and
 *  the sets of each full week as its shape. */
export function liftingRow({
  progress,
  moved: { changes },
  countInSummary = false,
  musclesOnTarget,
  weeklySets,
}: {
  progress: readonly LiftProgressRow[];
  /** How the lifts moved, as the headline above the tile counts them. */
  moved: LiftsMoved;
  /** Do not list the same improvement count twice on the overview. */
  countInSummary?: boolean;
  /** "9 of 13 muscles on target", when there are weeks to judge. */
  musclesOnTarget: string | null;
  weeklySets: readonly number[];
}): GoDeeperRow | null {
  const bests = progress.filter((r) => r.newBest).length;
  const up = countInSummary
    ? 0
    : changes.filter((l) => l.direction === "up").length;
  const holding = progress.filter((r) => r.holding).length;
  const moved = [
    up > 0 && bests > 0 ? `${plural(up, "lift", "lifts")} up` : null,
    holding > 0 ? `${holding} holding` : null,
  ].filter(Boolean);
  const detail = musclesOnTarget ?? (moved.join(" · ") || null);
  const figure =
    bests > 0
      ? {
          value: String(bests),
          unit: bests === 1 ? "best" : "bests",
          // The PRs tab's window, said where the row has no room to show it.
          said: `${plural(bests, "new best", "new bests")} in the last ${NEW_BEST_DAYS} days`,
        }
      : up > 0
        ? { value: String(up), unit: up === 1 ? "lift up" : "lifts up" }
        : null;
  if (!detail && !figure) return null;
  return {
    detail,
    ...figure,
    series: weeklySets.length >= 3 ? weeklySets : undefined,
    color: dataColour("lifting"),
  };
}

export function runningLine({
  pace,
  longest,
  unit,
}: {
  pace: readonly PaceByKindRow[];
  longest: { distanceM: number } | null;
  unit: DistanceUnit;
}): string | null {
  const easy = pace.find((r) => r.kind === "easy");
  if (easy && easy.previousPaceSecPerKm !== null) {
    const diff = Math.round(
      paceIn(easy.paceSecPerKm, unit) - paceIn(easy.previousPaceSecPerKm, unit)
    );
    if (diff !== 0) {
      return `Easy pace ${keepTogether(
        `${Math.abs(diff)} s${paceUnitLabel(unit)}`
      )} ${diff < 0 ? "faster" : "slower"}`;
    }
  }
  return longest
    ? `Longest run ${keepTogether(distanceLabel(longest.distanceM, unit))}`
    : null;
}

export function bodyLine({
  kgPerWeek,
  unit,
  hideNumber,
}: {
  kgPerWeek: number | null;
  unit: BodyWeightUnit;
  hideNumber: boolean;
}): string | null {
  if (kgPerWeek === null) return null;
  if (hideNumber) {
    const change = (kgPerWeek * RATE_WINDOW_DAYS) / 7;
    const way = trendDirection(change, RATE_WINDOW_DAYS);
    return way === "flat" ? "Holding steady" : `Trending ${way}`;
  }
  if (Math.abs(kgPerWeek) < STEADY_RATE_KG) return "Holding steady";
  const direction = kgPerWeek < 0 ? "Down" : "Up";
  const v = Math.abs(unit === "kg" ? kgPerWeek : kgToLb(kgPerWeek));
  const unitText = unit === "st" ? "lb" : unit;
  return `${direction} ${keepTogether(`${v.toFixed(2)} ${unitText}`)} a week`;
}

export function foodLine({
  daysLogged,
  rangeDays,
}: {
  daysLogged: number;
  rangeDays: number;
}): string | null {
  if (daysLogged === 0) return null;
  return `Logged ${daysLogged} of ${rangeDays} days`;
}

/** Each easy run's pace, faster drawn higher, or each run's distance when
 *  the row's line is the longest run: the shape of what the row says. */
export function runningSeries({
  runs,
  sinceKey,
  easy,
}: {
  runs: readonly InsightRun[];
  sinceKey: string;
  easy: boolean;
}): number[] | undefined {
  const values = runs
    .filter((r) => runEvidenceDate(r) >= sinceKey)
    .filter((r) =>
      easy
        ? isPaceEligible(r) && runKindOf(r.activityType) === "easy"
        : isVolumeEligible(r)
    )
    .sort((a, b) => runEvidenceDate(a).localeCompare(runEvidenceDate(b)))
    .map((r) => (easy ? -r.avgPace : r.distance));
  return values.length >= 3 ? values : undefined;
}

/**
 * The four rows under Progress's story, each page once: its live line, the
 * figure it charts and its shape, in the page's own colour. A page with
 * nothing true to say yet is left out, and the row says what it holds.
 */
export function goDeeperRows({
  lifting,
  running,
  bodyLine: body,
  foodLine: food,
  trends,
}: {
  lifting: GoDeeperRow | null;
  running: {
    line: string | null;
    series?: readonly number[];
    /** When the longest run is featured above, the range's own totals. */
    activity?: { count: number; seconds: number; days: number };
  };
  bodyLine: string | null;
  foodLine: string | null;
  trends: readonly TrendRow[];
}): Partial<Record<AnalyticsPage, GoDeeperRow>> {
  const trend = (key: string) => trends.find((row) => row.key === key);
  const rows: Partial<Record<AnalyticsPage, GoDeeperRow>> = {};
  if (lifting) rows.lifting = lifting;
  const prediction = trend("prediction");
  if (prediction || running.line)
    rows.running = {
      detail: running.line ?? prediction?.label ?? "",
      ...(prediction && {
        value: prediction.value,
        unit: prediction.unit,
        said: `${prediction.label} ${prediction.value}`,
      }),
      series: running.series,
      color: dataColour("running"),
    };
  else if (running.activity && running.activity.count > 0) {
    const { count, days, seconds } = running.activity;
    const duration =
      Number.isFinite(seconds) && seconds > 0 ? formatDuration(seconds) : null;
    const parts = duration?.split(" ");
    rows.running = {
      detail: `${plural(count, "run", "runs")} in ${keepTogether(`${days} days`)}`,
      ...(parts?.length === 2
        ? { value: parts[0], unit: parts[1] }
        : duration
          ? { value: duration }
          : {}),
    };
  }
  const weight = trend("weight");
  if (weight)
    rows.body = {
      detail: weight.detail,
      value: weight.value,
      unit: weight.unit,
      series: weight.series,
      color: weight.color,
    };
  else if (body) rows.body = { detail: body };
  const calories = trend("calories");
  const protein = trend("protein");
  if (calories)
    rows.food = {
      detail: protein
        ? `${keepTogether(`${protein.value} g protein`)} a\u00A0day`
        : "Daily average",
      value: calories.value,
      unit: calories.unit,
      said: `${calories.value} ${calories.unit ?? ""} a day`,
      series: calories.series,
      color: calories.color,
    };
  else if (food) rows.food = { detail: food };
  return rows;
}
