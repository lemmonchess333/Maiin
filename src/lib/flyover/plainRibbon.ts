/**
 * The run drawn with MapLibre's own layers, for a phone whose graphics
 * driver will not take ours (`ribbonLayer.ts`): one line and a dot. Its
 * data goes to a worker and back on every change, so it is moved ten times
 * a second and no more, and it is only used over flat ground, where a line
 * over the buildings is still drawn whole.
 */
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";
import { sampleFlyover, trailTo, type FlyoverTrack } from "@/lib/runFlyover";
import type { RibbonInk, RunRibbon } from "./ribbonLayer";

const SOURCE_ID = "flyover-run-plain";
const EVERY_MS = 100;

const point = (part: string, lon: number, lat: number) => ({
  type: "Feature" as const,
  geometry: { type: "Point" as const, coordinates: [lon, lat] },
  properties: { part },
});

export function addPlainRibbon(
  map: MapLibreMap,
  track: FlyoverTrack,
  ink: Omit<RibbonInk, "best">
): RunRibbon {
  let headM = 0;
  let ghost: { lat: number; lon: number } | null = null;
  let drawnAt = -Infinity;
  let waiting: ReturnType<typeof setTimeout> | null = null;

  const data = () => {
    const progress = headM / track.totalDistM;
    const { lon, lat } = sampleFlyover(track, progress);
    return {
      type: "FeatureCollection" as const,
      features: [
        {
          type: "Feature" as const,
          geometry: {
            type: "MultiLineString" as const,
            coordinates: trailTo(track, progress),
          },
          properties: { part: "trail" },
        },
        ...(ghost ? [point("ghost", ghost.lon, ghost.lat)] : []),
        point("runner", lon, lat),
      ],
    };
  };
  const draw = () => {
    waiting = null;
    drawnAt = performance.now();
    map.getSource<GeoJSONSource>(SOURCE_ID)?.setData(data());
  };
  const drawNow = () => {
    if (waiting !== null) clearTimeout(waiting);
    draw();
  };
  const change = () => {
    if (waiting !== null) return;
    const due = drawnAt + EVERY_MS - performance.now();
    if (due <= 0) draw();
    else waiting = setTimeout(draw, due);
  };

  map.on("remove", () => {
    if (waiting !== null) clearTimeout(waiting);
  });
  map.addSource(SOURCE_ID, { type: "geojson", data: data() });
  for (const [id, width, blur, opacity] of [
    ["glow", 22, 18, 0.7],
    ["line", 6.5, 0, 1],
  ] as const)
    map.addLayer({
      id: `${SOURCE_ID}-${id}`,
      type: "line",
      source: SOURCE_ID,
      filter: ["==", ["get", "part"], "trail"],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ink.trail,
        "line-width": width,
        "line-blur": blur,
        "line-opacity": opacity,
      },
    });
  for (const [part, color, edge, opacity] of [
    ["ghost", ink.trail, ink.runner, 0.45],
    ["runner", ink.runner, ink.trail, 1],
  ] as const)
    map.addLayer({
      id: `${SOURCE_ID}-${part}`,
      type: "circle",
      source: SOURCE_ID,
      filter: ["==", ["get", "part"], part],
      paint: {
        "circle-radius": part === "runner" ? 8 : 6,
        "circle-color": color,
        "circle-opacity": opacity,
        "circle-stroke-color": edge,
        "circle-stroke-width": part === "runner" ? 3.5 : 2,
        "circle-stroke-opacity": part === "runner" ? 1 : 0.6,
      },
    });

  return {
    moveTo(distM) {
      headM = distM;
      change();
    },
    showGhost(place) {
      const leaves = ghost !== null && place === null;
      ghost = place;
      // Out of a video from its first frame, not from the next tenth.
      if (leaves) drawNow();
      else change();
    },
    cut: drawNow,
  };
}
