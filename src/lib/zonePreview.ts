import type { RouteCoordinate } from "@/lib/routeSegments";

/** The world's width in pixels at a zoom, on MapLibre's 512 px tiles. */
const worldAt = (zoom: number) => 512 * 2 ** zoom;

/** A place on the web's square map of the world, 0 to 1 each way. */
function onWorld({ lat, lon }: Pick<RouteCoordinate, "lat" | "lon">) {
  const turn = Math.sin((lat * Math.PI) / 180);
  return {
    x: lon / 360 + 0.5,
    y: 0.5 - Math.log((1 + turn) / (1 - turn)) / (4 * Math.PI),
  };
}

/**
 * A run's trace as an SVG path in a map's own pixels at `zoom`, from its
 * first point at 0,0: moving the map then only moves the path. A gap in the
 * trace is a gap in the path.
 */
export function tracePath(
  trace: readonly RouteCoordinate[],
  zoom: number
): string {
  if (trace.length < 2) return "";
  const world = worldAt(zoom);
  const start = onWorld(trace[0]);
  return trace
    .map((point, i) => {
      const { x, y } = onWorld(point);
      const pen = i === 0 || point.breakBefore ? "M" : "L";
      return `${pen}${((x - start.x) * world).toFixed(1)} ${((y - start.y) * world).toFixed(1)}`;
    })
    .join("");
}

/** Everything but a circle round 0,0, as a clip (`evenodd`). */
export function outsideCircle(r: number): string {
  const far = 5000;
  const edge = r.toFixed(1);
  return `M${-far} ${-far}H${far}V${far}H${-far}ZM${edge} 0A${edge} ${edge} 0 1 0 -${edge} 0A${edge} ${edge} 0 1 0 ${edge} 0Z`;
}

export const ZONE_SIZES = [200, 500, 750, 1000] as const;

/** A zone's size by the name it is picked by: one of the four above, in
 *  metres for everyone, as the first and last 200 m are. */
export const zoneSizeLabel = (radiusM: number) =>
  radiusM === 1000 ? "1 km" : `${radiusM} m`;

const NAMES = ["Home", "Work", "Gym"];
/** The name a new zone starts with: the first of the usual three this
 *  person has not used, and none after that. */
export const nextZoneName = (taken: readonly string[]) =>
  NAMES.find(
    (name) => !taken.some((t) => t.trim().toLowerCase() === name.toLowerCase())
  ) ?? "";
