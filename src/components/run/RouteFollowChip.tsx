import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Navigation, AlertTriangle } from "lucide-react";
import { routeProgress } from "../../lib/gps";
import type { GPSPoint } from "../../lib/gps";
import { haptic } from "../../lib/haptic";
import { THEME } from "../../lib/theme";
import { nearDistanceLabel } from "../../lib/runLabels";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";

interface RouteFollowChipProps {
  targetRoute: GPSPoint[];
  currentPoint: GPSPoint | null;
}

/** Beyond this perpendicular distance from the route line you're "off route". */
const OFF_ROUTE_M = 35;
/** Back within this, a runner said to be off the route is said to be on it.
 *  Nearer than the line above, so a fix wandering either side of 35 m on
 *  the next street along is not read out each time it crosses. */
const BACK_ON_ROUTE_M = 25;

/**
 * Follow-a-route guidance for the live run. Shows distance remaining + percent
 * complete against the target route, and flips to an "off route" warning (with
 * a one-shot haptic on the transition) when you stray beyond OFF_ROUTE_M of the
 * line. Pairs with the faded target-route line RunMap draws.
 *
 * Visual + off-route alert only (the locked guidance level) — no turn-by-turn,
 * which would need a routing engine's turn data.
 */
export default function RouteFollowChip({
  targetRoute,
  currentPoint,
}: RouteFollowChipProps) {
  const unit = useDistanceUnit();
  const p =
    currentPoint && targetRoute.length >= 2
      ? routeProgress(targetRoute, currentPoint.lat, currentPoint.lon)
      : null;
  const off = !!p && p.offRouteMeters > OFF_ROUTE_M;

  const wasOffRef = useRef(false);
  useEffect(() => {
    if (off && !wasOffRef.current) haptic("error");
    wasOffRef.current = off;
  }, [off]);

  /* Said once each, in a region that is there before its words. The chip
     itself is no live region: its distance moves every 10 m. */
  const [said, setSaid] = useState<"" | "Off route" | "Back on route">("");
  if (off && said !== "Off route") setSaid("Off route");
  else if (p && p.offRouteMeters <= BACK_ON_ROUTE_M && said === "Off route")
    setSaid("Back on route");

  const spoken = (
    <p role="status" className="sr-only">
      {said}
    </p>
  );
  if (!p) return <>{spoken}</>;
  const pct = Math.round(p.fraction * 100);

  return (
    <>
      {spoken}
      <div
        className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs text-white bg-(--chip) backdrop-blur transparency-reduce:backdrop-blur-none transparency-reduce:bg-(--chip-solid)"
        style={
          {
            /* Off-route: near-black ink on the amber chip — white on the
             warning identity is ~3.2:1 at 12px, and this is the one label
             that exists to be read at a glance mid-run. Dark-on-amber is
             the road-sign register and measures ~5.9:1. Theme-INDEPENDENT
             by design (the map, not the theme, is the surface — same rule
             as THEME.scrim), so a fixed ink, not a token. On-route keeps
             the class's white-on-scrim (color undefined defers to it).
             Each fill has a solid twin for Reduce Transparency, which
             the class switches to (DS6, §14o). */
            "--chip": off ? `${THEME.warning}e6` : "rgba(0,0,0,0.55)",
            "--chip-solid": off ? THEME.warning : "rgb(0,0,0)",
            color: off ? THEME.bg : undefined,
          } as CSSProperties
        }
        role="img"
        aria-label={
          off
            ? `Off route by ${Math.round(p.offRouteMeters)} metres`
            : `On route, ${nearDistanceLabel(p.remainingMeters, unit, "to go")}, ${pct} percent complete`
        }
      >
        {off ? (
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Navigation
            className="size-3.5 shrink-0 text-running"
            aria-hidden="true"
          />
        )}
        <span
          className="font-mono font-semibold"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {off
            ? `Off route · ${Math.round(p.offRouteMeters)} m`
            : `${nearDistanceLabel(p.remainingMeters, unit, "to go")} · ${pct}%`}
        </span>
      </div>
    </>
  );
}
