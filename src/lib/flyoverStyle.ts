/**
 * The flyover's map: OpenFreeMap's own data in the light the run had
 * (`flyover/light.ts`), with the city's buildings standing up. One look in
 * both themes, as a film has: it plays on the fixed dark stage (`--stage`),
 * and its video is the same whoever watches it.
 *
 * It is a style of our own rather than the light or dark basemap
 * (`basemapStyle`), because neither carries buildings, and because it
 * draws no words: no glyphs or sprites to load, so the flight starts
 * sooner, and nothing to read but the run. The credit comes from the
 * source's TileJSON, as every map's does (`addBasemapCredit`).
 */
import type {
  ExpressionSpecification,
  FillExtrusionLayerSpecification,
  HillshadeLayerSpecification,
  StyleSpecification,
} from "maplibre-gl";
import type { FlightLight } from "@/lib/flyover/light";

/** OpenFreeMap's vector tiles, the data under both basemap styles. */
export const FLYOVER_TILES = "https://tiles.openfreemap.org/planet";

export const FLYOVER_BUILDINGS_ID = "flyover-buildings";
export const FLYOVER_SHADOWS_ID = "flyover-shadows";

/** A road's width by zoom: thin over the whole route, a real street once
 *  the camera is down beside the runner. */
const roadWidth = (far: number, near: number): ExpressionSpecification => [
  "interpolate",
  ["exponential", 1.4],
  ["zoom"],
  11,
  far,
  17,
  near,
];

/** How solid the city is, by zoom: there within a tenth of a second as the
 *  camera comes down. It cannot grow out of the ground instead: MapLibre
 *  works a building's height out at whole zooms only. */
const solid = (from: number, most: number): ExpressionSpecification => [
  "interpolate",
  ["linear"],
  ["zoom"],
  from,
  0,
  from + 0.15,
  most,
];

/**
 * The buildings. They are in the style from the start: MapLibre cuts each
 * tile into closer ones with only the layers it has at that moment, and
 * added once the map was up they were missing wherever it had already
 * looked, which is where the run starts and ends.
 */
const buildings = ({
  light,
  cityFrom,
}: FlyoverScene): FillExtrusionLayerSpecification => ({
  id: FLYOVER_BUILDINGS_ID,
  type: "fill-extrusion",
  source: "basemap",
  "source-layer": "building",
  minzoom: cityFrom,
  filter: ["!", ["has", "hide_3d"]],
  paint: {
    "fill-extrusion-color": [
      "interpolate",
      ["linear"],
      ["coalesce", ["get", "render_height"], 8],
      0,
      light.walls[0],
      40,
      light.walls[1],
      110,
      light.walls[2],
      220,
      light.walls[3],
    ],
    "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8],
    "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
    // Anything less than all of it and MapLibre draws the whole city twice.
    "fill-extrusion-opacity": solid(cityFrom, 1),
    "fill-extrusion-vertical-gradient": true,
  },
});

/** Shorter than this and the sun is behind the houses across the road. */
const SHADOWS_FROM_DEG = 3;
/** By zoom: gone before the camera is up over the whole route. From there
 *  they are a pixel or two each, and the city drawn twice over for them was
 *  more than half the work of a picture that stays up. */
const SHADOWS_ZOOM = { from: 14, full: 14.6 };
/** How long a shadow gets, times its building's height. */
const LONGEST_SHADOW = 3;

/**
 * The buildings' shadows: the buildings again, dark, and `cityPatch.ts` lays
 * them down. What they are moved by is the slide of a metre of height, in
 * pixels, which doubles with each zoom level as the ground does.
 */
export function flyoverShadows(
  scene: FlyoverScene
): FillExtrusionLayerSpecification {
  const { light, lat } = scene;
  const { azimuth, altitude } = light.sun;
  const slide = Math.min(
    LONGEST_SHADOW,
    1 / Math.tan((altitude * Math.PI) / 180)
  );
  const away = ((azimuth + 180) * Math.PI) / 180;
  const at = (zoom: number): ExpressionSpecification => {
    const metrePx =
      (512 * 2 ** zoom) / (40_030_174 * Math.cos((lat * Math.PI) / 180));
    return [
      "literal",
      [
        Math.sin(away) * slide * metrePx,
        // Down the map is south.
        -Math.cos(away) * slide * metrePx,
      ],
    ];
  };
  const { paint, ...city } = buildings(scene);
  const layer: FillExtrusionLayerSpecification = {
    ...city,
    id: FLYOVER_SHADOWS_ID,
    minzoom: SHADOWS_ZOOM.from,
    paint: {
      "fill-extrusion-color": "#0A0A14",
      "fill-extrusion-opacity": [
        "interpolate",
        ["linear"],
        ["zoom"],
        SHADOWS_ZOOM.from,
        0,
        SHADOWS_ZOOM.full,
        0.4,
      ],
      "fill-extrusion-height": paint?.["fill-extrusion-height"],
      "fill-extrusion-base": 0,
      "fill-extrusion-translate-anchor": "map",
      "fill-extrusion-translate": [
        "interpolate",
        ["exponential", 2],
        ["zoom"],
        10,
        at(10),
        20,
        at(20),
      ],
    },
  };
  return layer;
}

