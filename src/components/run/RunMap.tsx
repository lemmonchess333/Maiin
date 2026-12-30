import { useRef, useEffect, useState, useId } from "react";
import * as maplibregl from "maplibre-gl";
import { createMap, removeMap } from "@/lib/createMap";
import "@/lib/maplibreWorker";
import "maplibre-gl/dist/maplibre-gl.css";
import { Plus, Minus, LocateFixed, Compass } from "lucide-react";
import { splitRouteSegments } from "@/lib/routeSegments";
import type { GPSPoint } from "../../lib/gps";
import { THEME } from "../../lib/theme";
import { IconButton } from "@/components/ui/IconButton";
import { routePaceColor, routePaceRatios } from "./routePace";
import { lapMetresFor, type DistanceUnit } from "@/lib/distanceUnits";
import { addBasemapCredit, basemapStyle, dressBasemap } from "@/lib/basemap";
import { haptic } from "@/lib/haptic";
import { circleData, zoomForCircle, type MapCircle } from "@/lib/mapCircle";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import {
  lapShares,
  routeDrawing,
  ROUTE_DRAW_MS,
  type RouteDrawing,
  type RouteStretch,
} from "./routeDrawIn";

/** The route's layers and how strongly each is drawn, so the line can be
 *  hidden while it draws itself in over the map and shown again after. */
const ROUTE_LAYER_OPACITY: readonly [string, number][] = [
  ["route-casing", 0.28],
  ["route-line", 0.95],
  ["pace-segments-line", 0.95],
  ["pace-gaps-line", 1],
];

function showRouteLayers(map: maplibregl.Map, shown: boolean) {
  for (const [id, opacity] of ROUTE_LAYER_OPACITY)
    if (map.getLayer(id))
      map.setPaintProperty(id, "line-opacity", shown ? opacity : 0);
}

/** A marker's element: the box the map positions, holding what is drawn,
 *  so what is drawn can pop in without fighting the map's transform. A
 *  `delayMs` pops it in then (`ds-route-marker`); null draws it at once. */
function markerElement(
  css: string,
  text: string | null,
  delayMs: number | null
): HTMLDivElement {
  const root = document.createElement("div");
  root.style.cssText = "display:flex;";
  const drawn = document.createElement("div");
  drawn.style.cssText = css;
  if (text !== null) drawn.textContent = text;
  if (delayMs !== null) {
    root.style.zIndex = "2";
    drawn.classList.add("ds-route-marker");
    drawn.style.animationDelay = `${Math.round(delayMs)}ms`;
  }
  root.appendChild(drawn);
  return root;
}

/** A draw-in cut short: every marker still to pop in shows at once. */
function settleMarkerPops(container: HTMLElement | null) {
  container
    ?.querySelectorAll<HTMLElement>(".ds-route-marker")
    .forEach((drawn) => {
      drawn.style.animation = "none";
    });
}

interface RunMapProps {
  points: GPSPoint[];
  currentPoint: GPSPoint | null;
  interactive?: boolean;
  height?: string;
  paceColored?: boolean;
  avgPaceSecPerKm?: number;
  className?: string;
  darkMode?: boolean;
  replayIndex?: number;
  /**
   * Live-run controls: enables "follow mode" (auto-centre on the runner that
   * suspends the moment they pan/pinch by hand) plus an on-map control stack
   * (zoom +/- and a Recenter button that reappears once following is
   * suspended). Off for the static post-run maps, which only need pinch/pan.
   * Requires `interactive` to actually receive gestures.
   */
  liveControls?: boolean;
  /**
   * How much of the map's foot something covers, in px: the live run's
   * panel. The runner is kept in the middle of what still shows, and the
   * on-map buttons stand there too.
   */
  coveredBottom?: number;
  /**
   * Told whether the basemap can't load, by a parent that says so itself:
   * the live run, in line with its GPS chip and banners, which this map's
   * own note ran under. Without it the map draws the note.
   */
  onTilesUnavailable?: (unavailable: boolean) => void;
  /**
   * Numbered waypoints at each whole lap along the route: each kilometre,
   * or each mile for a runner who reads miles (`markerUnit`), so the
   * numbers match the splits listed under the map. Append-only: new
   * markers appear as the run passes each lap. Skipped while replaying
   * (replayIndex set). Off by default.
   */
  distanceMarkers?: boolean;
  /** The lap the markers count: the runner's distance unit. */
  markerUnit?: DistanceUnit;
  /**
   * A route to follow, drawn as a faded "ghost" line beneath the live track.
   * Static for the run; populate once (e.g. re-running a past run's polyline).
   */
  targetRoute?: GPSPoint[];
  /** A tap on the map, not a pan or a pinch (MapLibre's `click`), and where
   *  it landed. The live run raises its panel with it, now that the map
   *  itself takes touches; the segment maker moves a handle to it. */
  onMapTap?: (at: { lat: number; lon: number }) => void;
  /**
   * A stretch of `points`, by index, both ends included, drawn over the
   * route: either the segment being made from this run (Run26 call 3) or a
   * split selected from the splits table. Null or absent draws nothing.
   */
  highlight?: { from: number; to: number } | null;
  /**
   * Colour treatment for `highlight`: `"chrome"` (default) uses neutral ink
   * for the segment creator; `"running"` draws the highlighted split in
   * running coral and gently dims the unselected portion of the route.
   */
  highlightTone?: "chrome" | "running";
  /**
   * When true, smoothly frames the camera onto `highlight` while active and
   * eases back out to the full route when `highlight` clears.
   */
  fitHighlight?: boolean;
  /** The start and finish dots on a finished route. Off for a route whose
   *  ends were cut off (a public post's page), where the line's ends are
   *  not where the run started or finished. On by default. */
  endMarkers?: boolean;
  /** Optional revision counter bumped as live GPS fixes append to `points`. */
  pointsVersion?: number;
  /**
   * The finish screen's entrance (owner, 29 November 2026): once the map
   * has loaded, the finished route traces itself from start to end in
   * about a second, and each lap's marker and the finish dot appear as the
   * line reaches them (`routeDrawIn.ts`). Once per map, never on a live or
   * replaying route, and not at all under Reduce Motion, where the route is
   * simply there. A pan, a pinch or a change of the map's size ends it at
   * once. Off by default.
   */
  drawIn?: boolean;
  /** Live scrubbed GPS point (e.g. while dragging across `ElevationProfile`),
   *  drawn as a coral position marker without redrawing the route line. */
  focusPoint?: GPSPoint | null;
  /** The ghost during Replay (Run32): where a past run of yours on this
   *  route was at the same moment, drawn as a faded dot on the line. Null
   *  or absent draws nothing. */
  ghostPoint?: { lat: number; lon: number } | null;
  /**
   * Before the run has a point: where the phone thinks it is and how sure
   * it is, in metres (Finding GPS, DESIGN_DECISIONS §14bc). A circle to the
   * map's own scale, easing from one reading to the next, round a dot that
   * breathes. The first `currentPoint` takes over from it on the same map:
   * the circle closes on the dot, which pulses once.
   */
  place?: { lat: number; lon: number; accuracy: number } | null;
  /** Where the map opens while it has no point and no place of its own:
   *  the last run's start. Its first real place is then jumped to. */
  openAt?: { lat: number; lon: number } | null;
  /** The live run's on-map buttons. Off while it waits for GPS, where the
   *  map is only looked at; the map itself stays the same one. */
  controls?: boolean;
}

