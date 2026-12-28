import { useRef, useState, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { liftUnitLabel, liftVolumeIn, type LiftUnit } from "@/lib/liftLoad";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import Card from "@/components/ui/Card";
import {
  distanceIn,
  distanceUnitLabel,
  type DistanceUnit,
} from "@/lib/distanceUnits";
import {
  summaryAxisLabel,
  summaryBinLabel,
  type SummaryBin,
  type SummaryChange,
  type SummaryGranularity,
} from "@/lib/periodSummary";
import { abbreviateK } from "@/utils/formatters";
import { cn } from "@/lib/utils";
import { binAxis } from "@/components/analytics/binAxis";
import { buttonClasses } from "@/components/ui/buttonClasses";
import { haptic } from "@/lib/haptic";
import ChartReading, {
  type ChartReadingLine,
} from "@/components/analytics/ChartReading";
import { useChartEntrance } from "@/hooks/useChartEntrance";
import { SkeletonText } from "@/components/LoadingSkeleton";

/** What the bars can show: the three figures above them. */
export type SummaryMetric = "sessions" | "volume" | "distance";

export interface SummaryFigure {
  /** Which bars this figure puts on the chart. */
  metric: SummaryMetric;
  /** Null when a list it is counted from didn't load. */
  value: string | null;
  /** The words under the number: "sessions", "kg lifted", "km run". */
  unit: string;
  change: SummaryChange | null;
  /** The figure against the range before, in a sentence
   *  (`rangeChangeReading`), shown while it is the chart's figure. */
  reading?: ChartReadingLine | null;
}

/** What didn't load, and the figures that need it. */
const MISSING_LINE = {
  runs: "Sessions and distance need your runs, which couldn’t load.",
  workouts:
    "Sessions and weight lifted need your workouts, which couldn’t load.",
  both: "These need your workouts and runs, which couldn’t load.",
} as const;

/** Drawing units; the SVG scales to the card's width. */
const CHART_W = 300;
const CHART_H = 88;
const GAP = 2;

function sessionsPhrase(lifts: number, runs: number): string {
  const parts = [
    `${lifts} ${lifts === 1 ? "lift" : "lifts"}`,
    `${runs} ${runs === 1 ? "run" : "runs"}`,
  ];
  return parts.join(" and ");
}

/** A bin's weight lifted as the figure writes it, in the lifter's unit:
 *  "12.3k kg", "850 kg", "1.9k lb". */
function volumePhrase(kg: number, unit: LiftUnit): string {
  return `${abbreviateK(liftVolumeIn(kg, unit))} ${liftUnitLabel(unit)}`;
}

function distancePhrase(metres: number, unit: DistanceUnit): string {
  return `${distanceIn(metres, unit).toFixed(1)} ${distanceUnitLabel(unit)}`;
}

/**
 * The overview's period summary (DS3, "the month"): three headline
 * numbers with their change on the range before, then one of them bar by
 * bar. The numbers are the switch: sessions draw lifting purple under
 * running coral, with an outline on the current week up to what the plan
 * asks for; kilograms draw the lifting alone and distance the running
 * alone, so a climbing week or a quiet one shows in the measure the user
 * trains by, not only in how often they trained.
 *
 * A drop reads in the muted text, not red: fewer sessions after a hard
 * block is a plan working, and green, amber and red are kept for status.
 *
 * The bars take their colours from classes, not `fill="hsl(var(…))"`:
 * WKWebView does not reliably substitute var() in an SVG presentation
 * attribute (see WaterContainerIcon), and the chart would draw nothing on
 * the iPhone.
 */
export default function PeriodSummaryCard({
  title,
  comparedWith,
  sinceLabel,
  figures,
  bins,
  granularity,
  plannedThisWeek,
  distanceUnit,
  missing = null,
  sessionsLink,
}: {
  title: string;
  /**
   * "the 30 days before": what each change is measured against. Null for
   * an account younger than the range, whose range before it has nothing
   * in it to compare with; the subtitle then says when it began.
   */
  comparedWith: string | null;
  /** "Since you joined on 2 October", for an account younger than the range. */
  sinceLabel?: string;
  figures: readonly SummaryFigure[];
  bins: readonly SummaryBin[];
  granularity: SummaryGranularity;
  /**
   * Sessions the user's own plan asks for in a week. Outlined on the
   * current week's bar; 0 (no plan) draws no outline, rather than one the
   * app made up.
   */
  plannedThisWeek: number;
  /** The reader's distance unit, for the distance bars' description. */
  distanceUnit: DistanceUnit;
  /** A list that didn't load: the figures that need it are dashes, never a
   *  nought, and a line says why. */
  missing?: "workouts" | "runs" | "both" | null;
  /** The saved-session list for this exact window, with a way back to Analytics. */
  sessionsLink?: { to: string; returnTo: string };
}) {
  const liftUnit = useLiftUnit();
  const [picked, setMetric] = useState<SummaryMetric>("sessions");
  /* The chart draws a figure that loaded: the one picked, or else the
     first there is. */
  const known = figures.filter((f) => f.value !== null);
  const metric = known.some((f) => f.metric === picked)
    ? picked
    : (known[0]?.metric ?? picked);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  /* The bars rise once a visit, after the Performance card's above them
     have begun (the mock's order). A range or a metric chosen afterwards
     redraws them where they stand: the person asked to read them. */
  const entrance = useChartEntrance<SVGSVGElement>("period-summary", {
    ready: bins.length > 0,
    delay: 300,
  });

  const showPlan =
    metric === "sessions" && granularity === "weekly" && plannedThisWeek > 0;
  const amount = (b: SummaryBin) =>
    metric === "volume"
      ? b.volumeKg
      : metric === "distance"
        ? b.distanceM
        : b.lifts + b.runs;
  const peak = Math.max(
    Number.EPSILON,
    ...bins.map((b) =>
      Math.max(amount(b), b.current && showPlan ? plannedThisWeek : 0)
    )
  );
  const slot = CHART_W / Math.max(bins.length, 1);
  const barW = Math.min(24, slot * 0.6);
  const scale = (CHART_H - GAP) / peak;
  /* Which bars are named under the chart, and the card it takes to name
     them (`binAxis`). */
  const axis = binAxis(bins.length, granularity);
  const { every } = axis;
  /* The first label under the chart; a month from another year names
     its year there. */
  const firstLabelled = (bins.length - 1) % every;

  const describeBin = (b: SummaryBin) => {
    const label = summaryBinLabel(b, granularity);
    if (metric === "volume")
      return `${label}: ${volumePhrase(b.volumeKg, liftUnit)}`;
    if (metric === "distance")
      return `${label}: ${distancePhrase(b.distanceM, distanceUnit)}`;
    return (
      `${label}: ${sessionsPhrase(b.lifts, b.runs)}` +
      (b.current && showPlan ? `, ${plannedThisWeek} planned` : "")
    );
  };
  const chartName =
    metric === "volume"
      ? liftUnit === "lbs"
        ? "Pounds lifted"
        : "Kilograms lifted"
      : metric === "distance"
        ? "Distance run"
        : "Sessions";
  const selectedIndex = Math.max(
    0,
    figures.findIndex((f) => f.metric === metric)
  );
  const reading = known.length
    ? (figures[selectedIndex]?.reading ?? null)
    : null;

  function choose(index: number) {
    const figure = figures[index];
    if (!figure || figure.value === null) return;
    haptic("select");
    optionRefs.current[index]?.focus();
    setMetric(figure.metric);
  }

  /* The WAI-ARIA radio group, as SegmentedControl implements it: the
     arrows move the choice and the focus together, wrapping. */
  function onKeyDown(event: KeyboardEvent, from: number) {
    /* Past a figure with nothing to draw. */
    const open = figures.flatMap((f, i) => (f.value === null ? [] : [i]));
    const index = open.indexOf(from);
    const last = open.length - 1;
    const target =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? index === last
          ? 0
          : index + 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? index === 0
            ? last
            : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (target === null) return;
    event.preventDefault();
    choose(open[target]);
  }

  return (
    <Card as="section" tone="flat" aria-label={title} className="space-y-4">
      <div>
        {/* h3: the card sits under the overview's "This period" heading
            (owner, 28 November 2026). */}
        <h3 className="text-base font-bold text-foreground">{title}</h3>
        {/* The chart's figure against the range before, in a sentence,
            where "Compared with the 30 days before" stood: the sentence
            names the same range, with the number and which way it moved,
            and the other figures' arrows read by it. While the range
            before is being read the sentence's place is held
            (`ChartReading`), so its landing moves nothing. Where that
            read failed, or for an account younger than the range, the
            line it replaced stays, and the next one says when it
            compares. */}
        {comparedWith && reading && !reading.waiting ? (
          <ChartReading line={reading} />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {comparedWith && known.length > 0
                ? `Compared with ${comparedWith}`
                : sinceLabel}
            </p>
            {reading?.waiting && <ChartReading line={reading} />}
          </>
        )}
      </div>

      {/* The figures are the chart's switch: the one drawn stands on a bar
          of ink. In light it was a grey box with a grey outline, and an
          outline there means "type here". Their padding reaches into the
          card's, so the numbers still start on the title's edge. */}
      {/* Three across while 16em of card allows (a 320px phone at the
          designed size), one per row below that: at larger text "52.8k"
          was wider than a third of the card. */}
      <div className="@container -mx-2">
        <div
          role="radiogroup"
          aria-label="Show on the chart"
          className="grid grid-cols-3 @max-[16em]:grid-cols-1 gap-1"
        >
          {figures.map((f, i) => {
            const selected = i === selectedIndex && f.value !== null;
            return (
              <button
                key={f.metric}
                ref={(el) => {
                  optionRefs.current[i] = el;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={f.value === null}
                tabIndex={selected ? 0 : -1}
                onClick={() => choose(i)}
                onKeyDown={(event) => onKeyDown(event, i)}
                className={cn(
                  // From the top, so the three figures stand on one line whether
                  // or not each has a change under it.
                  "relative flex min-w-0 flex-col justify-start rounded-lg px-2 py-2 text-left",
                  "active:scale-[0.97] motion-safe:transition-[background-color,scale]",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  selected &&
                    "dark:bg-muted dark:ring-1 dark:ring-inset dark:ring-border"
                )}
              >
                {selected && (
                  <span
                    aria-hidden="true"
                    data-picked-bar=""
                    className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-foreground dark:hidden"
                  />
                )}
                <span
                  className={cn(
                    "block text-h2 font-extrabold font-figure",
                    f.value === null
                      ? "text-muted-foreground"
                      : "text-foreground"
                  )}
                >
                  {f.value ?? (
                    <>
                      <span aria-hidden="true">–</span>
                      <span className="sr-only">Not loaded:</span>
                    </>
                  )}
                </span>
                <span className="block text-sm text-muted-foreground truncate">
                  {f.unit}
                </span>
                {f.value !== null && f.change && comparedWith && (
                  <span
                    className={cn(
                      "block text-xs font-semibold",
                      f.change.direction === "up"
                        ? "text-foreground"
                        : "text-muted-foreground"
                    )}
                  >
                    <span aria-hidden="true">
                      {f.change.direction === "up" ? "↑" : "↓"}{" "}
                      <span className="font-mono tabular-nums">
                        {f.change.text}
                      </span>
                    </span>
                    <span className="sr-only">
                      {f.change.direction === "up" ? "Up" : "Down"}{" "}
                      {f.change.text} on {comparedWith}
                    </span>
                  </span>
                )}
                {/* The change comes with the sentence. While that is on
                    its way (`reading.pending`) its line is held: with no
                    lifting to compare, no figure has a change until the
                    read lands, and the row grew a line under the chart's
                    switch when it did. */}
                {f.value !== null &&
                  !f.change &&
                  f.reading?.pending &&
                  comparedWith && (
                    <span
                      aria-hidden="true"
                      data-testid="change-pending"
                      className="block text-xs font-semibold"
                    >
                      <SkeletonText className="font-mono tabular-nums">
                        {`↑ ${f.value}`}
                      </SkeletonText>
                    </span>
                  )}
              </button>
            );
          })}
        </div>
      </div>

      {missing && (
        <p className="text-sm text-muted-foreground text-pretty">
          {MISSING_LINE[missing]}
        </p>
      )}

      {bins.length > 0 && known.length > 0 && (
        <div className="@container">
          <svg
            ref={entrance}
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            width="100%"
            role="img"
            aria-label={`${chartName}: ${bins.map(describeBin).join("; ")}`}
            data-metric={metric}
          >
            {bins.map((b, i) => {
              const x = i * slot + (slot - barW) / 2;
              const done = amount(b);
              const planH =
                b.current && showPlan && plannedThisWeek > done
                  ? plannedThisWeek * scale
                  : 0;
              const liftH =
                metric === "volume"
                  ? b.volumeKg * scale
                  : metric === "sessions"
                    ? b.lifts * scale
                    : 0;
              const runH =
                metric === "distance"
                  ? b.distanceM * scale
                  : metric === "sessions"
                    ? b.runs * scale
                    : 0;
              return (
                <g key={b.key}>
                  {planH > 0 && (
                    <rect
                      x={x + 0.75}
                      y={CHART_H - planH + 0.75}
                      width={barW - 1.5}
                      height={planH - 1.5}
                      rx={4}
                      fill="none"
                      className="stroke-muted-foreground"
                      strokeWidth={1.5}
                      strokeDasharray="3 3"
                      data-chart-fade=""
                    />
                  )}
                  {/* The column rises as one, lifting and running
                      together, from the baseline. */}
                  <g data-chart-bar="" data-chart-i={i}>
                    {done === 0 && (
                      <rect
                        x={x}
                        y={CHART_H - 3}
                        width={barW}
                        height={3}
                        rx={1.5}
                        className="fill-muted"
                      />
                    )}
                    {liftH > 0 && (
                      <rect
                        x={x}
                        y={CHART_H - liftH}
                        width={barW}
                        height={Math.max(liftH, 1)}
                        rx={4}
                        className="fill-lifting"
                      />
                    )}
                    {runH > 0 && (
                      <rect
                        x={x}
                        y={CHART_H - liftH - runH}
                        width={barW}
                        height={Math.max(runH - (liftH > 0 ? GAP : 0), 1)}
                        rx={4}
                        className="fill-running"
                      />
                    )}
                  </g>
                </g>
              );
            })}
          </svg>
          <div
            className={`mt-1 grid ${axis.labels} text-xs text-muted-foreground`}
            data-testid="axis-labels"
            style={{
              gridTemplateColumns: `repeat(${bins.length}, minmax(0, 1fr))`,
            }}
            aria-hidden="true"
          >
            {axis.spans.map((span) => {
              const b = bins[span.index];
              return (
                <span
                  key={b.key}
                  /* Wraps within its columns ("14 / Sept") rather than
                     running into the next label, as the dates did at
                     larger text. Where they are narrower than the longest
                     word, the row below takes over. */
                  className={cn(
                    "min-w-0",
                    span.align === "left" && "text-left",
                    span.align === "center" && "text-center",
                    span.align === "right" && "text-right",
                    b.current && "font-semibold text-foreground"
                  )}
                  style={{ gridColumn: `${span.start + 1} / ${span.end + 2}` }}
                >
                  {summaryAxisLabel(
                    b,
                    granularity,
                    span.index === firstLabelled
                  )}
                </span>
              );
            })}
          </div>
          {/* Where a bar's slot cannot hold its label's longest word,
              only the two ends are named, at the chart's edges. More bars
              need more card before each is named (`binAxis`): six weeks,
              on a Monday, need more than five. Wide-first. */}
          <div
            className={`mt-1 hidden ${axis.ends} justify-between gap-2 text-xs text-muted-foreground`}
            data-testid="axis-ends"
            aria-hidden="true"
          >
            {[firstLabelled, bins.length - 1]
              .filter((i, n, all) => all.indexOf(i) === n)
              .map((i) => (
                <span
                  key={bins[i].key}
                  className={cn(
                    i === bins.length - 1 && "text-right",
                    bins[i].current && "font-semibold text-foreground"
                  )}
                >
                  {summaryAxisLabel(bins[i], granularity, i === firstLabelled)}
                </span>
              ))}
          </div>
          <div
            className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
            aria-hidden="true"
          >
            {metric !== "distance" && (
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-lifting" />
                {metric === "volume"
                  ? `${liftUnitLabel(liftUnit)} lifted`
                  : "Lifts"}
              </span>
            )}
            {metric !== "volume" && (
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-running" />
                {metric === "distance"
                  ? `${distanceUnitLabel(distanceUnit)} run`
                  : "Runs"}
              </span>
            )}
            {showPlan && (
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full border border-dashed border-muted-foreground" />
                Planned
              </span>
            )}
          </div>
        </div>
      )}
      {sessionsLink && (
        <Link
          to={sessionsLink.to}
          state={{ returnTo: sessionsLink.returnTo }}
          className={buttonClasses({
            variant: "ghost",
            // The card's foot, edge to edge: its words on the card's own
            // margin, where the button's padding set them 16px further in.
            className:
              "-mx-4 -mb-4 w-[calc(100%+2rem)] min-h-[52px] justify-between rounded-none border-t border-border/50 px-4",
          })}
        >
          View sessions in this period
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      )}
    </Card>
  );
}
