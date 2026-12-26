/**
 * The map a new privacy zone is placed on (mockup): the zone stands still in
 * the middle and the map moves under it, with your last run drawn as it
 * would be kept, dashed where the zone cuts it.
 */
import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "@/lib/maplibreWorker";
import "maplibre-gl/dist/maplibre-gl.css";
import { addBasemapCredit, basemapStyle, dressBasemap } from "@/lib/basemap";
import { haversine } from "@/lib/gps";
import { splitRouteSegments, type RouteCoordinate } from "@/lib/routeSegments";
import { THEME } from "@/lib/theme";

export interface ZonePlace {
  lat: number;
  lon: number;
}

/** Metres a pixel covers at the zoom the map opens on, so the widest zone,
 *  1 km each way, fits its height and a smaller one is seen to be smaller. */
const OPEN_METRES_PER_PX = 7.8;
const metresPerPx = (lat: number, zoom: number) =>
  (78271.517 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
const openZoom = (lat: number) =>
  Math.log2((78271.517 * Math.cos((lat * Math.PI) / 180)) / OPEN_METRES_PER_PX);

type Line = [number, number][];

/** The run as two sets of lines: what a zone here would keep, and what it
 *  would cut. Each step is walked 10 m at a time, so the line changes at
 *  the zone's edge and not at the nearest fix. */
function splitByZone(
  points: RouteCoordinate[],
  centre: ZonePlace,
  radius: number
): { kept: Line[]; cut: Line[] } {
  const kept: Line[] = [];
  const cut: Line[] = [];
  for (const segment of splitRouteSegments(points)) {
    let line: Line = [];
    let inside: boolean | null = null;
    const push = (lat: number, lon: number) => {
      const now = haversine(lat, lon, centre.lat, centre.lon) <= radius;
      if (inside !== null && now !== inside) {
        line.push([lon, lat]);
        (inside ? cut : kept).push(line);
        line = [];
      }
      inside = now;
      line.push([lon, lat]);
    };
    segment.forEach((p, i) => {
      const from = segment[i - 1];
      if (from) {
        const steps = Math.ceil(
          haversine(from.lat, from.lon, p.lat, p.lon) / 10
        );
        for (let s = 1; s < steps; s++)
          push(
            from.lat + ((p.lat - from.lat) * s) / steps,
            from.lon + ((p.lon - from.lon) * s) / steps
          );
      }
      push(p.lat, p.lon);
    });
    if (line.length > 1) (inside ? cut : kept).push(line);
  }
  return { kept, cut };
}

const lines = (coordinates: Line[]) => ({
  type: "Feature" as const,
  geometry: { type: "MultiLineString" as const, coordinates },
  properties: {},
});

export default function PrivacyZoneMap({
  start,
  radius,
  run,
  darkMode,
  onMove,
}: {
  start: ZonePlace;
  radius: number;
  run: RouteCoordinate[] | null;
  darkMode: boolean;
  onMove: (place: ZonePlace) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mpp, setMpp] = useState(OPEN_METRES_PER_PX);
  const latest = useRef({ radius, run, onMove });
  const draw = useRef(() => {});

  useEffect(() => {
    if (!box.current) return;
    const map = new maplibregl.Map({
      container: box.current,
      style: basemapStyle(darkMode),
      center: [start.lon, start.lat],
      zoom: openZoom(start.lat),
      attributionControl: false,
      dragRotate: false,
      pitchWithRotate: false,
    });
    map.touchZoomRotate.disableRotation();
    mapRef.current = map;
    dressBasemap(map, darkMode);
    const removeCredit = addBasemapCredit(map, "bottom-left");
    draw.current = () => {
      const { lat, lng } = map.getCenter();
      setMpp(metresPerPx(lat, map.getZoom()));
      const { run: trace, radius: r } = latest.current;
      const { kept, cut } = splitByZone(trace ?? [], { lat, lon: lng }, r);
      map.getSource<maplibregl.GeoJSONSource>("kept")?.setData(lines(kept));
      map.getSource<maplibregl.GeoJSONSource>("cut")?.setData(lines(cut));
    };
    map.on("load", () => {
      map.addSource("kept", { type: "geojson", data: lines([]) });
      map.addSource("cut", { type: "geojson", data: lines([]) });
      map.addLayer({
        id: "cut",
        type: "line",
        source: "cut",
        layout: { "line-join": "round" },
        paint: {
          "line-color": THEME.running,
          "line-width": 4,
          "line-dasharray": [1, 1],
        },
      });
      map.addLayer({
        id: "kept",
        type: "line",
        source: "kept",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": THEME.running, "line-width": 5 },
      });
      draw.current();
    });
    map.on("move", () => draw.current());
    map.on("moveend", () => {
      const { lat, lng } = map.getCenter();
      latest.current.onMove({ lat, lon: lng });
    });
    return () => {
      removeCredit();
      map.remove();
      mapRef.current = null;
    };
    // The map is built once for where it starts; what is drawn on it is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start.lat, start.lon, darkMode]);

  useEffect(() => {
    latest.current = { radius, run, onMove };
    draw.current();
  }, [radius, run, onMove]);

  const size = (2 * radius) / mpp;
  return (
    // The sheet must not take the map's drag for its own.
    <div className="absolute inset-0" data-vaul-no-drag="">
      {/* MapLibre makes its own box `relative`, so it is sized, not inset. */}
      <div ref={box} className="size-full" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-foreground bg-foreground/12 motion-safe:transition-[width,height] motion-safe:duration-200"
        style={{ width: size, height: size }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-background bg-foreground shadow-[var(--ds-shadow-pill)]"
      />
    </div>
  );
}
