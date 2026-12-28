/** A place and how far round it, in metres. */
export interface MapCircle {
  lat: number;
  lon: number;
  radiusM: number;
}

const METRES_A_DEGREE = 111_320;
const SIDES = 72;

/** A circle on the ground, to the map's own scale, as a ring of points. */
export function circleRing({ lat, lon, radiusM }: MapCircle) {
  const up = radiusM / METRES_A_DEGREE;
  const across = up / Math.cos((lat * Math.PI) / 180);
  return Array.from({ length: SIDES + 1 }, (_, i): [number, number] => {
    const turn = (i / SIDES) * 2 * Math.PI;
    return [lon + across * Math.cos(turn), lat + up * Math.sin(turn)];
  });
}

/** The circle as a map source's data; nothing for a circle closed to 0. */
export function circleData(circle: MapCircle | null) {
  return {
    type: "FeatureCollection" as const,
    features:
      circle && circle.radiusM > 0
        ? [
            {
              type: "Feature" as const,
              geometry: {
                type: "Polygon" as const,
                coordinates: [circleRing(circle)],
              },
              properties: {},
            },
          ]
        : [],
  };
}

/** Metres a pixel covers at the equator at zoom 0, on MapLibre's 512 px
 *  tiles. */
const METRES_A_PIXEL = 78_271.5;

/** The zoom at which a circle is drawn `px` pixels from its middle to its
 *  edge, no closer than `closest`. */
export function zoomForCircle(
  { lat, radiusM }: Pick<MapCircle, "lat" | "radiusM">,
  px: number,
  closest: number
): number {
  if (!(radiusM > 0)) return closest;
  const zoom = Math.log2(
    (METRES_A_PIXEL * Math.cos((lat * Math.PI) / 180) * px) / radiusM
  );
  return Math.min(closest, Math.max(2, zoom));
}
