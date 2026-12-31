import SectionLabel from "@/components/ui/SectionLabel";
import { Skeleton } from "@/components/LoadingSkeleton";
import {
  formatBodyWeightDelta,
  resolveBodyWeightUnit,
} from "@/lib/weightUnits";
import { ArrowRight, ArrowDown, ArrowUp, Minus, Plus } from "lucide-react";
import { BodyWeightIcon } from "@/components/icons/TroposIcons";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { track as trackHomeEvent } from "@/lib/homeAnalytics";

export type WeightTrendDirection = "down" | "up" | "flat" | null;

/** Compact SVG sparkline in neutral chrome (DS10). */
function WeightSparkline({ points }: { points: readonly number[] }) {
  const width = 52;
  const height = 16;
  const padY = 2.5;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min;
  const coords = points.map((kg, idx) => {
    const x = points.length === 1 ? width : (idx / (points.length - 1)) * width;
    const norm = span < 0.01 ? 0.5 : (kg - min) / span;
    const y = height - padY - norm * (height - padY * 2);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });
  const polyline = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const last = coords[coords.length - 1];
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-4 w-[52px] shrink-0 overflow-visible"
      aria-hidden="true"
      data-testid="weight-sparkline"
    >
      <polyline
        fill="none"
        stroke="hsl(var(--muted-foreground))"
        // 3:1 on the card in light, where 65% of this grey was 2.8:1.
        className="[stroke-opacity:0.75] dark:[stroke-opacity:0.65]"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={polyline}
      />
      <circle cx={last.x} cy={last.y} r="2.25" fill="hsl(var(--foreground))" />
    </svg>
  );
}

/** Split "12 st 7.5 lb" into styled figure + muted unit spans. */
function parseStoneDisplay(
  text: string
): { stone: string; pounds: string } | null {
  const match = /^(\d+)\s*st\s*([\d.]+)\s*lb$/i.exec(text.trim());
  if (!match) return null;
  return { stone: match[1], pounds: match[2] };
}

/**
 * Home's weight tile, beside the water tile. It shared its column with a
 * steps tile until the whole-app grill's Q31 (13 November 2026): "The
 * steps tile leaves Home until it feeds something." Steps now feed the
 * activity level offer on Food, and a count on Home that fed nothing went.
 */
