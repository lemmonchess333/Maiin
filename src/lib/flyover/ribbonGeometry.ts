/**
 * The run's line as the graphics card takes it: worked out once, uploaded
 * once, and drawn as far as the runner has got by one number a frame
 * (`ribbonLayer.ts`). Everything here is plain arithmetic, so the shape can
 * be tested without a map.
 *
 * Places are metres east and south of the route's first point, on the
 * map's own (Mercator) plane. Whole-world coordinates in the 32 bits a
 * vertex has are only good to a couple of metres, and the line would shake.
 */
import { splitRouteSegments } from "@/lib/routeSegments";

export interface RibbonPoint {
  lat: number;
  lon: number;
  distM: number;
  breakBefore?: boolean;
}

/** One stretch with no break in it: the points of the line it runs between,
 *  the distances they are at, and the vertices that draw it. */
export interface RibbonPiece {
  from: number;
  to: number;
  fromM: number;
  toM: number;
  first: number;
  count: number;
}

/** The middle of the line, point by point. */
export interface RibbonLine {
  count: number;
  x: Float64Array;
  y: Float64Array;
  lat: Float64Array;
  lon: Float64Array;
  distM: Float64Array;
}

export interface RibbonGeometry {
  /** The first point on the whole-world plane (0 to 1), and what a metre
   *  measures there. */
  origin: { x: number; y: number };
  metre: number;
  line: RibbonLine;
  /**
   * Four numbers a vertex: metres east, metres south, the distance along
   * the run, and which edge of the line it is. 1 and -1 are the two edges;
   * 2 is an edge of the round end at a piece's start, 3 at its finish, and
   * 4 is a neighbour beyond an end, which is not part of the line.
   *
   * A piece is one triangle strip: a neighbour, its round start, its
   * points, its round finish, a neighbour, two vertices each. A vertex is
   * drawn with the ones two before and two after it, which is how the
   * shader knows which way the line is going, so `first` is where the
   * strip's PREVIOUS vertices begin.
   */
  vertices: Float32Array;
  /** The point of the line each vertex stands on, for its height. */
  pointOf: Uint16Array | Uint32Array;
  pieces: RibbonPiece[];
}

/** What MapLibre holds the Earth to be. */
const EARTH_M = 2 * Math.PI * 6_371_008.8;
/** No further apart than this, so the line lies on the hills, and no more
 *  of them than this between two fixes: 6 km apart, they are not a road. */
const STEP_M = 15;
const MOST_STEPS = 400;
/** A fix this near the line between its neighbours is dropped. GPS wanders
 *  by more, and a line wider than its own steps folds over itself. */
const STRAIGHT_M = 1;
/** A corner sharper than this is taken on a small arc. */
const CORNER_DEG = 35;
const CORNER_RADIUS_M = 4;
const ARC_STEP_DEG = 22;
/** Sharper than this the runner has turned back: the line goes round a
 *  point instead of across the corner, which would be no turn at all. */
const HAIRPIN_DEG = 150;
const HAIRPIN_RADIUS_M = 0.5;

interface Place {
  x: number;
  y: number;
  distM: number;
}

/** A place on the whole-world plane the map works in, 0 to 1. */
const toWorld = ({ lat, lon }: { lat: number; lon: number }) => ({
  x: (180 + lon) / 360,
  y:
    (180 -
      (180 / Math.PI) *
        Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) /
    360,
});
const toLat = (y: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

const metresFrom = (
  origin: { x: number; y: number },
  metre: number,
  place: { lat: number; lon: number }
) => {
  const { x, y } = toWorld(place);
  const east = x - origin.x;
  // The world goes round: on its nearest side. A ghost comes with its own
  // longitude, which past the 180th meridian is not the line's.
  return {
    x: (east - Math.round(east)) / metre,
    y: (y - origin.y) / metre,
  };
};

const apart = (a: Place, b: Place) => Math.hypot(b.x - a.x, b.y - a.y);

const between = (a: Place, b: Place, t: number): Place => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  distM: a.distM + (b.distM - a.distM) * t,
});