/** How the sun shades the hills. */
export const flyoverHillshade = (
  light: FlightLight
): HillshadeLayerSpecification["paint"] => ({
  "hillshade-illumination-direction": light.sun.azimuth,
  "hillshade-illumination-anchor": "map",
  "hillshade-exaggeration": 0.55,
  "hillshade-shadow-color": light.high,
  "hillshade-highlight-color": light.glow,
  "hillshade-accent-color": light.ground,
});

export interface FlyoverScene {
  light: FlightLight;
  /** Where the run is: shadows are as long as its metres are. */
  lat: number;
  /** The run stands on its own hills (`applyFlyoverTerrain`). */
  hills: boolean;
  /** The zoom the city stands from (`cityFromZoom`). */
  cityFrom: number;
}

/** Built once for a flight and not touched again: over hills, one change
 *  to it draws all the ground afresh. */
export function flyoverStyle(scene: FlyoverScene): StyleSpecification {
  const { light, hills } = scene;
  const source = "basemap";
  const line = { "line-cap": "round", "line-join": "round" } as const;
  return {
    version: 8,
    // The most detailed tiles there are (zoom 14): a 10 km run through
    // central London, about as dense as a map gets, took 6 MB. The level
    // above took 1.7 MB and stood no towers up.
    sources: { [source]: { type: "vector", url: FLYOVER_TILES } },
    // The haze over hills if ours cannot be written into them
    // (`cityPatch.ts`). Nothing reads it over flat ground.
    ...(hills && {
      sky: {
        "sky-color": light.high,
        "horizon-color": light.horizon,
        "fog-color": light.horizon,
        "sky-horizon-blend": 0.35,
        "horizon-fog-blend": 0.8,
        "fog-ground-blend": 0.5,
      },
    }),
    light: {
      anchor: "map",
      color: light.sunlight,
      intensity: light.sunPower,
      // A sun on the horizon would leave every roof black.
      position: [1, light.sun.azimuth, 90 - Math.max(18, light.sun.altitude)],
    },
    layers: [
      {
        id: "ground",
        type: "background",
        paint: { "background-color": light.ground },
      },
      {
        id: "landcover",
        type: "fill",
        source,
        "source-layer": "landcover",
        filter: ["match", ["get", "class"], ["wood", "grass"], true, false],
        paint: {
          "fill-color": [
            "match",
            ["get", "class"],
            "wood",
            light.wood,
            light.grass,
          ],
          // From high up there is no telling a wood from a field, and in
          // full they are a camouflage the line is lost in.
          "fill-opacity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            11.5,
            0.45,
            13,
            0.9,
          ],
        },
      },
      {
        id: "park",
        type: "fill",
        source,
        "source-layer": "park",
        paint: { "fill-color": light.grass, "fill-opacity": 0.85 },
      },
      {
        id: "waterway",
        type: "line",
        source,
        "source-layer": "waterway",
        filter: ["!=", ["get", "brunnel"], "tunnel"],
        layout: line,
        paint: { "line-color": light.water, "line-width": roadWidth(0.6, 6) },
      },
      {
        id: "water",
        type: "fill",
        source,
        "source-layer": "water",
        filter: ["!=", ["get", "brunnel"], "tunnel"],
        paint: { "fill-color": light.water },
      },
      {
        id: "path",
        type: "line",
        source,
        "source-layer": "transportation",
        minzoom: 13,
        filter: [
          "match",
          ["get", "class"],
          ["path", "pedestrian", "track"],
          true,
          false,
        ],
        layout: line,
        paint: { "line-color": light.path, "line-width": roadWidth(0.4, 3) },
      },
      {
        id: "road-minor",
        type: "line",
        source,
        "source-layer": "transportation",
        minzoom: 12,
        filter: [
          "match",
          ["get", "class"],
          ["minor", "service", "tertiary"],
          true,
          false,
        ],
        layout: line,
        paint: {
          "line-color": light.roadMinor,
          "line-width": roadWidth(0.8, 11),
        },
      },
      {
        id: "road-major",
        type: "line",
        source,
        "source-layer": "transportation",
        filter: [
          "match",
          ["get", "class"],
          ["motorway", "trunk", "primary", "secondary"],
          true,
          false,
        ],
        layout: line,
        paint: {
          "line-color": light.roadMajor,
          "line-width": roadWidth(1.2, 18),
        },
      },
      // Shadows are laid on flat ground, and would hang over a hill's.
      ...(!hills && light.sun.altitude >= SHADOWS_FROM_DEG
        ? [flyoverShadows(scene)]
        : []),
      buildings(scene),
    ],
  };
}

/** Lowest of what the hills' shading goes under (`applyFlyoverTerrain`):
 *  it shades the land, not the roads on it. */
export const FLYOVER_ROADS_FROM = "path";
