import { useEffect, useState } from "react";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import type { PrivacyZone } from "@/lib/privacyZones";
import { canDrawMaps } from "@/lib/routeMapUpload";

const SIZE = 56;
/** The zone's circle, middle to edge: every zone fills its own picture. */
const RING = 20;

/** A private zone as a small picture of its place: the streets round it,
 *  where the phone can draw them, and its circle. */
export default function ZoneThumb({ zone }: { zone: PrivacyZone }) {
  const dark = useIsDarkTheme();
  const { lat, lon, radiusMeters } = zone;
  const [map, setMap] = useState<{ url: string; dark: boolean } | null>(null);
  useEffect(() => {
    if (!canDrawMaps() || navigator.onLine === false) return;
    let current = true;
    void import("@/lib/zoneThumbImage")
      .then(({ zoneThumbImage }) =>
        zoneThumbImage({ lat, lon, radiusMeters }, dark, SIZE, RING)
      )
      .then((url) => {
        if (current && url) setMap({ url, dark });
      })
      // The circle alone says enough.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [lat, lon, radiusMeters, dark]);
  return (
    <span
      aria-hidden="true"
      className="relative size-[56px] shrink-0 overflow-hidden rounded-xl bg-muted @max-[14em]:hidden"
    >
      {map?.dark === dark && (
        <img
          src={map.url}
          alt=""
          className="part-in absolute inset-0 size-full"
        />
      )}
      <svg
        viewBox={`${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}`}
        className="absolute inset-0 size-full text-foreground"
      >
        <circle
          r={RING}
          fill="currentColor"
          fillOpacity="0.09"
          stroke="currentColor"
          strokeWidth="1.75"
        />
        <circle r="2.5" fill="currentColor" />
      </svg>
    </span>
  );
}