export default function WeightTile({
  lastWeight,
  weightUnit,
  onLogWeight,
  lastWeightDate,
  syncStatus,
  saveAnnouncement,
  hideNumber = false,
  weightTrend = null,
  sparklinePoints,
  deltaKg = null,
  deltaPeriod = null,
  loading = false,
}: {
  lastWeight: string | null;
  weightUnit: string;
  onLogWeight: () => void;
  lastWeightDate: string;
  syncStatus?: string | null;
  saveAnnouncement?: string;
  /* #984 "Hide the number" anti-anxiety mode. When true AND a weight
     exists, the raw figure is replaced with a calm direction
     indicator (arrow + short phrase) + the date. */
  hideNumber?: boolean;
  /* Trend direction derived from logged weight history. null = we
     have a weight but not enough history to call a direction. */
  weightTrend?: WeightTrendDirection;
  /** The trend at each of the last weigh-ins (up to 7), in kg, oldest first. */
  sparklinePoints?: readonly number[];
  /** The trend's change across that line, in kg: the last less the first. */
  deltaKg?: number | null;
  /** Compact span label for deltaKg, e.g. "7d", "3w", "2mo". */
  deltaPeriod?: string | null;
  /* True while the home data that carries the last weight is still
     loading. The tile then shows a skeleton, not the "not yet logged"
     empty state — every new user sees this window, and an empty state
     that later fills in reads as a glitch. */
  loading?: boolean;
}) {
  /* Home2c a11y pin: each tile button gets an aria-label that
     surfaces its state compactly for screen readers. Without these,
     the reader walks the visual content (icon container \u2192 "Weight"
     micro label \u2192 value or em-dash \u2192 date) which is verbose and
     loses the empty-state intent. */
  const resolvedUnit = resolveBodyWeightUnit(weightUnit);
  const weightUnitDisplay = weightUnit === "lbs" ? "lb" : weightUnit;
  const stoneParts =
    resolvedUnit === "st" && lastWeight ? parseStoneDisplay(lastWeight) : null;

  // #984 \u2014 when hiding the number, the phrase + arrow convey the same
  // intent without ever reading the figure aloud.
  const hidden = hideNumber && !!lastWeight;
  const trendPhrase = !hidden
    ? null
    : weightTrend === "down"
      ? "Trending down"
      : weightTrend === "up"
        ? "Trending up"
        : weightTrend === "flat"
          ? "Steady"
          : "Tracking";
  const TrendIcon =
    weightTrend === "down"
      ? ArrowDown
      : weightTrend === "up"
        ? ArrowUp
        : weightTrend === "flat"
          ? ArrowRight
          : Minus;

  const pending = loading && !lastWeight;
  const showSparkline =
    !pending &&
    !hidden &&
    !!lastWeight &&
    !!sparklinePoints &&
    sparklinePoints.length >= 2;
  /* With no line to draw yet, the foot of the tile is the way to log: every
     new account sees it, and 56 px of it was blank beside the Water tile's
     two sizes. With two weigh-ins the line takes the foot and the plus
     stands at the top, as Water's does. */
  const showLogPill = !pending && !showSparkline;
  const baseDelta =
    showSparkline && deltaKg !== null && Number.isFinite(deltaKg)
      ? Math.abs(deltaKg) < 0.05
        ? "Steady"
        : `${deltaKg > 0 ? "+" : "\u2212"}${formatBodyWeightDelta(deltaKg, resolvedUnit, 1)}`
      : null;
  const deltaText =
    baseDelta && deltaPeriod ? `${baseDelta} · ${deltaPeriod}` : baseDelta;

  /* Each label starts with the tile's words in the order they are drawn
     ("Weight 75.4 kg, Logged today"): Voice Control is spoken to with
     the words on the screen, so all of them are in the name, first
     (WCAG 2.5.3, Label in Name). A visible sync line is one of them, and
     so are the pill's own words, before it. */
  const sync = syncStatus ? `, ${syncStatus}` : "";
  const act = showLogPill
    ? `. Log weight${sync}`
    : `${sync}. Tap to log weight.`;
  const formattedSpokenWeight = stoneParts
    ? lastWeight
    : `${lastWeight} ${weightUnitDisplay}`;
  const weightAriaLabel = pending
    ? "Weight loading."
    : !lastWeight
      ? `Weight. ${lastWeightDate}${act}`
      : hidden
        ? `Weight, ${trendPhrase}, ${lastWeightDate}${act}`
        : `Weight ${formattedSpokenWeight}, ${lastWeightDate}${act}`;
  return (
    /* home-declutter pyramid: this component lives in the RIGHT column
       of the water/weight duo. h-full lets the weight tile stretch to
       match the water tile beside it. DS3: it sits on the card surface,
       like the water tile, rather than the darker muted tile. Under 9em
       of tile (larger text on the phone) the icon gives its room to the
       label, which ran off the tile. The tile has an unseen heading, so
       Home's cards can be stepped through by heading: the visible label
       sits inside the tile's button, where a heading is no heading. */
    <div className="@container grid grid-cols-1 gap-2 h-full">
      <h2 className="sr-only">Weight</h2>
      <button
        type="button"
        onClick={function () {
          haptic();
          trackHomeEvent("home_card_tapped", { card: "weight" });
          onLogWeight();
        }}
        aria-label={weightAriaLabel}
        className="relative p-3 rounded-xl text-left transition-transform motion-safe:active:scale-[0.97] bg-card surface-flat h-full flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        {showSparkline && (
          <span
            aria-hidden="true"
            className="absolute top-3 right-3 @max-[9em]:hidden size-8 rounded-full bg-muted text-foreground chip-edge inline-flex items-center justify-center shrink-0"
          >
            <Plus className="size-4" />
          </span>
        )}
        <div
          className={cn(
            "flex items-center gap-2 mb-1.5",
            showSparkline && "pr-10 @max-[9em]:pr-0"
          )}
        >
          <BodyWeightIcon
            className="size-3.5 shrink-0 text-muted-foreground @max-[9em]:hidden"
            aria-hidden="true"
          />
          <SectionLabel className="text-sm font-semibold text-foreground">
            Weight
          </SectionLabel>
        </div>
        {/* Spaces in the text between the tile's words, so they read as
            words, as the name does; the flex boxes draw nothing for
            them. */}{" "}
        {/* Align the reading beneath the label, like the adjacent water
            tile. Extra height stays below the date rather than displacing
            the number as water controls or sync status change. */}
        <div className="flex-1 flex flex-col min-h-0">
          {pending ? (
            <Skeleton className="h-6 w-16" />
          ) : hidden ? (
            <div className="flex items-center gap-1.5">
              <TrendIcon
                className="size-4 flex-shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-h3 font-bold text-foreground">{trendPhrase}</p>
            </div>
          ) : stoneParts ? (
            <div className="flex flex-wrap items-baseline gap-x-1 gap-y-0.5">
              <span className="text-2xl font-extrabold leading-none text-foreground font-figure tabular-nums">
                {stoneParts.stone}
              </span>{" "}
              <span className="text-sm font-medium text-muted-foreground">
                st
              </span>{" "}
              <span className="text-2xl font-extrabold leading-none text-foreground font-figure tabular-nums">
                {stoneParts.pounds}
              </span>{" "}
              <span className="text-sm font-medium text-muted-foreground">
                lb
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-baseline gap-x-1 gap-y-1">
              <p className="text-2xl font-extrabold leading-none text-foreground font-figure tabular-nums">
                {lastWeight ? lastWeight : "\u2014"}
              </p>{" "}
              {lastWeight && (
                <span className="text-sm font-medium text-muted-foreground">
                  {weightUnitDisplay}
                </span>
              )}
            </div>
          )}{" "}
          {pending ? (
            <Skeleton className="h-3 w-20 mt-1.5" />
          ) : (
            /* "From profile" ran 2px out of the tile at double text on a
               320pt phone: a word wider than the tile hyphenates. */
            <p className="text-micro mt-1 break-words hyphens-auto text-muted-foreground">
              {lastWeightDate}
            </p>
          )}
          {showSparkline && (
            <div className="mt-auto pt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <span className="@max-[9.4em]:hidden">
                <WeightSparkline points={sparklinePoints} />
              </span>
              {deltaText && (
                <span
                  className="text-caption font-mono tabular-nums text-muted-foreground whitespace-nowrap"
                  data-testid="weight-tile-delta"
                >
                  {deltaText}
                </span>
              )}
            </div>
          )}{" "}
          {/* A span: the whole tile is the button it belongs to. */}
          {showLogPill && (
            <span className="mt-auto pt-3">
              <span className="flex min-h-11 w-full items-center justify-center rounded-full bg-muted px-2 text-center text-sm font-semibold text-foreground chip-edge">
                Log weight
              </span>
            </span>
          )}
        </div>{" "}
        <span
          role="status"
          className={
            syncStatus ? "text-micro text-muted-foreground mt-2" : "sr-only"
          }
        >
          {syncStatus ?? saveAnnouncement}
        </span>
      </button>
    </div>
  );
}
