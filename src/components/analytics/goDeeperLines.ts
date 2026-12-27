/**
 * The overview's "Go deeper" tiles, each with one live line: the thing on
 * that page most worth opening it for. A tile that said "Volume, sessions,
 * muscles" described the page to someone who has not seen it; this says
 * what it holds for this user this range. Pure, so every line and its
 * fallback are tested without mounting History. A page with nothing true
 * to say keeps its plain description.
 */
import type { GoDeeperRow } from "./AnalyticsGoDeeper";
import type { AnalyticsPage } from "./analyticsPages";
import type { TrendRow } from "./trendRows";
import { NEW_BEST_DAYS, type LiftProgressRow } from "@/lib/liftProgress";
import type { PaceByKindRow } from "@/lib/runInsights";
import { paceIn, paceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import { distanceLabel } from "@/lib/runLabels";
import { kgToLb, type BodyWeightUnit } from "@/lib/weightUnits";
import { keepTogether } from "@/utils/formatters";
import { STEADY_RATE_KG } from "@/utils/weightTrend";

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export function liftingLine(rows: readonly LiftProgressRow[]): string | null {
  const newBests = rows.filter((r) => r.newBest).length;
  if (newBests > 0)
    // The PRs tab's window, not the calendar week: on a Tuesday "this week"
    // claimed Saturday's bests.
    return `${plural(newBests, "new best", "new bests")} in the last ${keepTogether(`${NEW_BEST_DAYS} days`)}`;
  const up = rows.filter((r) => !r.holding && r.direction === "up").length;
  const holding = rows.filter((r) => r.holding).length;
  const parts = [
    up > 0 ? `${plural(up, "lift", "lifts")} up` : null,
    holding > 0 ? `${holding} holding` : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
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
  if (Math.abs(kgPerWeek) < STEADY_RATE_KG) return "Holding steady";
  const direction = kgPerWeek < 0 ? "Down" : "Up";
  if (hideNumber) return `Trending ${direction.toLowerCase()}`;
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

/** Only the lines there are; a missing page keeps its description. */
export function goDeeperLines(
  lines: Record<AnalyticsPage, string | null>
): Partial<Record<AnalyticsPage, string>> {
  const out: Partial<Record<AnalyticsPage, string>> = {};
  for (const [page, line] of Object.entries(lines) as [
    AnalyticsPage,
    string | null,
  ][]) {
    if (line) out[page] = line;
  }
  return out;
}

/**
 * The overview's four rows, each page once: its live line, with the figure
 * and the shape of the measure it charts. Body weight, calories, protein
 * and the 10K prediction were four rows of their own ("Trends") that
 * opened the same four pages the rows under them did.
 */
export function goDeeperRows({
  lines,
  trends,
  musclesOnTarget,
}: {
  lines: Partial<Record<AnalyticsPage, string>>;
  trends: readonly TrendRow[];
  /** "9 of 13 muscles on target", when there are weeks to judge. */
  musclesOnTarget: string | null;
}): Partial<Record<AnalyticsPage, GoDeeperRow>> {
  const trend = (key: string) => trends.find((row) => row.key === key);
  const join = (...parts: (string | null | undefined)[]) =>
    parts.filter(Boolean).join(" · ");
  const rows: Partial<Record<AnalyticsPage, GoDeeperRow>> = {};
  const lifting = join(lines.lifting, musclesOnTarget);
  if (lifting) rows.lifting = { detail: lifting };
  const tenK = trend("10k");
  if (tenK)
    rows.running = {
      detail: join("10K prediction", lines.running),
      value: tenK.value,
    };
  else if (lines.running) rows.running = { detail: lines.running };
  const weight = trend("weight");
  if (weight)
    rows.body = {
      detail: weight.detail,
      value: weight.value,
      unit: weight.unit,
      series: weight.series,
      color: weight.color,
    };
  else if (lines.body) rows.body = { detail: lines.body };
  const calories = trend("calories");
  const protein = trend("protein");
  if (calories)
    rows.food = {
      detail: protein
        ? `Daily average, ${keepTogether(`${protein.value} g protein`)}`
        : "Daily average",
      value: calories.value,
      unit: calories.unit,
      series: calories.series,
      color: calories.color,
    };
  else if (lines.food) rows.food = { detail: lines.food };
  return rows;
}
