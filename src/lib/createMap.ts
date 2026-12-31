/**
 * Every map is made and closed here.
 *
 * MapLibre 6 no longer throws when the phone will not give it WebGL2 to draw
 * with. It logs, hands back a half-made map, and throws later, from
 * `remove()`. On the run screen that is the press of Start, which closes the
 * setup map: a component's boundary does not catch what its own clean-up
 * throws, so the fault passed RunMapLazy's and took the recorder down with
 * it, leaving a run at 0:00 (owner's phone, 30 December 2026). So a map that
 * could not start is taken back and thrown here, where each caller already
 * has what it shows instead, and closing one never throws.
 *
 * basemap.test.ts holds every map to this file.
 */
import { Map as MapLibreMap, type MapOptions } from "maplibre-gl";
import { logger } from "@/lib/logger";

/** A MapLibre map. Throws when the device has no WebGL2 for it. */
export function createMap(
  options: MapOptions & { container: HTMLElement }
): MapLibreMap {
  const map = new MapLibreMap(options);
  // Typed as always there; missing on a map that found no WebGL2.
  if (map.painter as unknown) return map;
  const { container } = options;
  container
    .querySelectorAll(
      ":scope > .maplibregl-canvas-container, :scope > .maplibregl-control-container"
    )
    .forEach((el) => el.remove());
  container.classList.remove("maplibregl-map");
  throw new Error("The map could not start: no WebGL2 to draw with");
}

/** Closes a map. One that will not close is left, never thrown. */
export function removeMap(map: MapLibreMap): void {
  try {
    map.remove();
  } catch (err) {
    logger.warn("[createMap] a map did not close cleanly", err);
  }
}
