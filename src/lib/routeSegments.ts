/** A flat Firestore-safe route preserves gaps with a flag on the next point. */
export interface RouteCoordinate {
  lat: number;
  lon: number;
  breakBefore?: boolean;
}

export function splitRouteSegments<T extends { breakBefore?: boolean }>(
  points: T[]
): T[][] {
  const segments: T[][] = [];
  for (const point of points) {
    if (segments.length === 0 || point.breakBefore) segments.push([]);
    segments[segments.length - 1].push(point);
  }
  return segments;
}

/**
 * How many points of its trace a saved run keeps (`runDocument`). Enough
 * to draw the route, too coarse to search it again: a best effort can
 * only start and end on a kept point, so on a thinned track a marathon's
 * 1K read 25 s slow and a winding 10K up to 80 s. A run's efforts are
 * saved with it instead, worked out from the full trace, as its splits
 * are.
 */
export const KEPT_ROUTE_POINTS = 500;

/** Keep the point budget and both endpoints of every represented segment.
 * Each piece keeps its two ends and a share of the rest by how many points
 * it had: taken in turn, the first piece used the whole budget and a run
 * with a gap ended in a straight line across the city. If the budget cannot
 * represent all disconnected pieces, omit whole pieces rather than joining
 * across a cut. The share preview uses this exact result. */
export function sampleRoute<T extends RouteCoordinate>(
  points: T[],
  limit: number
): T[] {
  const budget = Math.max(0, Math.floor(limit));
  if (points.length <= budget) return points;
  if (budget < 2) return [];
  const segments = splitRouteSegments(points)
    .filter((segment) => segment.length > 1)
    .slice(0, Math.floor(budget / 2));
  const inner = segments.reduce((sum, { length }) => sum + length - 2, 0);
  const spare = Math.min(inner, budget - segments.length * 2);
  let seen = 0;
  return segments.flatMap((segment) => {
    // Rounded on the running total, so the shares add up to `spare`.
    const before = inner > 0 ? Math.floor((spare * seen) / inner) : 0;
    seen += segment.length - 2;
    const after = inner > 0 ? Math.floor((spare * seen) / inner) : 0;
    const count = 2 + after - before;
    const step = (segment.length - 1) / (count - 1);
    return Array.from(
      { length: count },
      (_, i) => segment[Math.round(i * step)]
    );
  });
}
