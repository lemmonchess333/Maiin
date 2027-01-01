import { splitRouteSegments, type RouteCoordinate } from "@/lib/routeSegments";

/** The wide route band, a trace beside a result, or a full row of
 * its own. Only the band stretches. The other layouts scale uniformly. */
export type RouteLayout = "band" | "beside" | "center";

/** The drawing's size, in its own units. */
export const ROUTE_SCENE_VIEWBOX = { width: 200, height: 58 } as const;

/** Clear ground at each edge, wide enough for the start ring (r 3.2 with
 *  its stroke) and the widest glow stroke (7) to stay inside. */
export const ROUTE_SCENE_PAD = { x: 10, y: 6 } as const;

export interface RouteSceneGeometry {
  /** One SVG `points` string per unbroken piece of the route. */
  paths: string[];
  start: [number, number];
  finish: [number, number];
}

/** The box beside a card's figure: near enough square that a loop, a
 *  there-and-back and a point-to-point each keep the shape they had. */
export const ROUTE_BESIDE_VIEWBOX = { width: 200, height: 96 } as const;

/**
 * `beside` draws the route in its own proportions, at the right of its box
 * and on its foot, as the lift drawings stand. Stretched to fill a wide
 * band, every route came out as the same flat ribbon.
 */
export function routeSceneGeometry(
  preview: RouteCoordinate[],
  layout: RouteLayout = "band"
): RouteSceneGeometry {
  const lats = preview.map((p) => p.lat);
  const lons = preview.map((p) => p.lon);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const rLat = maxLat - minLat || 0.001;
  const rLon = maxLon - minLon || 0.001;
  const proportional = layout !== "band";
  const box = proportional ? ROUTE_BESIDE_VIEWBOX : ROUTE_SCENE_VIEWBOX;
  const pad = proportional ? ROUTE_SCENE_PAD.y : ROUTE_SCENE_PAD.x;
  let w: number = box.width - 2 * pad;
  let h: number = box.height - 2 * ROUTE_SCENE_PAD.y;
  let left: number = pad;
  let top: number = ROUTE_SCENE_PAD.y;
  if (proportional) {
    const centered = layout === "center";
    // A degree of longitude is shorter than one of latitude away from the
    // equator, by the cosine of the latitude.
    const across =
      (centered ? maxLon - minLon : rLon) *
      Math.cos((((minLat + maxLat) / 2) * Math.PI) / 180);
    const tall = centered ? maxLat - minLat : rLat;
    const scale = across || tall ? Math.min(w / across, h / tall) : 0;
    // A route with its own row sits centrally. Beside a figure it still
    // aligns with the right edge and the foot of the figure.
    const anchor = centered ? 0.5 : 1;
    left += (w - across * scale) * anchor;
    top += (h - tall * scale) * anchor;
    w = across * scale;
    h = tall * scale;
  }
  const toXY = (p: { lat: number; lon: number }): [number, number] => [
    ((p.lon - minLon) / rLon) * w + left,
    (1 - (p.lat - minLat) / rLat) * h + top,
  ];
  return {
    paths: splitRouteSegments(preview)
      .filter((segment) => segment.length > 1)
      .map((segment) => segment.map((p) => toXY(p).join(",")).join(" ")),
    start: toXY(preview[0]),
    finish: toXY(preview[preview.length - 1]),
  };
}