/** How far `p` is from the straight line from `a` to `b`. */
function offLine(p: Place, a: Place, b: Place): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t =
    length2 > 0
      ? Math.max(
          0,
          Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)
        )
      : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

/** The piece without its repeats and its wander: from each point kept, on
 *  to the furthest one a straight step still speaks for. */
function straighten(places: Place[]): Place[] {
  const all = places.filter(
    (p, i) => i === 0 || apart(places[i - 1], p) > 0.05
  );
  const kept = all.slice(0, 1);
  let i = 0;
  while (i < all.length - 1) {
    let next = i + 1;
    for (let j = i + 2; j < all.length; j++) {
      if (apart(all[i], all[j]) > STEP_M) break;
      const straight = all
        .slice(i + 1, j)
        .every((p) => offLine(p, all[i], all[j]) < STRAIGHT_M);
      if (!straight) break;
      next = j;
    }
    kept.push(all[next]);
    i = next;
  }
  return kept;
}

/** The corner at `b`, on the way from `a` to `c`, as the points the line
 *  takes round it: itself when it is gentle. */
function corner(a: Place, b: Place, c: Place): Place[] {
  const before = apart(a, b);
  const after = apart(b, c);
  const ux = (b.x - a.x) / before;
  const uy = (b.y - a.y) / before;
  const vx = (c.x - b.x) / after;
  const vy = (c.y - b.y) / after;
  const cross = ux * vy - uy * vx;
  const turn = Math.atan2(cross, ux * vx + uy * vy);
  const turnDeg = Math.abs((turn * 180) / Math.PI);
  if (turnDeg <= CORNER_DEG) return [b];

  const steps = Math.ceil(turnDeg / ARC_STEP_DEG);
  const along = Array.from({ length: steps + 1 }, (_, k) => k / steps);
  if (turnDeg > HAIRPIN_DEG) {
    // Round the point itself, on the side the runner turned towards.
    const side = cross < 0 ? -1 : 1;
    const nx = uy * side;
    const ny = -ux * side;
    return along.map((t) => {
      const angle = Math.PI * t;
      const out = Math.sin(angle) * HAIRPIN_RADIUS_M;
      const over = Math.cos(angle) * HAIRPIN_RADIUS_M;
      return {
        x: b.x + ux * out + nx * over,
        y: b.y + uy * out + ny * over,
        distM: b.distM,
      };
    });
  }
  const radius = Math.min(CORNER_RADIUS_M, before * 0.45, after * 0.45);
  const enter = between(b, a, radius / before);
  const leave = between(b, c, radius / after);
  return along.map((t) =>
    between(between(enter, b, t), between(b, leave, t), t)
  );
}

/** A piece of the route as the points its line is drawn through. */
function trace(places: Place[]): Place[] {
  const kept = straighten(places);
  if (kept.length < 2) return [];
  const rounded = kept.flatMap((b, i) =>
    i === 0 || i === kept.length - 1 ? [b] : corner(kept[i - 1], b, kept[i + 1])
  );
  return rounded.flatMap((b, i) => {
    if (i === 0) return [b];
    const a = rounded[i - 1];
    const steps = Math.min(
      MOST_STEPS,
      Math.max(1, Math.ceil(apart(a, b) / STEP_M))
    );
    return Array.from({ length: steps }, (_, k) =>
      between(a, b, (k + 1) / steps)
    );
  });
}

/** Works the whole line out. `points` is the route in order, its distances
 *  measured (`buildFlyoverTrack`); a break in it is never drawn across. */
