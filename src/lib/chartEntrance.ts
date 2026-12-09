import { EASE_OUT_CSS } from "@/lib/motion";
import { createContext } from "react";

/**
 * How a chart comes in (owner, 29 November 2026, borrowed from Repio and
 * mocked on the design canvas as "Progress, charts come in"): bars rise
 * from the baseline one after another, lines draw left to right after
 * them, a horizontal bar fills from its start and the mark on it lands
 * after. Once per visit to a page, and never under Reduce Motion
 * (`useChartEntrance` decides both; this file is what plays).
 *
 * Every chart moves the same way because every chart goes through
 * `playChartEntrance`: a chart marks what it draws (or Recharts' own class
 * names mark it) and the timing below is the one place it is set.
 *
 * Only transform, opacity and a stroke's dash offset move, through the
 * Web Animations API, so nothing runs a loop on the main thread: Recharts'
 * own entrance is a requestAnimationFrame loop and stays off
 * (`isAnimationActive={false}` on every series). An animation fills
 * backwards only, so during its delay it holds its first frame and once
 * done it leaves the element exactly as React drew it.
 */

/** One curve for everything that comes in: fast out, a long settle. It
 *  is the app's arriving curve (`src/lib/motion.ts`). */
export const ENTRANCE_EASE = EASE_OUT_CSS;

/** A bar's rise (the mock's 420 ms). */
export const BAR_MS = 420;
/** Between one bar's start and the next (the mock's 70 ms, a little
 *  quicker so a month of weeks lands together). */
export const BAR_GAP_MS = 60;
/** The most the bars' starts may spread over. Six weeks of days is 42
 *  bars, and 60 ms each would hold the last one back 2.5 s; capped, they
 *  come in as a wave that ends with the rest (a Tropos heuristic). */
export const BAR_SPREAD_MS = 480;
/** A line drawing from left to right (the mock's 700 ms). */
export const LINE_MS = 700;
/** A horizontal bar filling from its start (the mock's 700 ms). */
export const FILL_MS = 700;
/** Between one horizontal bar's start and the next (the mock's 130 ms). */
export const FILL_GAP_MS = 130;
/** A mark landing, a dot or an outline fading in (the mock's 300 ms). */
export const MARK_MS = 300;
/** A horizontal bar's mark lands this long after its bar starts, as the
 *  bar slows into place (the mock's 150 ms bar and 800 ms tick). */
export const MARK_AFTER_FILL_MS = 650;

/** What a chart marks for the entrance, beside Recharts' own classes. */
const SELECTORS = {
  /** Rises from the baseline. `data-chart-i` is its column, so the two
   *  halves of a stacked bar rise together. */
  bar: "[data-chart-bar], .recharts-bar-rectangle",
  /** Fades in, one after another, as the bars rise: a scatter's points,
   *  a donut's slices. */
  point: "[data-chart-point], .recharts-scatter-symbol, .recharts-pie-sector",
  /** Draws from left to right. */
  line: "[data-chart-line], .recharts-line-curve, .recharts-area-curve",
  /** The fill under a line, fading in as the line draws. */
  area: "[data-chart-area], .recharts-area-area",
  /** A line's dots, landing as the line reaches its end. */
  dots: "[data-chart-dots], .recharts-line-dots, .recharts-area-dots",
  /** A horizontal bar, filling from its start. */
  fill: "[data-chart-fill]",
  /** The mark on a horizontal bar (the usual week), in the same order. */
  marker: "[data-chart-marker]",
  /** What the bars are read against (a plan's outline, an average),
   *  fading in once they have risen. */
  fade: "[data-chart-fade]",
} as const;

const ALL = Object.values(SELECTORS).join(", ");

/** Whether the chart has drawn anything the entrance moves yet. Recharts
 *  draws its marks only once its container has been measured. */
export function hasChartMarks(root: Element): boolean {
  return root.querySelector(ALL) !== null;
}

/** The gap between one bar's start and the next, for `count` columns. */
export function barGapMs(count: number): number {
  if (count <= 1) return 0;
  return Math.min(BAR_GAP_MS, BAR_SPREAD_MS / (count - 1));
}

export interface EntranceTimeline {
  /** When column `i`'s bar starts. */
  bar: (i: number) => number;
  /** When point `i` starts. */
  point: (i: number) => number;
  /** When the lines start: as the last bar is halfway up, or at once on a
   *  chart with none. */
  line: number;
  /** When horizontal bar `i` starts. */
  fill: (i: number) => number;
  /** When the mark on horizontal bar `i` lands. */
  marker: (i: number) => number;
  /** When an outline or an average fades in. */
  fade: number;
}

/**
 * The entrance's schedule, in milliseconds from its start, for a chart
 * with `bars` columns and `points` points. `delay` holds the whole of it
 * back, so a chart lower on the first screen follows the one above it.
 */
export function entranceTimeline({
  bars = 0,
  points = 0,
  delay = 0,
}: {
  bars?: number;
  points?: number;
  delay?: number;
}): EntranceTimeline {
  const barGap = barGapMs(bars);
  const pointGap = barGapMs(points);
  const lastBar = bars > 0 ? delay + (bars - 1) * barGap : null;
  const lastPoint = points > 0 ? delay + (points - 1) * pointGap : null;
  const lastFirst = Math.max(lastBar ?? -Infinity, lastPoint ?? -Infinity);
  const line = Number.isFinite(lastFirst) ? lastFirst + BAR_MS / 2 : delay;
  const fill = (i: number) => delay + i * FILL_GAP_MS;
  return {
    bar: (i) => delay + i * barGap,
    point: (i) => delay + i * pointGap,
    line,
    fill,
    marker: (i) => fill(i) + MARK_AFTER_FILL_MS,
    fade: line,
  };
}

