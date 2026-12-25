import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import * as maplibregl from "maplibre-gl";
import "@/lib/maplibreWorker";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  TERRAIN_DEM_SOURCE_ID,
  addBasemapCredit,
  applyFlyoverTerrain,
} from "@/lib/basemap";
import {
  FLYOVER_BUILDINGS_ID,
  FLYOVER_ROADS_FROM,
  FLYOVER_SHADOWS_ID,
  flyoverHillshade,
  flyoverStyle,
} from "@/lib/flyoverStyle";
import { patchCity } from "@/lib/flyover/cityPatch";
import { cityFromZoom, keepTheCity } from "@/lib/flyover/cityTiles";
import { addPlainRibbon } from "@/lib/flyover/plainRibbon";
import {
  EFFECTS,
  LEAST_PIXEL_RATIO,
  QualityWatch,
} from "@/lib/flyover/quality";
import { RibbonLayer, type RunRibbon } from "@/lib/flyover/ribbonLayer";
import { SkyLayer } from "@/lib/flyover/skyLayer";
import type { FlightView, PlannedFlight } from "@/lib/flyover/flight";
import { LENS_DEG, UNDER_TITLE_PX } from "@/lib/flyover/framing";
import { HILLS_FROM_M } from "@/lib/flyover/moments";
import { LINE, type FlightLight } from "@/lib/flyover/light";
import { logger } from "@/lib/logger";

/** A phone's third pixel is lost on a moving map, and costs twice the work. */
const MAX_PIXEL_RATIO = 2;

