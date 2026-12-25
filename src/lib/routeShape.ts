import type { RouteCoordinate } from "./routeSegments";

/**
 * A route as an SVG path in a square, north up. A degree of longitude is
 * shorter than one of latitude everywhere but the equator (0.62 of it in
 * London), so east and west are narrowed to match the ground: drawn degree
 * for degree, a round loop came out as a wide one.
 *
 * Null when there is no line to draw. `box` is the square's side and `pad`
 * the room left inside it for the stroke.
 */
export function routeShapePath(
  points: ReadonlyArray<Pick<RouteCoordinate, "lat" | "lon" | "breakBefore">>,
  box: number,
  pad: number
): string | null {
  const line = points.filter(
    (p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)
  );
  if (line.length < 2) return null;
  const midLat = line.reduce((sum, p) => sum + p.lat, 0) / line.length;
  const narrow = Math.cos((midLat * Math.PI) / 180);
  const xs = line.map((p) => p.lon * narrow);
  const ys = line.map((p) => p.lat);
  const minX = Math.min(...xs);
  const maxY = Math.max(...ys);
  const width = Math.max(...xs) - minX;
  const height = maxY - Math.min(...ys);
  const span = Math.max(width, height);
  if (span === 0) return null;
  const room = box - pad * 2;
  const left = pad + (room - (width / span) * room) / 2;
  const top = pad + (room - (height / span) * room) / 2;
  return line
    .map((p, i) => {
      const x = left + ((xs[i] - minX) / span) * room;
      const y = top + ((maxY - ys[i]) / span) * room;
      return `${i === 0 || p.breakBefore ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
}