function play(
  el: Element,
  keyframes: Keyframe[],
  delay: number,
  duration: number,
  easing = ENTRANCE_EASE
): Animation | null {
  if (typeof el.animate !== "function") return null;
  return el.animate(keyframes, {
    duration,
    delay,
    easing,
    // Its first frame through the delay, and nothing once it is done.
    fill: "backwards",
  });
}

const FADE_IN: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];

/** A bar's column: `data-chart-i`, or its place in its Recharts series. */
function columnOf(el: Element, fallback: number): number {
  const own = el.getAttribute("data-chart-i");
  if (own !== null && Number.isFinite(Number(own))) return Number(own);
  const parent = el.parentElement;
  if (parent && el.classList.contains("recharts-bar-rectangle")) {
    return Array.from(parent.children)
      .filter((c) => c.classList.contains("recharts-bar-rectangle"))
      .indexOf(el);
  }
  return fallback;
}

/** A bar below the zero line grows down from it, not up. Recharts writes
 *  such a bar's height as negative. */
function hangsBelowZero(el: Element): boolean {
  const rect = el.matches("[height]") ? el : el.querySelector("[height]");
  const height = Number(rect?.getAttribute("height"));
  return Number.isFinite(height) && height < 0;
}

/** Whether a line is dashed, which a dash offset cannot draw. */
function isDashed(el: Element): boolean {
  const own = el.getAttribute("stroke-dasharray");
  if (own && own !== "none") return true;
  const computed =
    typeof getComputedStyle === "function"
      ? getComputedStyle(el).strokeDasharray
      : "";
  return Boolean(computed) && computed !== "none";
}

function lengthOf(el: Element): number {
  const geometry = el as SVGGeometryElement;
  if (typeof geometry.getTotalLength !== "function") return 0;
  try {
    const length = geometry.getTotalLength();
    return Number.isFinite(length) ? length : 0;
  } catch {
    return 0;
  }
}

/**
 * Plays the entrance on everything `root` draws, now, and returns the
 * animations. A browser without the Web Animations API (jsdom among them)
 * gets none, and the chart stands as drawn.
 */
export function playChartEntrance(root: Element, delay = 0): Animation[] {
  const pick = (selector: string) =>
    Array.from(root.querySelectorAll(selector));
  const bars = pick(SELECTORS.bar);
  const points = pick(SELECTORS.point);
  const lines = pick(SELECTORS.line);
  const areas = pick(SELECTORS.area);
  const dots = pick(SELECTORS.dots);
  const fills = pick(SELECTORS.fill);
  const markers = pick(SELECTORS.marker);
  const fades = pick(SELECTORS.fade);

  const columns = bars.map((b, i) => columnOf(b, i));
  const columnCount = columns.length ? Math.max(...columns) + 1 : 0;
  const t = entranceTimeline({
    bars: columnCount,
    points: points.length,
    delay,
  });

  const out: (Animation | null)[] = [];

  bars.forEach((bar, i) => {
    const style = (bar as HTMLElement | SVGElement).style;
    if (bar instanceof SVGElement) style.transformBox = "fill-box";
    style.transformOrigin = hangsBelowZero(bar) ? "50% 0%" : "50% 100%";
    out.push(
      play(
        bar,
        [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }],
        t.bar(columns[i]),
        BAR_MS
      )
    );
  });

  points.forEach((point, i) => {
    out.push(play(point, FADE_IN, t.point(i), MARK_MS, "ease-out"));
  });

  for (const line of lines) {
    const length = lengthOf(line);
    if (length > 0 && !isDashed(line)) {
      const dash = `${length} ${length}`;
      out.push(
        play(
          line,
          [
            { strokeDasharray: dash, strokeDashoffset: `${length}` },
            { strokeDasharray: dash, strokeDashoffset: "0" },
          ],
          t.line,
          LINE_MS
        )
      );
    } else {
      // A dashed line (a forecast) has its own dashes: it fades in as the
      // solid ones draw.
      out.push(play(line, FADE_IN, t.line, LINE_MS, "ease-out"));
    }
  }

  for (const area of areas) {
    out.push(play(area, FADE_IN, t.line, LINE_MS, "ease-out"));
  }

  for (const group of dots) {
    out.push(
      play(group, FADE_IN, t.line + LINE_MS - MARK_MS, MARK_MS, "ease-out")
    );
  }

  fills.forEach((fill, i) => {
    (fill as HTMLElement).style.transformOrigin = "0% 50%";
    out.push(
      play(
        fill,
        [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
        t.fill(i),
        FILL_MS
      )
    );
  });

  markers.forEach((marker, i) => {
    out.push(play(marker, FADE_IN, t.marker(i), MARK_MS, "ease-out"));
  });

  for (const fade of fades) {
    out.push(play(fade, FADE_IN, t.fade, MARK_MS, "ease-out"));
  }

  return out.filter((a): a is Animation => a !== null);
}

/**
 * The charts that have come in during this visit to a page, by name
 * (`ChartEntranceScope`). Without a scope, a chart comes in once per
 * mount.
 */
export const ChartEntranceContext = createContext<Set<string> | null>(null);
