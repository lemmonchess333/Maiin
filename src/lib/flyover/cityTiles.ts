/**
 * Which tiles the flight reads. Left to itself MapLibre reads most of a
 * tilted view from tiles further out, and only the closest have the city's
 * buildings in them, so the towers went as the camera rose to rest over the
 * route.
 */
import type * as maplibregl from "maplibre-gl";

type TileZoom = NonNullable<maplibregl.Source["calculateTileZoom"]>;

/** OpenFreeMap's tiles have whole buildings at 14, blocks of them all as
 *  low as each other at 13, and none at 12. Each is asked for this far off,
 *  in times the distance to what the camera looks at: the route is in the
 *  first, and the second goes on into the haze. */
const CITY: readonly (readonly [reach: number, tiles: number])[] = [
  [1.2, 14],
  [2.4, 13],
];
/** Looked at from above is no more tilted than this. Over the whole route the
 *  camera is as low as it flies, so what tells it there is how far up it is:
 *  within this of the zoom it rests at. */
const MOST_TILT = { flying: 60, resting: 72 };
const ABOUT_REST = 0.5;

/** The city stands from this zoom on down: a 10 km loop, seen whole, is a
 *  city it was run in and not a street plan. It is the ground a screen can
 *  show and still draw the buildings on, so a small phone has the same
 *  city, seen from further up. */
export const cityFromZoom = (width: number, height: number): number =>
  12.6 + Math.log2((width * height) / (393 * 852)) / 2;

/** `usual`, and the city under the whole route when it is looked at from
 *  above. In flight the near city is all there already, and the far one is
 *  haze. Over the route it is three times the buildings of a frame in
 *  flight, at half as many frames, and most of them have just been flown
 *  over. */
export const withTheCity =
  (usual: TileZoom, cityFrom: number, restZoom: () => number): TileZoom =>
  (zoom, across, down, toCentre, lens) => {
    const most =
      zoom < restZoom() + ABOUT_REST ? MOST_TILT.resting : MOST_TILT.flying;
    const fromAbove = down > toCentre * Math.cos((most * Math.PI) / 180);
    const asked = usual(zoom, across, down, toCentre, lens);
    if (zoom < cityFrom || !fromAbove) return asked;
    const off = Math.hypot(across, down) / toCentre;
    const city = CITY.find(([reach]) => off < reach);
    return Math.max(asked, city?.[1] ?? 0);
  };

/** `restZoom` is asked for each time: another speed is another film. */
export function keepTheCity(
  map: maplibregl.Map,
  cityFrom: number,
  restZoom: () => number
) {
  // MapLibre's own two numbers, for its own rule to add to.
  map.setSourceTileLodParams(9.314, 3, "basemap");
  const source = map.getSource("basemap");
  if (source?.calculateTileZoom)
    source.calculateTileZoom = withTheCity(
      source.calculateTileZoom,
      cityFrom,
      restZoom
    );
}
