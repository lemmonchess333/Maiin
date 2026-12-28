import { useEffect, useState } from "react";
import RouteShape from "@/components/run/RouteShape";
import { useIsDarkTheme } from "@/hooks/useIsDarkTheme";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { canDrawMaps } from "@/lib/routeMapUpload";
import type { PostRoute } from "@/lib/shareComposer";

/** The sheet has come up before the map is asked of the same thread. */
const AFTER_SHEET_MS = 350;

/**
 * The route as its post will show it, before it is posted: the post's own
 * map, whole, with the map's credit in it (`routeMapImage`). The drawn line
 * stands in its place until the map is in, and stays where there will be no
 * map: a post made offline, or a phone that cannot draw one.
 */
export default function PostRouteMap({
  route,
}: {
  route: Pick<PostRoute, "routePreview" | "mapLine">;
}) {
  const theme = useIsDarkTheme() ? "dark" : "light";
  const { isOnline } = useOnlineStatus();
  const { mapLine } = route;
  const [map, setMap] = useState<{ url: string; theme: string } | null>(null);
  useEffect(() => {
    if (!isOnline || !canDrawMaps()) return;
    let current = true;
    let url: string | null = null;
    const id = window.setTimeout(() => {
      void import("@/lib/routeMapImage")
        .then(({ routeMapImage }) => routeMapImage(mapLine, theme))
        .then((image) => {
          if (!current || !image) return;
          url = URL.createObjectURL(image);
          setMap({ url, theme });
        })
        // No map: the drawn line is what the sheet shows.
        .catch(() => {});
    }, AFTER_SHEET_MS);
    return () => {
      current = false;
      window.clearTimeout(id);
      if (url) URL.revokeObjectURL(url);
    };
  }, [isOnline, mapLine, theme]);

  return (
    <div
      role="img"
      aria-label="The route your post shows"
      className="relative flex aspect-[5/2] w-full items-center justify-center overflow-hidden bg-muted text-running"
    >
      {/* In its own proportions, as the map draws it: the route does not
          change shape as the map comes in. */}
      <RouteShape
        points={route.routePreview}
        strokeWidth={1.2}
        className="h-[84%]"
      />
      {map?.theme === theme && (
        /* The map's credit is in the picture, so it is never cropped. */
        <img
          src={map.url}
          alt=""
          className="part-in absolute inset-0 size-full object-contain"
        />
      )}
    </div>
  );
}
