/**
 * Shared chart styling tokens for the analytics charts.
 *
 * Hist5f P3 anchored the three Analytics-tab charts on a single tooltip
 * treatment so they read as a coherent set. Before extraction the same
 * six-property object lived as a verbatim copy in all three files, which
 * left the "coherent set" invariant enforced by copy-paste — a tweak to
 * one would silently drift from the other two.
 *
 * The grid and axis-tick tokens below close out the SAME failure mode a
 * second time: the identical CartesianGrid block lived in five chart
 * files (one of which had already drifted to a different grid colour),
 * and the axis tick style had split into two dialects — half the charts
 * on `currentColor + opacity`, half on the muted-foreground token. Every
 * analytics chart now imports these instead of re-declaring them.
 */

export const CHART_TOOLTIP_STYLE = {
  background: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 12,
  fontSize: 12,
  color: "hsl(var(--foreground))",
  padding: "8px 12px",
  boxShadow: "var(--ds-shadow-elevated)",
};

/**
 * Between a series' name and its value in a tooltip row that Recharts
 * draws itself ("Fitness: 6"). Its own default is " : ", a space before
 * the colon, which no other line in the app writes; the charts that draw
 * their own rows write "Trend: 70.2 kg" and "Estimated gap: +200 cal".
 */
export const CHART_TOOLTIP_SEPARATOR = ": ";

/** The one horizontal-rules-only grid every analytics chart uses. */
export const CHART_GRID_PROPS = {
  strokeDasharray: "3 3",
  stroke: "hsl(var(--border))",
  vertical: false,
} as const;

/**
 * Cap on bar width.
 *
 * A Recharts `<Bar>` with no width constraint expands to fill its category
 * slot, so a chart holding ONE bin renders a slab across half the card —
 * which is what every user sees in their first weeks, and what the
 * range-scoped charts fall back to whenever a range holds one bin.
 * `CalorieBalanceChart` had already solved it locally with a fixed
 * `barSize`; this is the same idea shared, and a MAX rather than a fixed
 * width so a dense range still shrinks its bars naturally.
 */
export const CHART_BAR_MAX_WIDTH = 32;

/** The one axis tick treatment (11px DS floor, muted token — theme-aware in
 *  both light and dark, unlike the old `currentColor + opacity` dialect). */
export const CHART_AXIS_TICK = {
  fontSize: 11,
  fill: "hsl(var(--muted-foreground))",
} as const;

/**
 * The one y axis. `interval: 0` prints every step the scale chose: by
 * default Recharts measures an 11px label at the page's 24px line height,
 * finds it does not fit, moves the top one off its line and hides the next,
 * so an axis read 0, 30, 60, 120. A chart that uses this leaves
 * `CHART_TOP_ROOM` above, where the top label stands half over its line.
 */
export const CHART_Y_AXIS_PROPS = {
  tick: CHART_AXIS_TICK,
  axisLine: false,
  tickLine: false,
  interval: 0,
} as const;
export const CHART_TOP_ROOM = 8;
