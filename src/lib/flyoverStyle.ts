/**
 * The flyover's map: OpenFreeMap's own data drawn at dusk, with the city's
 * buildings standing up. One look in both themes, as a film has: it plays
 * on the fixed dark stage (`--stage`), and its video is the same whoever
 * watches it.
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
  StyleSpecification,
} from "maplibre-gl";

/** OpenFreeMap's vector tiles, the data under both basemap styles. */
export const FLYOVER_TILES = "https://tiles.openfreemap.org/planet";

/** The line's own colours on the dusk: the run's coral, lit, and the warm
 *  light just behind the runner. */
export const FLYOVER_INK = {
  trail: "#FF5D7A",
  tip: "#FFD27A",
  runner: "#FFFFFF",
} as const;

const GROUND = "#2A2350";
const GREEN = "#2B4A5A";
const WATER = "#9B65A6";
const ROAD_MAJOR = "#7A63B8";
const ROAD_MINOR = "#463B7C";
const PATH = "#5A4C93";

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

/** A building's height by zoom: flat on the ground where the tiles start
 *  to hold buildings, and all there half a level closer. */
const risen = (property: string, without: number): ExpressionSpecification => [
  "interpolate",
  ["linear"],
  ["zoom"],
  13,
  0,
  13.5,
  ["coalesce", ["get", property], without],
];

/**
 * The buildings. They are in the style from the start: MapLibre cuts each
 * tile into closer ones with only the layers it has at that moment, and
 * added once the map was up they were missing wherever it had already
 * looked, which is where the run starts and ends. They grow out of the
 * ground as the camera comes down, so a city does not blink out as it
 * leaves.
 */
const BUILDINGS: FillExtrusionLayerSpecification = {
  id: "flyover-buildings",
  type: "fill-extrusion",
  source: "basemap",
  "source-layer": "building",
  minzoom: 13,
  filter: ["!", ["has", "hide_3d"]],
  paint: {
    "fill-extrusion-color": [
      "interpolate",
      ["linear"],
      ["coalesce", ["get", "render_height"], 8],
      0,
      "#6A5CB8",
      40,
      "#8F78D2",
      110,
      "#D99AD0",
      220,
      "#FFC39C",
    ],
    "fill-extrusion-height": risen("render_height", 8),
    "fill-extrusion-base": risen("render_min_height", 0),
    "fill-extrusion-opacity": 0.93,
    "fill-extrusion-vertical-gradient": true,
  },
};

export function flyoverStyle(): StyleSpecification {
  const source = "basemap";
  const line = { "line-cap": "round", "line-join": "round" } as const;
  return {
    version: 8,
    // The most detailed tiles there are (zoom 14): a 10 km run through
    // central London, about as dense as a map gets, took 6 MB. The level
    // above took 1.7 MB and stood no towers up.
    sources: { [source]: { type: "vector", url: FLYOVER_TILES } },
    sky: {
      "sky-color": "#3B2F80",
      "horizon-color": "#FF9D6E",
      "fog-color": "#A95F8F",
      "sky-horizon-blend": 0.75,
      "horizon-fog-blend": 0.7,
      "fog-ground-blend": 0.55,
    },
    light: {
      anchor: "map",
      color: "#FFC9A0",
      intensity: 0.4,
      position: [1.4, 265, 55],
    },
    layers: [
      {
        id: "ground",
        type: "background",
        paint: { "background-color": GROUND },
      },
      {
        id: "landcover",
        type: "fill",
        source,
        "source-layer": "landcover",
        filter: ["match", ["get", "class"], ["wood", "grass"], true, false],
        paint: { "fill-color": GREEN, "fill-opacity": 0.6 },
      },
      {
        id: "park",
        type: "fill",
        source,
        "source-layer": "park",
        paint: { "fill-color": GREEN, "fill-opacity": 0.75 },
      },
      {
        id: "waterway",
        type: "line",
        source,
        "source-layer": "waterway",
        filter: ["!=", ["get", "brunnel"], "tunnel"],
        layout: line,
        paint: { "line-color": WATER, "line-width": roadWidth(0.6, 6) },
      },
      {
        id: "water",
        type: "fill",
        source,
        "source-layer": "water",
        filter: ["!=", ["get", "brunnel"], "tunnel"],
        paint: { "fill-color": WATER },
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
        paint: { "line-color": PATH, "line-width": roadWidth(0.4, 3) },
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
        paint: { "line-color": ROAD_MINOR, "line-width": roadWidth(0.8, 11) },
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
        paint: { "line-color": ROAD_MAJOR, "line-width": roadWidth(1.2, 18) },
      },
      BUILDINGS,
    ],
  };
}

/** Lowest of what the hills' shading goes under (`applyFlyoverTerrain`):
 *  it shades the land, not the roads on it. */
export const FLYOVER_ROADS_FROM = "path";
