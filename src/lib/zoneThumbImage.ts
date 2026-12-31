/**
 * A private zone's small map, for its row in Settings: the streets round it,
 * drawn once off the screen (as a post's map is, `routeMapImage.ts`) and
 * kept for the session. The zone's circle is drawn over it by `ZoneThumb`.
 * At 56 px it has no room for the map's credit, which stands under the
 * list. Loaded only by `import()`, so the map library stays out of
 * Settings.
 */
import type * as maplibregl from "maplibre-gl";
import { createMap, removeMap } from "@/lib/createMap";
import "@/lib/maplibreWorker";
import { basemapStyle, dressBasemap } from "@/lib/basemap";
import { zoomForCircle } from "@/lib/mapCircle";
import type { PrivacyZone } from "@/lib/privacyZones";

const PIXEL_RATIO = 3;
const SETTLE_TIMEOUT_MS = 8000;

const made = new Map<string, Promise<string | null>>();
/** One off-screen map at a time: a phone has few graphics contexts. */
let queue: Promise<unknown> = Promise.resolve();

async function render(
  zone: Pick<PrivacyZone, "lat" | "lon" | "radiusMeters">,
  dark: boolean,
  size: number,
  ring: number
): Promise<string | null> {
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  box.inert = true;
  Object.assign(box.style, {
    position: "fixed",
    left: "-10000px",
    top: "0",
    width: `${size}px`,
    height: `${size}px`,
    pointerEvents: "none",
  });
  document.body.appendChild(box);
  let map: maplibregl.Map | null = null;
  try {
    const drawn = createMap({
      container: box,
      style: basemapStyle(dark),
      center: [zone.lon, zone.lat],
      zoom: zoomForCircle(
        { lat: zone.lat, radiusM: zone.radiusMeters },
        ring,
        17
      ),
      attributionControl: false,
      interactive: false,
      pixelRatio: PIXEL_RATIO,
      fadeDuration: 0,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });
    map = drawn;
    dressBasemap(drawn, dark);
    const settled = await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), SETTLE_TIMEOUT_MS);
      const end = (ok: boolean) => {
        clearTimeout(timer);
        resolve(ok);
      };
      drawn.on("error", () => end(false));
      drawn.once("idle", () => end(true));
    });
    return settled ? drawn.getCanvas().toDataURL("image/jpeg", 0.8) : null;
  } catch {
    return null;
  } finally {
    if (map) removeMap(map);
    box.remove();
  }
}

/** The streets round a zone, as a picture `size` px square whose middle
 *  `ring` px are the zone; null where no map can be drawn. */
export function zoneThumbImage(
  zone: Pick<PrivacyZone, "lat" | "lon" | "radiusMeters">,
  dark: boolean,
  size: number,
  ring: number
): Promise<string | null> {
  const key = [zone.lat, zone.lon, zone.radiusMeters, dark, size, ring].join();
  const held = made.get(key);
  if (held) return held;
  const image = queue.then(() => render(zone, dark, size, ring));
  queue = image;
  made.set(key, image);
  void image.then((url) => {
    // One that failed is tried again the next time the page opens.
    if (!url) made.delete(key);
  });
  return image;
}
