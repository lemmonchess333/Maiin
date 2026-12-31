import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type * as maplibregl from "maplibre-gl";
import { createMap, removeMap } from "@/lib/createMap";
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
  flyoverShadows,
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
import {
  LENS_DEG,
  UNDER_TITLE_PX,
  type FlightFrame,
} from "@/lib/flyover/framing";
import { HILLS_FROM_M } from "@/lib/flyover/moments";
import { LINE, type FlightLight } from "@/lib/flyover/light";
import { readAhead } from "@/lib/flyover/warm";
import { FINISH_FLIGHT_WAIT_MS } from "@/lib/finishFlight";
import { logger } from "@/lib/logger";

/** Tiles out of view that are kept: enough for a bend taken twice. Of a
 *  dense city each is 3 MB on the graphics chip, and a flight over one held
 *  90 MB of them after it had landed. A replay finds them in the phone's own
 *  cache. */
const KEPT_TILES = 12;
/** A phone's third pixel is lost on a moving map, and costs twice the work. */
const MAX_PIXEL_RATIO = 2;
/** The dark is this much longer at most for tiles read ahead, ms: less of
 *  it for a finish, which someone is waiting to see. Tiles the phone has
 *  already take a part of it. */
const WARM_MS = 1_500;
const FINISH_WARM_MS = 1_200;

interface FlyoverMapOptions {
  /** Filled here, and emptied when the map goes: what the flight moves, for
   *  a frame loop that outlives a render. */
  mapRef: RefObject<maplibregl.Map | null>;
  ribbonRef: RefObject<RunRibbon | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  flight: PlannedFlight;
  /** Reduce Motion: nothing on the map moves by itself. */
  still: boolean;
  /** The flight a run's finish opens on, which has only so long to start. */
  finish: boolean;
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
  onFlightFrame: (gapMs: number, landing: boolean) => void;
  /** For a video, which waits for every picture: all of the light, and the
   *  posts kept in its own frame. Null when it is done. */
  dress: (frame: FlightFrame | null) => void;
} {
  const [ready, setReady] = useState(false);
  /** Which map this is, counted up for a new one. */
  const [made, setMade] = useState(0);
  /** What this phone can carry, for as long as the flight is up. */
  const [watch] = useState(() => new QualityWatch());
  const applyQuality = useRef<() => void>(() => {});
  const filmed = useRef<FlightFrame | null>(null);
  const dress = useCallback((frame: FlightFrame | null) => {
    filmed.current = frame;
    applyQuality.current();
  }, []);
  const onFlightFrame = useCallback(
    (gapMs: number, landing: boolean) => {
      if (landing ? watch.land(gapMs) : watch.fly(gapMs))
        applyQuality.current();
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
    const { still, finish, openingView } = latest.current;
    const askedMs = performance.now();
    const view = openingView();
    const lat = track.points[0].lat;
    // A flatter route has nothing to show for the height tiles.
    const hills = track.reliefM >= HILLS_FROM_M;
    const cityFrom = cityFromZoom(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );

    const scene = { light, lat, hills, cityFrom };
    let map: maplibregl.Map;
    try {
      map = createMap({
        container,
        style: flyoverStyle(scene),
        ...view,
        maxPitch: 75,
        attributionControl: false,
        interactive: true,
        pixelRatio: Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO),
        // The nearest tiles there are, stretched, not cut into four closer
        // ones and read again: the camera rises and falls across the zoom
        // where that happens, and a tile being read is a hole in the city.
        zoomLevelsToOverscale: 8,
        maxTileCacheSize: KEPT_TILES,
        // There are no labels to fade in. MapLibre keeps drawing for as long
        // as they would after every move, which made the sway sixty frames a
        // second and not its thirty.
        fadeDuration: 0,
        canvasContextAttributes: {
          // Kept, it is a copy of the screen on every frame. What reads the
          // picture (a still, a video) does so in the task that drew it.
          preserveDrawingBuffer: false,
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

    /** Taken out to save this phone the work, and wanted for a video. */
    let shadowsOut = false;
    const dropShadows = () => {
      if (!map.getLayer(FLYOVER_SHADOWS_ID)) return false;
      map.removeLayer(FLYOVER_SHADOWS_ID);
      return true;
    };
    // Before the map has drawn anything, so none of it is drawn unlit.
    const gl = map.getCanvas().getContext("webgl2");
    const city = gl
      ? patchCity(gl, light, lat, {
          onLinked: (program) => sky.shine(gl, program),
          // Without ours it is the buildings again, black and leaning.
          onMissed: (part) => part === "shadows" && dropShadows(),
        })
      : null;
    const sky = new SkyLayer(light, {
      still,
      city: () => city?.programs ?? [],
    });
    const ribbon = new RibbonLayer(track.points, {
      ink: LINE,
      look: light.line,
      cruiseMps: flight.shots.cruiseMps,
      still,
      best: flight.best,
      posts: flight.posts,
      room: () => {
        const frame = filmed.current ?? flight.frame;
        return (
          frame && {
            top: frame.top - UNDER_TITLE_PX,
            bottom: frame.height - frame.bottom,
          }
        );
      },
    });
    applyQuality.current = () => {
      const effects = EFFECTS[filmed.current ? "full" : watch.quality];
      sky.effects = effects;
      if (!effects.shadows) shadowsOut = dropShadows() || shadowsOut;
      else if (shadowsOut) {
        map.addLayer(flyoverShadows(scene), FLYOVER_BUILDINGS_ID);
        shadowsOut = false;
      }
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
      keepTheCity(map, cityFrom, () => flight.shots.rest.zoom);
      map.addLayer(sky, map.getStyle().layers[0].id);
      map.addLayer(
        sky.haze(),
        map.getLayer(FLYOVER_SHADOWS_ID)
          ? FLYOVER_SHADOWS_ID
          : FLYOVER_BUILDINGS_ID
      );
    };
    // A picture that stands still has its tiles when it has loaded, and a
    // map made again is one somebody is looking at.
    const ahead = still || made > 0 ? null : readAhead(map, flight);
    const onSource = (e: maplibregl.MapSourceDataEvent) => {
      if (e.sourceDataType === "metadata") ahead?.fetchFrom();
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
      const show = () => setReady(true);
      if (!ahead) return show();
      const limitMs = finish
        ? Math.min(
            FINISH_WARM_MS,
            askedMs + FINISH_FLIGHT_WAIT_MS - performance.now()
          )
        : WARM_MS;
      ahead.warm(limitMs, show);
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
    map.on("sourcedata", onSource);
    map.on("webglcontextrestored", onRestored);
    map.on("error", onError);
    if (map.loaded()) onLoad();
    else map.once("load", onLoad);

    return () => {
      ahead?.stop();
      stopWatching();
      removeCredit();
      removeMap(map);
      mapRef.current = null;
      ribbonRef.current = null;
    };
  }, [flight, containerRef, mapRef, ribbonRef, made, watch]);

  return { ready, onFlightFrame, dress };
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