/** The largest the accuracy circle is drawn, and the closest the map comes
 *  to it: from about 45 m down the map stands still and the circle is what
 *  tightens. */
const PLACE_RADIUS_PX = 84;
const PLACE_ZOOM = 16.5;
/** The live run's own zoom, which the first point brings the map to. */
const RUN_ZOOM = 16;
const PLACE_EASE_MS = 550;

export default function RunMap({
  points,
  currentPoint,
  interactive = false,
  height = "h-full",
  paceColored = false,
  avgPaceSecPerKm,
  className = "",
  darkMode = true,
  replayIndex,
  liveControls = false,
  coveredBottom = 0,
  onTilesUnavailable,
  distanceMarkers = false,
  onMapTap,
  pointsVersion,
  markerUnit = "km",
  targetRoute,
  endMarkers = true,
  highlight = null,
  highlightTone = "chrome",
  fitHighlight = false,
  drawIn = false,
  focusPoint = null,
  ghostPoint = null,
  place = null,
  openAt = null,
  controls = true,
}: RunMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  /* The draw-in (`drawIn`): the route as an SVG over the map while it
     draws itself in, null otherwise. Started once per map: `drawnInRef`
     keeps a new map (a change of theme) from playing it again. */
  const reduceMotion = useReducedMotion();
  const reduceMotionRef = useRef(reduceMotion);
  useEffect(() => {
    reduceMotionRef.current = reduceMotion;
  });
  const [drawing, setDrawing] = useState<
    (RouteDrawing & { width: number; height: number }) | null
  >(null);
  const drawnInRef = useRef(false);
  const drawingRef = useRef<{ width: number; height: number } | null>(null);
  const maskId = `route-draw-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  // The draw-in's end (`finishDraw`, below the map's set-up), read
  // through a ref by the map's handlers and the timer.
  const finishDrawRef = useRef<(cutShort: boolean) => void>(() => {});
  const mapRef = useRef<maplibregl.Map | null>(null);
  // Read through a ref, so a new callback never rebuilds the map.
  const onMapTapRef = useRef(onMapTap);
  useEffect(() => {
    onMapTapRef.current = onMapTap;
  });
  // Live "follow mode": true means the camera auto-centres on the runner on
  // every fix. A hand pan/pinch flips it false (and reveals Recenter); the
  // Recenter button flips it back on. A ref (not state) so the per-fix route
  // effect reads the live value without re-subscribing.
  const followingRef = useRef(true);
  // Read through a ref by the per-fix camera move, as `followingRef` is.
  const coveredRef = useRef(coveredBottom);
  const [showRecenter, setShowRecenter] = useState(false);
  // Map orientation. headingUp rotates the map so the travel direction is up
  // (Garmin/NRC staple); off = north-up. headingRef holds the latest travel
  // bearing so follow easeTo and the toggle can rotate to it.
  const headingUpRef = useRef(false);
  const [headingUp, setHeadingUp] = useState(false);
  const headingRef = useRef(0);
  // True when the basemap tiles can't load (offline / no signal). The route
  // line still draws on the dark canvas; we surface a plain note rather than
  // leaving a silent blank map.
  const [tilesUnavailable, setTilesUnavailable] = useState(false);
  useEffect(() => {
    onTilesUnavailable?.(tilesUnavailable);
  }, [onTilesUnavailable, tilesUnavailable]);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const coneRef = useRef<HTMLDivElement | null>(null);
  const startMarkerRef = useRef<maplibregl.Marker | null>(null);
  const endMarkerRef = useRef<maplibregl.Marker | null>(null);
  const focusMarkerRef = useRef<maplibregl.Marker | null>(null);
  const ghostMarkerRef = useRef<maplibregl.Marker | null>(null);
  // Numbered km waypoints, indexed by km-1 (kmMarkersRef[0] = the 1km mark).
  // Append-only: distance only grows live, and static routes compute once.
  const kmMarkersRef = useRef<maplibregl.Marker[]>([]);
  /* The accuracy circle as it is drawn now, null for none, and whether the
     map has been anywhere real: its first place is jumped to, never flown
     to from the default one. */
  const placeRef = useRef<MapCircle | null>(null);
  const placeMarkerRef = useRef<maplibregl.Marker | null>(null);
  const placedRef = useRef(false);
  // The lap the markers above were placed on; a different one starts over.
  const markerLapRef = useRef<number | null>(null);

  // Initialize map — once per (interactive / paceColored / darkMode), NOT per
  // GPS fix. Listing points/currentPoint as deps re-ran init on every fix,
  // which `map.remove()`d and rebuilt the whole map each time — the root cause
  // of the jank, the route not persisting, and the camera not following. They
  // are read here ONLY for the initial centre (intentionally non-reactive), so
  // they're excluded from the dep array below.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = currentPoint
      ? [currentPoint.lon, currentPoint.lat]
      : points.length > 0
        ? [points[0].lon, points[0].lat]
        : place
          ? [place.lon, place.lat]
          : openAt
            ? [openAt.lon, openAt.lat]
            : [-0.09, 51.505];

    const map = createMap({
      container: containerRef.current,
      style: basemapStyle(darkMode),
      center: initialCenter,
      zoom: RUN_ZOOM,
      // Off here so the credit can be placed: addBasemapCredit adds it.
      attributionControl: false,
      interactive: interactive,
      dragRotate: false,
      pitchWithRotate: false,
    });
    dressBasemap(map, darkMode);
    /* The basemap's credit, in a corner none of the map's users cover.
       The live run's sheet covers the bottom of its map in every snap, and
       the top-left holds the GPS indicator; its top-right is clear, the
       zoom stack sitting at mid-height. Every other map keeps the
       bottom-left clear: RunDetail's Replay button is bottom-right, and
       the summary and preview maps have nothing over them. */
    const removeCredit = addBasemapCredit(
      map,
      liveControls ? "top-right" : "bottom-left"
    );

    const onLoad = () => {
      // Target route (the plan you're following) — a faded line drawn FIRST so
      // your live coloured track sits on top of it, reading as progress along
      // the plan. Empty until `targetRoute` is provided; renders nothing then.
      map.addSource("target-route", {
        type: "geojson",
        data: {
          type: "Feature",
          geometry: { type: "LineString", coordinates: [] },
          properties: {},
        },
      });
      map.addLayer({
        id: "target-route-line",
        type: "line",
        source: "target-route",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          // The route to follow is the chrome's colour, not a sport's
          // (DS10 call 1): purple means lifting, and this is a run.
          "line-color": darkMode
            ? THEME.chrome.line.dark
            : THEME.chrome.line.light,
          "line-width": 6,
          "line-opacity": 0.45,
          "line-dasharray": [2, 1.5],
        },
      });

      map.addSource("route", {
        type: "geojson",
        data: {
          type: "Feature",
          geometry: { type: "LineString", coordinates: [] },
          properties: {},
        },
      });

      // Casing under the route — a soft dark, slightly-blurred wider line so
      // the bright route reads clearly over busy streets (the "premium" route
      // look). Drawn first so the coloured line sits on top.
      map.addLayer({
        id: "route-casing",
        type: "line",
        source: "route",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#000000",
          "line-width": 9,
          "line-opacity": 0.28,
          "line-blur": 1,
        },
      });

      map.addLayer({
        id: "route-line",
        type: "line",
        source: "route",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": THEME.running,
          "line-width": 5,
          "line-opacity": 0.95,
        },
      });

      map.addSource("place", { type: "geojson", data: circleData(null) });
      map.addLayer({
        id: "place-fill",
        type: "fill",
        source: "place",
        paint: { "fill-color": THEME.running, "fill-opacity": 0.2 },
      });
      map.addLayer({
        id: "place-ring",
        type: "line",
        source: "place",
        paint: {
          "line-color": THEME.running,
          "line-width": 2,
          "line-opacity": 0.8,
        },
      });

      if (paceColored) {
        /* A stretch with no pace of its own (the line across a pause, the
           jump after a GPS gap) is drawn faint and dashed under the pace
           colours. With only the route's dark casing there, it read as a
           hole in the route on the dark map. */
        map.addSource("pace-gaps", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "pace-gaps-line",
          type: "line",
          source: "pace-gaps",
          layout: { "line-join": "round", "line-cap": "butt" },
          paint: {
            "line-color": darkMode
              ? "rgba(255,255,255,0.45)"
              : "rgba(0,0,0,0.35)",
            "line-width": 3,
            "line-dasharray": [1.5, 1.5],
          },
        });
        map.addSource("pace-segments", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "pace-segments-line",
          type: "line",
          source: "pace-segments",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": ["get", "color"],
            "line-width": 5,
            "line-opacity": 0.95,
          },
        });
        map.setLayoutProperty("route-line", "visibility", "none");
      }

      // The stretch being made a segment, over everything else: a wide
      // casing in the map's own ground colour, so it reads apart from the
      // pace colours under it, and the brand colour on top.
      map.addSource("segment-pick", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: "segment-pick-casing",
        type: "line",
        source: "segment-pick",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": darkMode ? THEME.bg : "#FFFFFF",
          "line-width": 11,
          "line-opacity": 0.9,
        },
      });
      map.addLayer({
        id: "segment-pick-line",
        type: "line",
        source: "segment-pick",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": darkMode
            ? THEME.chrome.line.dark
            : THEME.chrome.line.light,
          "line-width": 6,
        },
      });
    };
    map.on("load", onLoad);

    // Offline / tile-fetch failures: flag so we can show a plain note. Cleared
    // the moment any source actually loads (so a transient blip self-heals).
    map.on("error", () => setTilesUnavailable(true));
    map.on("sourcedata", (e) => {
      if (e.isSourceLoaded) setTilesUnavailable(false);
    });

    // Follow-mode suspend: any HAND gesture (pan / pinch-zoom / rotate) carries
    // an `originalEvent`; our programmatic `easeTo`/`zoomIn` calls do not. So we
    // only drop out of follow on real user input — then surface the Recenter
    // button. No-op unless this is a live-controls map.
    const onUserGesture = (e: { originalEvent?: unknown }) => {
      if (!liveControls || !e.originalEvent) return;
      followingRef.current = false;
      setShowRecenter(true);
    };
    const onTap = (e: { lngLat: { lat: number; lng: number } }) =>
      onMapTapRef.current?.({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    map.on("click", onTap);
    // The draw-in's SVG sits where the route was on the screen: a hand on
    // the map, or a new size, ends it at once.
    const onHandMove = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent) finishDrawRef.current(true);
    };
    const onResize = () => {
      const size = drawingRef.current;
      const box = containerRef.current;
      if (
        size &&
        box &&
        (box.clientWidth !== size.width || box.clientHeight !== size.height)
      )
        finishDrawRef.current(true);
    };
    map.on("movestart", onHandMove);
    map.on("resize", onResize);
    if (liveControls) {
      map.on("dragstart", onUserGesture);
      map.on("zoomstart", onUserGesture);
      map.on("rotatestart", onUserGesture);
    }

    mapRef.current = map;

    return () => {
      map.off("load", onLoad);
      map.off("click", onTap);
      map.off("movestart", onHandMove);
      map.off("resize", onResize);
      map.off("dragstart", onUserGesture);
      map.off("zoomstart", onUserGesture);
      map.off("rotatestart", onUserGesture);
      removeCredit();
      removeMap(map);
      mapRef.current = null;
      // Null the marker refs too — they pointed at markers the removed map
      // owned. Without this, a re-init (theme/mode change) would try to
      // setLngLat on a dead marker instead of creating a fresh one.
      markerRef.current = null;
      placeMarkerRef.current = null;
      placeRef.current = null;
      placedRef.current = false;
      coneRef.current = null;
      startMarkerRef.current = null;
      endMarkerRef.current = null;
      focusMarkerRef.current = null;
      ghostMarkerRef.current = null;
      // km markers belonged to the removed map; drop the refs so a re-init
      // (theme/mode change) rebuilds them instead of touching dead markers.
      kmMarkersRef.current = [];
      // A draw-in belonged to it too; a new map shows its route at once.
      drawingRef.current = null;
      setDrawing(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- init runs once; points/currentPoint read only for the initial centre, updates handled by the route effect below
  }, [interactive, paceColored, darkMode, liveControls]);

  /* The end of the draw-in: the map's own line shows again, and the SVG
     goes once the map has drawn it, so no frame shows neither. Cut short
     (a pan, a pinch, a new size), the markers still to come show at once. */
  const finishDraw = (cutShort: boolean) => {
    if (!drawingRef.current) return;
    drawingRef.current = null;
    if (cutShort) settleMarkerPops(containerRef.current);
    const map = mapRef.current;
    if (!map) {
      setDrawing(null);
      return;
    }
    showRouteLayers(map, true);
    let cleared = false;
    const clear = () => {
      if (cleared) return;
      cleared = true;
      setDrawing(null);
    };
    if (cutShort) clear();
    else {
      map.once("render", clear);
      window.setTimeout(clear, 250);
    }
  };
  useEffect(() => {
    finishDrawRef.current = finishDraw;
  });
  /* The dash's animation ending ends the draw. Should its end never come
     (no animation ran, or it was taken away), the map's line is shown a
     little after the draw would have ended, so the route is never left
     hidden; an animation still playing (a page in the background) is
     waited for. */
  const dashRef = useRef<SVGPathElement>(null);
  const drawingNow = drawing !== null;
  useEffect(() => {
    if (!drawingNow) return;
    const dash = dashRef.current;
    const ended = () => finishDrawRef.current(false);
    let timer = 0;
    const check = () => {
      const playing = dash
        ?.getAnimations?.()
        .some((a) => a.playState === "running" || a.playState === "paused");
      if (playing) timer = window.setTimeout(check, 500);
      else ended();
    };
    dash?.addEventListener("animationend", ended);
    dash?.addEventListener("animationcancel", ended);
    timer = window.setTimeout(check, ROUTE_DRAW_MS + 600);
    return () => {
      dash?.removeEventListener("animationend", ended);
      dash?.removeEventListener("animationcancel", ended);
      window.clearTimeout(timer);
    };
  }, [drawingNow]);

  // Update route
  useEffect(() => {
    const map = mapRef.current;
    if (!map || points.length === 0) return;

    const updateRoute = () => {
      const visiblePoints =
        replayIndex !== undefined ? points.slice(0, replayIndex + 1) : points;
      const coords = splitRouteSegments(visiblePoints)
        .filter((segment) => segment.length > 1)
        .map((segment) => segment.map((p) => [p.lon, p.lat]));

      const routeSource = map.getSource("route") as
        maplibregl.GeoJSONSource | undefined;
      if (routeSource) {
        routeSource.setData({
          type: "Feature",
          geometry: { type: "MultiLineString", coordinates: coords },
          properties: {},
        });
      }

      /* The stretches as they are coloured, for the draw-in's SVG to draw
         the same line: the pace's colours, or the plain coral. */
      const stretches: RouteStretch[] = [];
      const gapStretches: { from: GPSPoint; to: GPSPoint }[] = [];
      const paced =
        paceColored && !!avgPaceSecPerKm && visiblePoints.length > 1;
      if (!paced)
        for (let i = 1; i < visiblePoints.length; i++)
          if (!visiblePoints[i].breakBefore)
            stretches.push({
              from: visiblePoints[i - 1],
              to: visiblePoints[i],
              // A route with no pace is the coral, the average's shade.
              color: THEME.routePace.average,
            });

      if (paced && avgPaceSecPerKm) {
        const features: {
          type: "Feature";
          geometry: { type: "LineString"; coordinates: number[][] };
          properties: { color: string };
        }[] = [];
        /* Each stretch's pace over the 200 m of route around it, not over
           the few metres between two fixes, where GPS wobble alone moved
           the colour (`routePaceRatios`). Null for a stretch with no pace
           of its own: the line across a pause, which was not run, and the
           jump after a gap. Those get no pace colour, and only the
           route's dark casing shows there. The steps live with the key
           under the map (`routePace.ts`), so the two cannot disagree. */
        const gaps: typeof features = [];
        const ratios = routePaceRatios(visiblePoints, avgPaceSecPerKm);
        for (let i = 1; i < visiblePoints.length; i++) {
          const ratio = ratios[i];
          if (ratio === null) {
            // A break in the trace is not joined up; a stretch with no
            // pace is, faintly.
            if (!visiblePoints[i].breakBefore) {
              gapStretches.push({
                from: visiblePoints[i - 1],
                to: visiblePoints[i],
              });
              gaps.push({
                type: "Feature" as const,
                geometry: {
                  type: "LineString" as const,
                  coordinates: [
                    [visiblePoints[i - 1].lon, visiblePoints[i - 1].lat],
                    [visiblePoints[i].lon, visiblePoints[i].lat],
                  ],
                },
                properties: { color: "" },
              });
            }
            continue;
          }
          const color = routePaceColor(ratio);
          stretches.push({
            from: visiblePoints[i - 1],
            to: visiblePoints[i],
            color,
          });

          features.push({
            type: "Feature" as const,
            geometry: {
              type: "LineString" as const,
              coordinates: [
                [visiblePoints[i - 1].lon, visiblePoints[i - 1].lat],
                [visiblePoints[i].lon, visiblePoints[i].lat],
              ],
            },
            properties: { color },
          });
        }

        const paceSource = map.getSource("pace-segments") as
          maplibregl.GeoJSONSource | undefined;
        if (paceSource) {
          paceSource.setData({ type: "FeatureCollection", features });
        }
        const gapSource = map.getSource("pace-gaps") as
          maplibregl.GeoJSONSource | undefined;
        if (gapSource) {
          gapSource.setData({ type: "FeatureCollection", features: gaps });
        }
      }

      // Current position marker (live tracking) — a heading "puck": a dot with
      // a direction cone that rotates to the travel bearing (was a plain dot
      // with no direction).
      if (currentPoint) {
        if (!markerRef.current) {
          const outer = document.createElement("div");
          outer.style.cssText =
            "position:relative;z-index:3;width:30px;height:30px;display:flex;align-items:center;justify-content:center;";
          // Heading cone — hidden until we actually have a bearing so it
          // doesn't point a misleading direction while stationary.
          const cone = document.createElement("div");
          cone.style.cssText = `position:absolute;top:-2px;left:50%;transform:translateX(-50%);width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-bottom:11px solid ${THEME.running};opacity:0;transition:opacity .2s;`;
          coneRef.current = cone;
          const halo = document.createElement("div");
          halo.style.cssText = `width:22px;height:22px;border-radius:50%;background:${THEME.running}33;display:flex;align-items:center;justify-content:center;`;
          const inner = document.createElement("div");
          inner.style.cssText = `width:13px;height:13px;border-radius:50%;background:${THEME.running};border:2.5px solid white;box-shadow:0 0 0 1px ${THEME.running}55;`;
          halo.appendChild(inner);
          outer.appendChild(cone);
          outer.appendChild(halo);
          markerRef.current = new maplibregl.Marker({
            element: outer,
            rotationAlignment: "map",
          })
            .setLngLat([currentPoint.lon, currentPoint.lat])
            .addTo(map);
        } else {
          markerRef.current.setLngLat([currentPoint.lon, currentPoint.lat]);
        }

        // Heading: bearing from the previous recorded point to the latest,
        // but only once we've actually moved a few metres (so GPS jitter
        // while standing still doesn't spin the cone).
        if (visiblePoints.length >= 2) {
          const prev = visiblePoints[visiblePoints.length - 2];
          const last = visiblePoints[visiblePoints.length - 1];
          const moved = haversineQuick(prev.lat, prev.lon, last.lat, last.lon);
          if (moved > 3) {
            const b = bearingDeg(prev.lat, prev.lon, last.lat, last.lon);
            markerRef.current.setRotation(b);
            headingRef.current = b;
            if (coneRef.current) coneRef.current.style.opacity = "1";
          }
        }

        // Only chase the runner while following is active. Once they've panned
        // away by hand we leave the camera where they put it (until Recenter).
        if (followingRef.current) {
          map.easeTo({
            center: [currentPoint.lon, currentPoint.lat],
            // heading-up rotates to travel bearing; north-up pins to 0.
            bearing: headingUpRef.current ? headingRef.current : 0,
            padding: cameraPadding(coveredRef.current),
            duration: placeRef.current && reduceMotionRef.current ? 0 : 500,
            // From Finding GPS, whose map is as close as its circle is small.
            ...(placeRef.current ? { zoom: RUN_ZOOM } : {}),
          });
        }
        // Found: one pulse, out from the dot (`gps-found`).
        if (placeRef.current && !reduceMotionRef.current) {
          const pulse = document.createElement("span");
          pulse.className = "gps-found";
          pulse.addEventListener("animationend", () => pulse.remove());
          markerRef.current.getElement?.().appendChild(pulse);
        }
      }

      // Fit bounds for post-run static view
      if (!currentPoint && points.length > 1) {
        const lngs = points.map((p) => p.lon);
        const lats = points.map((p) => p.lat);
        map.fitBounds(
          [
            [Math.min(...lngs), Math.min(...lats)],
            [Math.max(...lngs), Math.max(...lats)],
          ],
          { padding: 40, duration: 0 }
        );
      }

      /* The draw-in (`drawIn`): once the finished route is in view, the
         map's line is hidden and the same line, in an SVG at the same
         place, is uncovered from start to end; the markers below pop in
         as it reaches them. Drawn again if the route changes while it
         plays (privacy zones arriving), where the animation carries on. */
      const box = containerRef.current;
      const project = (point: GPSPoint) => map.project([point.lon, point.lat]);
      const lap = lapMetresFor(markerUnit);
      let shares: number[] | null = null;
      if (
        drawIn &&
        !currentPoint &&
        replayIndex === undefined &&
        visiblePoints.length > 1 &&
        box &&
        box.clientWidth > 0 &&
        box.clientHeight > 0 &&
        (drawingRef.current !== null ||
          (!drawnInRef.current && !reduceMotionRef.current))
      ) {
        drawnInRef.current = true;
        const size = { width: box.clientWidth, height: box.clientHeight };
        drawingRef.current = size;
        showRouteLayers(map, false);
        setDrawing({
          ...routeDrawing(visiblePoints, stretches, gapStretches, project),
          ...size,
        });
        shares = lapShares(visiblePoints, lap, project, (a, b) =>
          haversineQuick(a.lat, a.lon, b.lat, b.lon)
        );
      } else if (drawIn) drawnInRef.current = true;
      /** When a marker pops in: as the line reaches `share` of the route,
       *  or at once (null) when no draw is playing. */
      const popAt = (share: number | undefined) =>
        shares === null ? null : (share ?? 1) * ROUTE_DRAW_MS;

      // Start marker (green dot)
      if (endMarkers && points.length > 0 && !startMarkerRef.current) {
        const el = markerElement(
          `width:14px;height:14px;border-radius:50%;background:${THEME.success};border:2px solid white;`,
          null,
          popAt(0)
        );
        startMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat([points[0].lon, points[0].lat])
          .addTo(map);
      }

      // Numbered km waypoints. Append-only: figure out how many whole km the
      // route now covers and add any markers we don't have yet (positions
      // interpolated along the polyline). Skipped during replay.
      if (
        distanceMarkers &&
        replayIndex === undefined &&
        visiblePoints.length > 1
      ) {
        let total = 0;
        for (let i = 1; i < visiblePoints.length; i++) {
          if (visiblePoints[i].breakBefore) continue;
          total += haversineQuick(
            visiblePoints[i - 1].lat,
            visiblePoints[i - 1].lon,
            visiblePoints[i].lat,
            visiblePoints[i].lon
          );
        }
        if (markerLapRef.current !== lap) {
          for (const marker of kmMarkersRef.current) marker.remove();
          kmMarkersRef.current = [];
          markerLapRef.current = lap;
        }
        const desired = Math.floor(total / lap);
        for (let km = kmMarkersRef.current.length + 1; km <= desired; km++) {
          const pos = positionAtDistance(visiblePoints, km * lap);
          if (!pos) break;
          const el = markerElement(
            "display:flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;background:rgba(0,0,0,0.75);border:1.5px solid white;color:white;font-size:10px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums;",
            String(km),
            popAt(shares?.[km - 1])
          );
          const marker = new maplibregl.Marker({ element: el })
            .setLngLat([pos[0], pos[1]])
            .addTo(map);
          kmMarkersRef.current.push(marker);
        }
      }

      // End marker (for post-run, hidden during replay)
      if (replayIndex !== undefined && endMarkerRef.current) {
        endMarkerRef.current.remove();
        endMarkerRef.current = null;
      }
      if (
        endMarkers &&
        !currentPoint &&
        points.length > 1 &&
        !endMarkerRef.current &&
        replayIndex === undefined
      ) {
        const el = markerElement(
          `width:14px;height:14px;border-radius:50%;background:${THEME.running};border:2px solid white;`,
          null,
          popAt(1)
        );
        endMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat([
            points[points.length - 1].lon,
            points[points.length - 1].lat,
          ])
          .addTo(map);
      }
    };

    if (map.loaded()) {
      updateRoute();
      return;
    }
    map.on("load", updateRoute);
    return () => {
      map.off("load", updateRoute);
    };
    // The map's own settings are here too: changing one (the theme, above
    // all) builds a new map, and without them the new map drew no route
    // and kept the style's default view, a few streets of London.
  }, [
    points,
    pointsVersion,
    currentPoint,
    paceColored,
    avgPaceSecPerKm,
    replayIndex,
    distanceMarkers,
    markerUnit,
    interactive,
    darkMode,
    liveControls,
    endMarkers,
    drawIn,
  ]);

  // Target route (static) — drawn independently of the live track so it shows
  // from the first frame, before any GPS fix has landed.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !targetRoute || targetRoute.length < 2) return;
    const apply = () => {
      const src = map.getSource("target-route") as
        maplibregl.GeoJSONSource | undefined;
      src?.setData({
        type: "Feature",
        geometry: {
          type: "MultiLineString",
          coordinates: splitRouteSegments(targetRoute)
            .filter((segment) => segment.length > 1)
            .map((segment) => segment.map((p) => [p.lon, p.lat])),
        },
        properties: {},
      });
    };
    if (map.loaded()) {
      apply();
      return;
    }
    map.on("load", apply);
    return () => {
      map.off("load", apply);
    };
  }, [targetRoute]);

  // The stretch being made a segment or inspected from the splits table,
  // redrawn as its ends move. A map that never had one is left alone: the
  // line is drawn only once asked.
  const highlightFrom = highlight?.from ?? -1;
  const highlightTo = highlight?.to ?? -1;
  const highlightDrawnRef = useRef(false);
  const highlightFittedRef = useRef(false);
  useEffect(() => {
    const map = mapRef.current;
    const wanted = highlightFrom >= 0 && highlightTo > highlightFrom;
    if (!map || (!wanted && !highlightDrawnRef.current)) return;
    highlightDrawnRef.current = wanted;
    const apply = () => {
      if (wanted) finishDrawRef.current(true);
      const src = map.getSource("segment-pick") as
        maplibregl.GeoJSONSource | undefined;
      const stretch = wanted
        ? points.slice(highlightFrom, highlightTo + 1)
        : [];
      src?.setData({
        type: "FeatureCollection",
        features: splitRouteSegments(stretch)
          .filter((segment) => segment.length > 1)
          .map((segment) => ({
            type: "Feature" as const,
            geometry: {
              type: "LineString" as const,
              coordinates: segment.map((p) => [p.lon, p.lat]),
            },
            properties: {},
          })),
      });

      // Match the highlight stroke to its meaning: neutral ink for the
      // segment creator, running coral for a tapped split.
      if (
        typeof map.getLayer === "function" &&
        typeof map.setPaintProperty === "function"
      ) {
        if (map.getLayer("segment-pick-line")) {
          map.setPaintProperty(
            "segment-pick-line",
            "line-color",
            highlightTone === "running"
              ? THEME.running
              : darkMode
                ? THEME.chrome.line.dark
                : THEME.chrome.line.light
          );
        }

        // Gently dim the unselected rest of the route while a split is focused
        // so the chosen km/mile reads immediately at a glance.
        const baseOpacity = wanted && highlightTone === "running" ? 0.26 : 0.95;
        if (map.getLayer("pace-segments-line")) {
          map.setPaintProperty(
            "pace-segments-line",
            "line-opacity",
            baseOpacity
          );
        }
        if (map.getLayer("route-line")) {
          map.setPaintProperty("route-line", "line-opacity", baseOpacity);
        }
      }

      if (fitHighlight && typeof map.fitBounds === "function") {
        const target = wanted ? stretch : points;
        if (target.length > 1 && (wanted || highlightFittedRef.current)) {
          const lngs = target.map((p) => p.lon);
          const lats = target.map((p) => p.lat);
          const minLng = Math.min(...lngs);
          const maxLng = Math.max(...lngs);
          const minLat = Math.min(...lats);
          const maxLat = Math.max(...lats);
          if (
            Number.isFinite(minLng) &&
            Number.isFinite(maxLng) &&
            Number.isFinite(minLat) &&
            Number.isFinite(maxLat)
          ) {
            map.fitBounds(
              [
                [minLng, minLat],
                [maxLng, maxLat],
              ],
              wanted
                ? {
                    padding: 56,
                    maxZoom: 16.5,
                    duration: reduceMotionRef.current ? 0 : 450,
                  }
                : {
                    padding: 40,
                    duration: reduceMotionRef.current ? 0 : 400,
                  }
            );
            highlightFittedRef.current = wanted;
          }
        }
      }
    };
    if (map.loaded()) {
      apply();
      return;
    }
    map.on("load", apply);
    return () => {
      map.off("load", apply);
    };
  }, [
    points,
    pointsVersion,
    highlightFrom,
    highlightTo,
    highlightTone,
    fitHighlight,
    darkMode,
    paceColored,
  ]);

  // Live scrubbed position marker (e.g. while dragging across ElevationProfile).
  // Updates coordinates in place on the existing MapLibre marker for 60fps
  // scrubbing without redrawing any route GeoJSON source.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusPoint) {
      focusMarkerRef.current?.remove();
      focusMarkerRef.current = null;
      return;
    }
    const lngLat: [number, number] = [focusPoint.lon, focusPoint.lat];
    if (focusMarkerRef.current) {
      focusMarkerRef.current.setLngLat(lngLat);
      return;
    }
    const el = markerElement(
      `width:16px;height:16px;border-radius:50%;background:${THEME.running};border:3px solid white;box-shadow:0 0 0 4px ${THEME.running}40;`,
      null,
      null
    );
    el.dataset.testid = "run-map-focus-marker";
    el.style.zIndex = "3";
    focusMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat(lngLat)
      .addTo(map);
  }, [focusPoint, interactive, paceColored, darkMode, liveControls]);

  /* Where the phone thinks it is before the run has a point (`place`). The
     circle eases from the reading it had, and the camera keeps it whole in
     the middle of what shows. When the run's first point arrives it closes
     on the dot, whose place the run's own marker has just taken. */
  const placeLat = place?.lat;
  const placeLon = place?.lon;
  const placeAccuracy = place?.accuracy;
  useEffect(() => {
    const map = mapRef.current;
    const from = placeRef.current;
    if (!map) return;
    const to: MapCircle | null =
      placeLat !== undefined &&
      placeLon !== undefined &&
      placeAccuracy !== undefined
        ? { lat: placeLat, lon: placeLon, radiusM: placeAccuracy }
        : null;
    if (!to && !from) return;

    if (to) {
      const lngLat: [number, number] = [to.lon, to.lat];
      if (placeMarkerRef.current) placeMarkerRef.current.setLngLat(lngLat);
      else {
        const el = document.createElement("div");
        el.className = "gps-place";
        el.dataset.testid = "run-map-place";
        placeMarkerRef.current = new maplibregl.Marker({ element: el })
          .setLngLat(lngLat)
          .addTo(map);
      }
      const view = {
        center: lngLat,
        zoom: zoomForCircle(to, PLACE_RADIUS_PX, PLACE_ZOOM),
        padding: cameraPadding(coveredRef.current),
      };
      if (!placedRef.current) map.jumpTo(view);
      else if (followingRef.current)
        map.easeTo({
          ...view,
          duration: reduceMotionRef.current ? 0 : PLACE_EASE_MS,
        });
      placedRef.current = true;
    } else {
      placeMarkerRef.current?.remove();
      placeMarkerRef.current = null;
    }

    const start = from ?? { ...(to as MapCircle), radiusM: 0 };
    const end = to ?? { ...start, radiusM: 0 };
    const draw = (circle: MapCircle | null) => {
      placeRef.current = circle;
      const source = map.getSource("place") as
        maplibregl.GeoJSONSource | undefined;
      source?.setData(circleData(circle));
    };
    let frame = 0;
    const play = () => {
      if (reduceMotionRef.current) {
        draw(to);
        return;
      }
      const began = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, now - began) / PLACE_EASE_MS);
        const k = 1 - (1 - t) ** 3;
        const between = (a: number, b: number) => a + (b - a) * k;
        if (t === 1) draw(to);
        else {
          draw({
            lat: between(start.lat, end.lat),
            lon: between(start.lon, end.lon),
            radiusM: between(start.radiusM, end.radiusM),
          });
          frame = requestAnimationFrame(step);
        }
      };
      frame = requestAnimationFrame(step);
    };
    // Known at once to the first point, however soon it comes.
    if (to && !from) placeRef.current = start;
    if (map.getSource("place")) play();
    else map.once("load", play);
    return () => {
      cancelAnimationFrame(frame);
      map.off("load", play);
    };
  }, [
    placeLat,
    placeLon,
    placeAccuracy,
    interactive,
    paceColored,
    darkMode,
    liveControls,
  ]);

  // The ghost during Replay (Run32): a faded dot, moved in place as the
  // replay steps, under the scrubbed marker.
  const ghostLat = ghostPoint?.lat;
  const ghostLon = ghostPoint?.lon;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || ghostLat === undefined || ghostLon === undefined) {
      ghostMarkerRef.current?.remove();
      ghostMarkerRef.current = null;
      return;
    }
    const lngLat: [number, number] = [ghostLon, ghostLat];
    if (ghostMarkerRef.current) {
      ghostMarkerRef.current.setLngLat(lngLat);
      return;
    }
    const el = markerElement(
      `width:14px;height:14px;border-radius:50%;background:${THEME.running};border:2px solid white;opacity:0.5;`,
      null,
      null
    );
    el.dataset.testid = "run-map-ghost-marker";
    el.style.zIndex = "2";
    ghostMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat(lngLat)
      .addTo(map);
  }, [ghostLat, ghostLon, interactive, paceColored, darkMode, liveControls]);

  // The panel moved: the runner moves with the part still showing, unless
  // the map was panned away by hand, when it is left where it was put.
  useEffect(() => {
    if (coveredRef.current === coveredBottom) return;
    coveredRef.current = coveredBottom;
    if (!liveControls || !followingRef.current) return;
    mapRef.current?.easeTo({
      padding: cameraPadding(coveredBottom),
      duration: reduceMotionRef.current ? 0 : 300,
    });
  }, [coveredBottom, liveControls]);

  const recenter = () => {
    haptic("light");
    followingRef.current = true;
    setShowRecenter(false);
    const map = mapRef.current;
    if (map && currentPoint) {
      map.easeTo({
        center: [currentPoint.lon, currentPoint.lat],
        bearing: headingUpRef.current ? headingRef.current : 0,
        padding: cameraPadding(coveredRef.current),
        duration: 400,
      });
    }
  };

  const toggleHeadingUp = () => {
    haptic("select");
    const next = !headingUpRef.current;
    headingUpRef.current = next;
    setHeadingUp(next);
    mapRef.current?.easeTo({
      bearing: next ? headingRef.current : 0,
      padding: cameraPadding(coveredRef.current),
      ...(currentPoint
        ? { center: [currentPoint.lon, currentPoint.lat] as [number, number] }
        : {}),
      duration: 400,
    });
  };

  const panelIsTall =
    typeof window !== "undefined" && coveredBottom > window.innerHeight / 2;

  return (
    <div
      ref={containerRef}
      // Which basemap is drawn, for the credit's dark styling
      // (components.css). An attribute, not a class: MapLibre adds its
      // own classes to this element, and React rewrites className.
      data-map-theme={darkMode ? "dark" : "light"}
      className={`@container relative w-full ${height} ${className}`}
    >
      {drawing && (
        /* The draw-in: the route in the map's own pixels, its stretches in
           the map's colours over its dark casing, uncovered from start to
           end by one dash along the whole route (`ds-route-draw`). Above
           the map's canvas, under the markers and the credit. */
        <svg
          aria-hidden="true"
          data-route-draw-in
          width={drawing.width}
          height={drawing.height}
          className="pointer-events-none absolute left-0 top-0 z-[1]"
        >
          <defs>
            <mask
              id={maskId}
              maskUnits="userSpaceOnUse"
              x={0}
              y={0}
              width={drawing.width}
              height={drawing.height}
            >
              <path
                d={drawing.trace}
                fill="none"
                stroke="#fff"
                strokeWidth={16}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="ds-route-draw"
                style={{
                  strokeDasharray: `${drawing.length} ${drawing.length}`,
                  strokeDashoffset: drawing.length,
                }}
                ref={dashRef}
              />
            </mask>
          </defs>
          <g
            mask={`url(#${maskId})`}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path
              d={drawing.casing}
              stroke="#000000"
              // The map blurs its casing's edge by a pixel; a touch fainter
              // here reads the same.
              strokeOpacity={0.22}
              strokeWidth={9}
            />
            {drawing.gaps && (
              <path
                d={drawing.gaps}
                stroke={
                  darkMode ? "rgba(255,255,255,0.45)" : "rgba(0,0,0,0.35)"
                }
                strokeWidth={3}
                strokeLinecap="butt"
                strokeDasharray="4.5 4.5"
              />
            )}
            {drawing.strokes.map((stroke, i) => (
              <path
                key={i}
                d={stroke.d}
                stroke={stroke.color}
                strokeOpacity={0.95}
                strokeWidth={5}
              />
            ))}
          </g>
        </svg>
      )}
      {liveControls && controls && (
        // On-map control stack (right edge, clear of the top GPS pills and the
        // bottom stats sheet). Glass zoom +/- always; Recenter appears only
        // once follow has been suspended by a hand gesture. The run is dark in
        // both themes, so these are too; white is the one that is on.
        // Clear of the iPhone Duo's side column on the live run, whose
        // map runs under it (`--map-overlay-right`, which Run.tsx sets).
        // Under a tall panel there is room for Recenter alone.
        <div
          className="absolute right-[calc(var(--map-overlay-right,0px)+0.75rem)] z-10 flex -translate-y-1/2 flex-col gap-2"
          style={{ top: `calc(50% - ${coveredBottom / 2}px)` }}
        >
          {!panelIsTall && (
            <>
              <IconButton
                aria-label="Zoom in"
                icon={<Plus />}
                onClick={() => {
                  haptic("light");
                  mapRef.current?.zoomIn();
                }}
                className="border border-stage-foreground/15 bg-stage/85 text-stage-foreground elevated-shadow backdrop-blur transparency-reduce:backdrop-blur-none transparency-reduce:bg-stage"
              />
              <IconButton
                aria-label="Zoom out"
                icon={<Minus />}
                onClick={() => {
                  haptic("light");
                  mapRef.current?.zoomOut();
                }}
                className="border border-stage-foreground/15 bg-stage/85 text-stage-foreground elevated-shadow backdrop-blur transparency-reduce:backdrop-blur-none transparency-reduce:bg-stage"
              />
              <IconButton
                aria-label={
                  headingUp
                    ? "Switch map to north-up"
                    : "Switch map to heading-up"
                }
                icon={<Compass />}
                onClick={toggleHeadingUp}
                className={
                  headingUp
                    ? "bg-stage-foreground text-stage elevated-shadow"
                    : "border border-stage-foreground/15 bg-stage/85 text-stage-foreground elevated-shadow backdrop-blur transparency-reduce:backdrop-blur-none transparency-reduce:bg-stage"
                }
              />
            </>
          )}
          {showRecenter && (
            <IconButton
              aria-label="Recenter map on your location"
              icon={<LocateFixed />}
              onClick={recenter}
              className="bg-stage-foreground text-stage elevated-shadow"
            />
          )}
        </div>
      )}

      {tilesUnavailable && !onTilesUnavailable && (
        // Centred, width-constrained pill rather than a full-width top bar.
        // The old `inset-x-2 top-2` strip spanned the whole top edge and
        // painted over the top-left back button on RunDetail (audit #3c).
        // max-w reserves ~8rem (2× a top-4 size-11 corner control) so the
        // pill can never sit under a corner button in any consumer.
        // `--map-overlay-top` is set by a map that runs under the status bar
        // (Finding GPS's) or under a row of buttons; anywhere else the pill
        // sits 0.5rem down.
        // Under 20rem of map (larger text on the phone) the reserve leaves
        // a word no room, and lower down the live run's sheet covers the
        // map. So the pill says only "Map unavailable", on one line, at the
        // map's own size (1em: MapLibre sets this element to 12px, and its
        // credit uses the same) with px padding, at the top right: clear of
        // the top-left back button at any text size. A saved run's page has
        // controls top right too, and sets the variable to start under them.
        // The long copy names the map alone: a finished run opened from
        // history has no GPS to report. Wide-first. The query is in rem, not
        // em: a container query's em is the container's own 12px, so 20em
        // never matched.
        <div className="absolute top-[var(--map-overlay-top,0.5rem)] left-1/2 -translate-x-1/2 z-10 w-max max-w-[calc(100%-8rem)] @max-[20rem]:left-auto @max-[20rem]:right-2 @max-[20rem]:translate-x-0 @max-[20rem]:max-w-none @max-[20rem]:whitespace-nowrap @max-[20rem]:px-[12px] @max-[20rem]:py-[8px] @max-[20rem]:text-[1em] rounded-lg bg-black/70 px-3 py-2 text-center text-xs text-white/90 backdrop-blur transparency-reduce:backdrop-blur-none transparency-reduce:bg-black">
          <span className="@max-[20rem]:hidden">
            Map tiles unavailable. Check your connection.
          </span>
          <span className="hidden @max-[20rem]:inline">Map unavailable</span>
        </div>
      )}
    </div>
  );
}

/** Room kept clear at the map's foot, so its middle is the visible middle. */
function cameraPadding(bottom: number) {
  return { top: 0, right: 0, bottom, left: 0 };
}

function haversineQuick(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Interpolate the [lon, lat] a given distance (metres) along a polyline.
 * Returns null if the route is shorter than `target`. Used to place the
 * numbered km waypoints exactly on the route line, not at a recorded fix.
 */
function positionAtDistance(
  pts: GPSPoint[],
  target: number
): [number, number] | null {
  let cum = 0;
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].breakBefore) continue;
    const seg = haversineQuick(
      pts[i - 1].lat,
      pts[i - 1].lon,
      pts[i].lat,
      pts[i].lon
    );
    if (cum + seg >= target) {
      const frac = seg > 0 ? (target - cum) / seg : 0;
      return [
        pts[i - 1].lon + (pts[i].lon - pts[i - 1].lon) * frac,
        pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * frac,
      ];
    }
    cum += seg;
  }
  return null;
}

/** Initial bearing from point 1 → point 2, degrees clockwise from north. */
function bearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x =
    Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
