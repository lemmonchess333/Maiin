/**
 * The finish screen's route drawing itself in (owner, 29 November 2026, on
 * the moments' mockups; Runna and Strava give a finished run that pause):
 * the route traces from its start to its end in about a second, and each
 * lap's numbered marker appears as the line reaches it.
 *
 * The map is MapLibre, which draws on a canvas, and growing a line there
 * means drawing the whole map again every frame on the main thread. So for
 * that second the route is an SVG over the map in the same place, its
 * stretches in the same colours, under a mask that one stroke-dashoffset
 * animation uncovers (`ds-route-draw`, animations.css). When it ends the
 * map's own line shows again and the SVG goes. Nothing here moves the map.
 *
 * Pure: the screen positions come from the map's own projection, handed
 * in, so the geometry is tested without WebGL.
 */
import { splitRouteSegments } from "@/lib/routeSegments";
import type { GPSPoint } from "@/lib/gps";

/** How long the route takes to draw in, in milliseconds: "about a
 *  second", as the mockup the owner approved has it. */
export const ROUTE_DRAW_MS = 1000;

/** A point on the screen, in the map's own pixels. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** One stretch of the route as the map colours it: its two ends and its
 *  colour (`routePaceColor`, or the plain coral on a route with no pace). */
export interface RouteStretch {
  from: GPSPoint;
  to: GPSPoint;
  color: string;
}

export interface RouteDrawing {
  /** The mask's line: the whole route in the order it was run, jumps over
   *  a gap included, so one dash uncovers it from start to end. */
  trace: string;
  /** The trace's length in pixels: the dash that uncovers it. */
  length: number;
  /** The route's dark casing, piece by piece, as the map draws it. */
  casing: string;
  /** The coloured line: runs of stretches of one colour, each one path. */
  strokes: { d: string; color: string }[];
  /** Lines across a pause, faint and dashed, as the map draws them. */
  gaps: string;
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();
const at = (p: ScreenPoint) => `${fmt(p.x)} ${fmt(p.y)}`;

/**
 * The route as the SVG draws it, in the map's pixels. `stretches` are the
 * coloured stretches the map draws; `gapStretches` the faint ones across a
 * pause. Stretches that follow on from each other in one colour make one
 * path, so a long run is a handful of paths, not thousands.
 */
export function routeDrawing(
  points: readonly GPSPoint[],
  stretches: readonly RouteStretch[],
  gapStretches: readonly { from: GPSPoint; to: GPSPoint }[],
  project: (point: GPSPoint) => ScreenPoint
): RouteDrawing {
  const screen = points.map(project);
  const trace = screen
    .map((point, i) => `${i === 0 ? "M" : "L"}${at(point)}`)
    .join("");
  let length = 0;
  for (let i = 1; i < screen.length; i++)
    length += Math.hypot(
      screen[i].x - screen[i - 1].x,
      screen[i].y - screen[i - 1].y
    );
  const casing = splitRouteSegments([...points])
    .filter((piece) => piece.length > 1)
    .map((piece) =>
      piece
        .map((point, i) => `${i === 0 ? "M" : "L"}${at(project(point))}`)
        .join("")
    )
    .join("");
  const strokes: { d: string; color: string }[] = [];
  let last: RouteStretch | null = null;
  for (const stretch of stretches) {
    const open = strokes[strokes.length - 1];
    if (
      open &&
      last &&
      last.to === stretch.from &&
      open.color === stretch.color
    )
      open.d += `L${at(project(stretch.to))}`;
    else
      strokes.push({
        d: `M${at(project(stretch.from))}L${at(project(stretch.to))}`,
        color: stretch.color,
      });
    last = stretch;
  }
  const gaps = gapStretches
    .map((g) => `M${at(project(g.from))}L${at(project(g.to))}`)
    .join("");
  return { trace, length: Math.ceil(length), casing, strokes, gaps };
}

/**
 * When the drawing line reaches each lap's end: the share of the trace, 0
 * to 1, at each whole lap (`lapMetres`) of the route, as the numbered
 * markers are placed: along the route, a gap not counted, each stretch
 * measured by `metresBetween`, the markers' own measure. The line moves at
 * an even speed along the screen, so its time at a marker is that share of
 * `ROUTE_DRAW_MS`. A lap the route does not reach is left out.
 */
export function lapShares(
  points: readonly GPSPoint[],
  lapMetres: number,
  project: (point: GPSPoint) => ScreenPoint,
  metresBetween: (a: GPSPoint, b: GPSPoint) => number
): number[] {
  if (points.length < 2 || !(lapMetres > 0)) return [];
  const screen = points.map(project);
  // Pixels along the trace at each point, jumps over a gap included, as
  // the mask's line has them.
  const px: number[] = [0];
  for (let i = 1; i < points.length; i++)
    px.push(
      px[i - 1] +
        Math.hypot(screen[i].x - screen[i - 1].x, screen[i].y - screen[i - 1].y)
    );
  const total = px[px.length - 1];
  if (!(total > 0)) return [];
  const shares: number[] = [];
  let metres = 0;
  let lap = 1;
  for (let i = 1; i < points.length; i++) {
    if (points[i].breakBefore) continue;
    const step = metresBetween(points[i - 1], points[i]);
    while (step > 0 && metres + step >= lap * lapMetres) {
      const share = (lap * lapMetres - metres) / step;
      shares.push((px[i - 1] + share * (px[i] - px[i - 1])) / total);
      lap++;
    }
    metres += step;
  }
  return shares;
}
