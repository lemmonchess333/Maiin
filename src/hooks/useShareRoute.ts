import { useCallback } from "react";
import { useOptionalProfileSelector } from "@/lib/auth";
import { usePrivacyZones } from "./usePrivacyZones";
import {
  announceRouteShare,
  resolveShareRoute,
  shareRoute,
} from "@/lib/shareRoute";
import type { GPSPoint } from "@/lib/gps";
import { toast } from "@/lib/toast";

/**
 * Share a route as a .gpx with privacy zones and start/end clipping applied —
 * the single entry point for "Share route" actions. Removes every home/work
 * crossing via the user's privacy zones and trims route ends when
 * `hideSharedRouteEnds` is enabled (default on), refuses to share a route
 * that's entirely inside a zone, and toasts the outcome (silent on cancel).
 */
export function useShareRoute() {
  const { zones, loading, error } = usePrivacyZones();
  const hideSharedRouteEnds = useOptionalProfileSelector(
    (p) => p?.hideSharedRouteEnds
  );
  const hideEnds = hideSharedRouteEnds !== false;

  return useCallback(
    async (name: string, points: GPSPoint[]) => {
      if (loading || error) {
        toast.error(
          loading
            ? "Privacy settings are still loading"
            : "Couldn’t check your privacy settings. Try again"
        );
        return;
      }
      const safe = resolveShareRoute(points, zones, { hideEnds });
      if (!safe) {
        toast.error(
          "That route is inside a privacy zone, so there’s nothing to share"
        );
        return;
      }
      announceRouteShare(await shareRoute(name, safe));
    },
    [zones, loading, error, hideEnds]
  );
}
