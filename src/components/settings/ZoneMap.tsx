import { useEffect, useId, useLayoutEffect, useRef } from "react";
import type * as maplibregl from "maplibre-gl";
import { createMap, removeMap } from "@/lib/createMap";
import "@/lib/maplibreWorker";
import "maplibre-gl/dist/maplibre-gl.css";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { addBasemapCredit, basemapStyle, dressBasemap } from "@/lib/basemap";
import { zoomForCircle } from "@/lib/mapCircle";
import type { RouteCoordinate } from "@/lib/routeSegments";
import { outsideCircle, tracePath, ZONE_SIZES } from "@/lib/zonePreview";

const WIDEST = ZONE_SIZES[ZONE_SIZES.length - 1];
/** The widest zone's circle against half the map's shorter side: every size
 *  is seen whole at one zoom, so the sizes compare by eye. */
const FILL = 0.9;
const EASE_MS = 320;
const LINE = {
  fill: "none",
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

export interface ZonePlace {
  lat: number;
  lon: number;
}

/**
 * The map a private zone is placed on (Location privacy, DESIGN_DECISIONS
 * §14bc). The zone stands still in the middle and the map is dragged under
 * it, so the finger never covers the place. Its circle is to the map's own
 * scale at every zoom, in the page's ink: coral is how sure GPS is
 * (`RunMap`'s `place`).
 *
 * The last run lies over the map as one path drawn twice: solid outside the
 * circle, and dots inside it, where the save would take it out
 * (`applyPrivacyZones`, which also drops a little either side at random).
 * Moving the map only moves the path under the two clips, so the dots begin
 * exactly at the circle while a finger is still dragging.
 */
export default function ZoneMap({
  at,
  radiusM,
  trace,
  onMove,
  onDrag,
  onFail,
}: {
  /** Where the map opens; it moves there again when this changes. */
  at: ZonePlace;
  radiusM: number;
  trace: readonly RouteCoordinate[] | null;
  /** The middle of the map, from when it is first drawn and as it moves. */
  onMove: (at: ZonePlace) => void;
  /** A hand is on the map. */
  onDrag: () => void;
  onFail: () => void;
}) {
  const dark = useIsDarkTheme();
  const reduced = useReducedMotion();
  const clip = `zone-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`;
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ringRef = useRef<SVGCircleElement>(null);
  const insideRef = useRef<SVGCircleElement>(null);
  const outsideRef = useRef<SVGPathElement>(null);
  const keptRef = useRef<SVGPathElement>(null);
  const cutRef = useRef<SVGPathElement>(null);

  /* What is drawn now, read by the map's own handlers. */
  const live = useRef({ radiusM, trace, onMove, onDrag, onFail });
  /* The middle outlives the map: a change of theme draws a new one there. */
  const middleRef = useRef(at);
  const drawRef = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    Object.assign(live.current, { trace, onMove, onDrag, onFail });
  });

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    let map: maplibregl.Map;
    try {
      const { lat, lon } = middleRef.current;
      map = createMap({
        container: box,
        style: basemapStyle(dark),
        center: [lon, lat],
        zoom: zoomForCircle(
          { lat, radiusM: WIDEST },
          (Math.min(box.clientWidth, box.clientHeight) / 2) * FILL,
          16
        ),
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
    } catch {
      live.current.onFail();
      return;
    }
    map.touchZoomRotate.disableRotation();
    dressBasemap(map, dark);
    const removeCredit = addBasemapCredit(map, "bottom-left");

    /* The path is worked out again only when the zoom or the run changes. */
    let drawn: { zoom: number; trace: unknown } | null = null;
    const draw = () => {
      const { lat, lng } = map.getCenter();
      middleRef.current = { lat, lon: lng };
      live.current.onMove(middleRef.current);
      const middle = map.project([lng, lat]);
      const degrees =
        live.current.radiusM / (111_320 * Math.cos((lat * Math.PI) / 180));
      const r = Math.abs(map.project([lng + degrees, lat]).x - middle.x);
      ringRef.current?.setAttribute("r", r.toFixed(1));
      insideRef.current?.setAttribute("r", r.toFixed(1));
      outsideRef.current?.setAttribute("d", outsideCircle(r));

      const run = live.current.trace;
      const zoom = map.getZoom();
      if (drawn?.zoom !== zoom || drawn.trace !== run) {
        drawn = { zoom, trace: run };
        const d = run ? tracePath(run, zoom) : "";
        keptRef.current?.setAttribute("d", d);
        cutRef.current?.setAttribute("d", d);
      }
      if (!run?.length) return;
      const start = map.project([run[0].lon, run[0].lat]);
      const move = `translate(${(start.x - middle.x).toFixed(1)} ${(start.y - middle.y).toFixed(1)})`;
      keptRef.current?.setAttribute("transform", move);
      cutRef.current?.setAttribute("transform", move);
    };
    drawRef.current = draw;
    map.on("move", draw);
    map.on("resize", draw);
    map.on("dragstart", () => live.current.onDrag());
    /* MapLibre takes its first word of the box's size for the size it was
       made at and ignores it, so a box that changed in between (the sheet
       coming up) left the map's middle under the sheet. */
    const sized =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => map.resize());
    sized?.observe(box);
    mapRef.current = map;
    draw();
    return () => {
      sized?.disconnect();
      removeCredit();
      removeMap(map);
      mapRef.current = null;
    };
  }, [dark]);

  // Found, or put back: the map goes there under the zone.
  const { lat, lon } = at;
  useEffect(() => {
    middleRef.current = { lat, lon };
    const map = mapRef.current;
    if (!map) return;
    const now = map.getCenter();
    if (now.lat === lat && now.lng === lon) return;
    map.easeTo({ center: [lon, lat], duration: reduced ? 0 : 700 });
  }, [lat, lon, reduced]);

  // Another size: the circle eases to it, and the dots with it.
  useEffect(() => {
    const from = live.current.radiusM;
    if (from === radiusM || reduced) {
      live.current.radiusM = radiusM;
      drawRef.current();
      return;
    }
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const t = Math.min(1, Math.max(0, now - began) / EASE_MS);
      live.current.radiusM = from + (radiusM - from) * (1 - (1 - t) ** 3);
      drawRef.current();
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [radiusM, reduced]);

  // A run read after the map came up.
  useEffect(() => drawRef.current(), [trace]);

  return (
    <div className="absolute inset-0 overflow-hidden">
      <div
        ref={boxRef}
        data-map-theme={dark ? "dark" : "light"}
        role="application"
        aria-label="Map. Drag it to place the zone."
        // MapLibre places this element itself, so it is sized and not pinned.
        className="size-full"
      />
      {/* The run and the zone, over the map; the zone never moves. */}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 overflow-visible text-foreground"
        width="1"
        height="1"
      >
        <defs>
          <clipPath id={`${clip}-in`}>
            <circle ref={insideRef} />
          </clipPath>
          <clipPath id={`${clip}-out`}>
            <path ref={outsideRef} clipRule="evenodd" />
          </clipPath>
        </defs>
        <circle
          ref={ringRef}
          fill="currentColor"
          fillOpacity="0.09"
          stroke="currentColor"
          strokeWidth="2.5"
        />
        <g clipPath={`url(#${clip}-out)`} className="text-running">
          <path ref={keptRef} {...LINE} stroke="currentColor" strokeWidth="5" />
        </g>
        <g clipPath={`url(#${clip}-in)`} className="text-running">
          <path
            ref={cutRef}
            {...LINE}
            stroke="currentColor"
            strokeOpacity="0.8"
            strokeWidth="4"
            strokeDasharray="0.1 8"
            data-testid="zone-cut"
          />
        </g>
        <circle
          r="7"
          fill="currentColor"
          stroke="hsl(var(--background))"
          strokeWidth="3"
        />
      </svg>
    </div>
  );
}
