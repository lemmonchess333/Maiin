import { useEffect, useRef, useState, type RefObject } from "react";
import * as maplibregl from "maplibre-gl";
import "@/lib/maplibreWorker";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  TERRAIN_DEM_SOURCE_ID,
  addBasemapCredit,
  applyFlyoverTerrain,
} from "@/lib/basemap";
import {
  FLYOVER_INK,
  FLYOVER_ROADS_FROM,
  flyoverStyle,
} from "@/lib/flyoverStyle";
import { addPlainRibbon } from "@/lib/flyover/plainRibbon";
import { RibbonLayer, type RunRibbon } from "@/lib/flyover/ribbonLayer";
import type { FlightView, PlannedFlight } from "@/lib/flyover/flight";
import { logger } from "@/lib/logger";

/** A route this hilly, metres from its lowest point to its highest, stands
 *  on the real hills, with whatever town is on them. A flatter one has
 *  nothing to show for the tiles. */
const HILLS_FROM_M = 60;
/** A phone's third pixel is lost on a moving map, and costs twice the work. */
const MAX_PIXEL_RATIO = 2;

interface FlyoverMapOptions {
  containerRef: RefObject<HTMLDivElement | null>;
  flight: PlannedFlight;
  /** Reduce Motion: nothing on the map moves by itself. */
  still: boolean;
  /** Where the camera is before the first frame is drawn. */
  openingView: () => FlightView;
  /** The map is drawn and the run is on it, before it is shown. */
  onDrawn: () => void;
  /** There is no WebGL to draw a map with. */
  onFail: () => void;
}

/**
 * The flyover's map, made once for as long as the flight is up: the city
 * and its hills, and the run on them. What it holds is handed back as refs,
 * for a frame loop that outlives a render.
 */
export function useFlyoverMap(options: FlyoverMapOptions): {
  mapRef: RefObject<maplibregl.Map | null>;
  ribbonRef: RefObject<RunRibbon | null>;
  /** The map has drawn, and the flight can start. */
  ready: boolean;
} {
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ribbonRef = useRef<RunRibbon | null>(null);
  const [ready, setReady] = useState(false);
  /** Which map this is, counted up for a new one. */
  const [made, setMade] = useState(0);
  /* Read as the map is made and as it draws, never watched: a new callback
     must not make the map again and start the flight over. */
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const { flight, containerRef } = options;
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const { track, cruiseMps } = flight;
    const { still, openingView } = latest.current;
    const view = openingView();

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container,
        style: flyoverStyle(),
        ...view,
        maxPitch: 68,
        attributionControl: false,
        interactive: true,
        pixelRatio: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
        // The nearest tiles there are, stretched, not cut into four closer
        // ones and read again: the camera rises and falls across the zoom
        // where that happens, and a tile being read is a hole in the city.
        zoomLevelsToOverscale: 8,
        // The flight comes back over ground it has flown.
        maxTileCacheZoomLevels: 20,
        // Retain WebGL drawing buffer so 9:16 flyover video export composites crisp frames.
        canvasContextAttributes: { preserveDrawingBuffer: true },
      });
    } catch (error) {
      // No WebGL to draw with. The page under this is whole without it.
      logger.warn("[RunFlyover] map not made", error);
      latest.current.onFail();
      return;
    }
    // The constructor takes no padding, and added with the first frame of
    // the flight it threw the runner 90 px up the screen.
    map.jumpTo(view);
    mapRef.current = map;
    const removeCredit = addBasemapCredit(map, "top-right");

    const hills = track.reliefM >= HILLS_FROM_M;
    const ribbon = new RibbonLayer(track.points, {
      ink: FLYOVER_INK,
      cruiseMps,
      still,
    });
    const onStyle = () => {
      // Not a setting MapLibre documents: it reads a stretched tile again
      // at every zoom for the sake of its labels, and there are none.
      const source = map.getSource("basemap") as
        { reparseOverscaled?: boolean } | undefined;
      if (source?.reparseOverscaled) source.reparseOverscaled = false;
    };
    const onLoad = () => {
      map.addLayer(ribbon);
      if (ribbon.failed) {
        // A line of the map's own, which hills with buildings on them hide.
        map.removeLayer(ribbon.id);
        ribbonRef.current = addPlainRibbon(map, track, FLYOVER_INK);
      } else {
        ribbonRef.current = ribbon;
        if (hills) layGround(map, true);
      }
      latest.current.onDrawn();
      setReady(true);
    };
    // A phone short of memory takes the drawing away from an app left in
    // the background. MapLibre brings its layers back, without ours and
    // with the hills still holding the pictures that went, so the flight
    // goes on over a new map from where it was.
    const onRestored = () => {
      setReady(false);
      setMade((n) => n + 1);
    };
    const onError = (e: maplibregl.ErrorEvent) => {
      if ((e as { sourceId?: string }).sourceId === TERRAIN_DEM_SOURCE_ID)
        layGround(map, false);
    };
    map.on("style.load", onStyle);
    map.on("webglcontextrestored", onRestored);
    map.on("error", onError);
    if (map.loaded()) onLoad();
    else map.once("load", onLoad);

    return () => {
      removeCredit();
      map.remove();
      mapRef.current = null;
      ribbonRef.current = null;
    };
  }, [flight, containerRef, made]);

  return { mapRef, ribbonRef, ready };
}

/** The land as it really rises, under the city. No height tiles, no hills:
 *  the city stands on the flat, and nothing is said. */
function layGround(map: maplibregl.Map, hills: boolean) {
  applyFlyoverTerrain(map, {
    enabled: hills,
    darkMode: true,
    beforeLayerId: FLYOVER_ROADS_FROM,
  });
}