export function buildRibbonGeometry(
  points: readonly RibbonPoint[]
): RibbonGeometry {
  const [start] = points;
  const origin = toWorld(start);
  const metre = 1 / (EARTH_M * Math.cos((start.lat * Math.PI) / 180));

  const traced = splitRouteSegments([...points])
    .map((piece) =>
      trace(
        piece.map((p) => ({ ...metresFrom(origin, metre, p), distM: p.distM }))
      )
    )
    .filter((piece) => piece.length > 1);

  const count = traced.reduce((sum, piece) => sum + piece.length, 0);
  const line: RibbonLine = {
    count,
    x: new Float64Array(count),
    y: new Float64Array(count),
    lat: new Float64Array(count),
    lon: new Float64Array(count),
    distM: new Float64Array(count),
  };
  // The four extra pairs a piece has: a round end and a neighbour each way.
  const total = (count + traced.length * 4) * 2;
  const vertices = new Float32Array(total * 4);
  const pointOf =
    count > 0xffff ? new Uint32Array(total) : new Uint16Array(total);
  const pieces: RibbonPiece[] = [];

  let point = 0;
  let vertex = 0;
  const pair = (p: Place, at: number, edge: number) => {
    for (const side of [-edge, edge]) {
      vertices.set([p.x, p.y, p.distM, side], vertex * 4);
      pointOf[vertex] = at;
      vertex++;
    }
  };
  for (const places of traced) {
    const from = point;
    const to = point + places.length - 1;
    const first = vertex;
    const head = places[0];
    const foot = places[places.length - 1];
    // A step out past each end, so the ends know which way they face.
    pair(between(head, places[1], -1), from, 4);
    pair(head, from, 2);
    for (const p of places) {
      line.x[point] = p.x;
      line.y[point] = p.y;
      line.lon[point] = (origin.x + p.x * metre) * 360 - 180;
      line.lat[point] = toLat(origin.y + p.y * metre);
      line.distM[point] = p.distM;
      pair(p, point, 1);
      point++;
    }
    pair(foot, to, 3);
    pair(between(foot, places[places.length - 2], -1), to, 4);
    pieces.push({
      from,
      to,
      fromM: head.distM,
      toM: foot.distM,
      first,
      count: (places.length + 2) * 2,
    });
  }
  return { origin, metre, line, vertices, pointOf, pieces };
}

/** Metres east and south of the line's first point, for a place that is
 *  not one of its own (the ghost's). */
export function onRibbonPlane(
  { origin, metre }: RibbonGeometry,
  place: { lat: number; lon: number }
): { x: number; y: number } {
  return metresFrom(origin, metre, place);
}

/** Where the line is `distM` along the run: the point before it, and how
 *  far on to the next it is. */
export function placeOnRibbon(
  { line }: RibbonGeometry,
  distM: number
): { i: number; t: number } {
  let lo = 0;
  let hi = line.count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (line.distM[mid] <= distM) lo = mid;
    else hi = mid - 1;
  }
  if (lo === line.count - 1) return { i: lo - 1, t: 1 };
  const step = line.distM[lo + 1] - line.distM[lo];
  // A break is a step on the ground and none in distance.
  const t = step > 0 ? (distM - line.distM[lo]) / step : 0;
  return { i: lo, t: Math.max(0, Math.min(1, t)) };
}

/**
 * The ground's height under each point of the line. MapLibre answers 0 for
 * ground whose height tile has not come, or has gone from the view, and a
 * line laid at 0 under a hill at 400 m is drawn somewhere else entirely:
 * such a point keeps the height it had, or takes one from its neighbours.
 */
export function settleHeights(
  asked: ArrayLike<number>,
  known: Float32Array
): Float32Array {
  const n = known.length;
  const heights = new Float32Array(n);
  for (let i = 0; i < n; i++) heights[i] = asked[i] || known[i];
  let last = -1;
  for (let i = 0; i <= n; i++) {
    if (i < n && heights[i] === 0) continue;
    for (let gap = last + 1; gap < i; gap++) {
      if (last < 0) heights[gap] = i < n ? heights[i] : 0;
      else if (i === n) heights[gap] = heights[last];
      else
        heights[gap] =
          heights[last] +
          ((heights[i] - heights[last]) * (gap - last)) / (i - last);
    }
    last = i;
  }
  return heights;
}