interface FlyoverMapOptions {
  /** Filled here, and emptied when the map goes: what the flight moves, for
   *  a frame loop that outlives a render. */
  mapRef: RefObject<maplibregl.Map | null>;
  ribbonRef: RefObject<RunRibbon | null>;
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
 * and its hills, and the run on them.
 */
export function useFlyoverMap(options: FlyoverMapOptions): {
  /** The map has drawn, and the flight can start. */
  ready: boolean;
  /** A frame of the flight took this long, ms: a phone that falls behind
   *  has less of the light to draw. */
  onFlightFrame: (gapMs: number) => void;
} {
  const [ready, setReady] = useState(false);
  /** Which map this is, counted up for a new one. */
  const [made, setMade] = useState(0);
  /** What this phone can carry, for as long as the flight is up. */
  const [watch] = useState(() => new QualityWatch());
  const applyQuality = useRef<() => void>(() => {});
  const onFlightFrame = useCallback(
    (gapMs: number) => {
      if (watch.fly(gapMs)) applyQuality.current();
    },
    [watch]
  );
  useEffect(() => {
    if (ready) return;
    let last = 0;
    let frame = requestAnimationFrame(function wait(at) {
      if (last > 0) watch.rest(at - last);
      last = at;
      frame = requestAnimationFrame(wait);
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, watch]);
  /* Read as the map is made and as it draws, never watched: a new callback
     must not make the map again and start the flight over. */
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const { flight, containerRef, mapRef, ribbonRef } = options;
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const { track, clock, light } = flight;
    const { still, openingView } = latest.current;
    const view = openingView();
    const lat = track.points[0].lat;
    // A flatter route has nothing to show for the height tiles.
    const hills = track.reliefM >= HILLS_FROM_M;
    const cityFrom = cityFromZoom(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container,
        style: flyoverStyle({ light, lat, hills, cityFrom }),
        ...view,
        maxPitch: 75,
        attributionControl: false,
        interactive: true,
        pixelRatio: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
        // The nearest tiles there are, stretched, not cut into four closer
        // ones and read again: the camera rises and falls across the zoom
        // where that happens, and a tile being read is a hole in the city.
        zoomLevelsToOverscale: 8,
        // The flight comes back over ground it has flown.
        maxTileCacheZoomLevels: 20,
        canvasContextAttributes: {
          // Retain WebGL drawing buffer so 9:16 flyover video export composites crisp frames.
          preserveDrawingBuffer: true,
          // The far city is all edges a pixel wide, and they crawl without.
          antialias: true,
        },
      });
    } catch (error) {
      // No WebGL to draw with. The page under this is whole without it.
      logger.warn("[RunFlyover] map not made", error);
      latest.current.onFail();
      return;
    }
    map.setVerticalFieldOfView(LENS_DEG);
    // The constructor takes no padding, and added with the first frame of
    // the flight it threw the runner 90 px up the screen.
    map.jumpTo(view);
    mapRef.current = map;
    const removeCredit = addBasemapCredit(map, "top-right");

    const drop = (id: string) => {
      if (map.getLayer(id)) map.removeLayer(id);
    };
    // Before the map has drawn anything, so none of it is drawn unlit.
    const gl = map.getCanvas().getContext("webgl2");
    const city = gl
      ? patchCity(gl, light, lat, {
          onLinked: (program) => sky.shine(gl, program),
          // Without ours it is the buildings again, black and leaning.
          onMissed: (part) => part === "shadows" && drop(FLYOVER_SHADOWS_ID),
        })
      : null;
    const sky = new SkyLayer(light, {
      still,
      city: () => city?.programs ?? [],
    });
    const ribbon = new RibbonLayer(track.points, {
      ink: LINE,
      casing: light.casing,
      cruiseMps: flight.shots.cruiseMps,
      still,
      best: flight.best,
      posts: flight.posts,
      room: () =>
        flight.frame && {
          top: flight.frame.top - UNDER_TITLE_PX,
          bottom: flight.frame.height - flight.frame.bottom,
        },
    });
    applyQuality.current = () => {
      const effects = EFFECTS[watch.quality];
      sky.effects = effects;
      if (!effects.shadows) drop(FLYOVER_SHADOWS_ID);
      map.triggerRepaint();
    };
    // Fewer pixels is a new picture, so it waits for the next flight.
    const stopWatching = clock.subscribe(() => {
      if (clock.ms === 0 && watch.quality === "least")
        map.setPixelRatio(LEAST_PIXEL_RATIO);
    });
    const onStyle = () => {
      // Not a setting MapLibre documents: it reads a stretched tile again
      // at every zoom for the sake of its labels, and there are none.
      const source = map.getSource("basemap") as
        { reparseOverscaled?: boolean } | undefined;
      if (source?.reparseOverscaled) source.reparseOverscaled = false;
      keepTheCity(map, cityFrom);
      map.addLayer(sky, map.getStyle().layers[0].id);
      map.addLayer(
        sky.haze(),
        map.getLayer(FLYOVER_SHADOWS_ID)
          ? FLYOVER_SHADOWS_ID
          : FLYOVER_BUILDINGS_ID
      );
    };
    const onLoad = () => {
      map.addLayer(ribbon);
      if (ribbon.failed) {
        // A line of the map's own, which hills with buildings on them hide.
        map.removeLayer(ribbon.id);
        ribbonRef.current = addPlainRibbon(map, track, LINE);
      } else {
        ribbonRef.current = ribbon;
        if (hills) layGround(map, light);
      }
      applyQuality.current();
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
        layGround(map, null);
    };
    map.on("style.load", onStyle);
    map.on("webglcontextrestored", onRestored);
    map.on("error", onError);
    if (map.loaded()) onLoad();
    else map.once("load", onLoad);

    return () => {
      stopWatching();
      removeCredit();
      map.remove();
      mapRef.current = null;
      ribbonRef.current = null;
    };
  }, [flight, containerRef, mapRef, ribbonRef, made, watch]);

  return { ready, onFlightFrame };
}

/** The land as it really rises, under the city. No height tiles, no hills:
 *  the city stands on the flat, and nothing is said. */
function layGround(map: maplibregl.Map, light: FlightLight | null) {
  applyFlyoverTerrain(map, {
    enabled: light !== null,
    shade: light ? flyoverHillshade(light) : undefined,
    beforeLayerId: FLYOVER_ROADS_FROM,
  });
}
