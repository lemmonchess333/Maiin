import { ChevronUp, ChevronDown, Minus } from "lucide-react";
import { formatClock } from "@/utils/formatters";
import { routeProgress, routeTimeAtDistance } from "../../lib/gps";
import type { GPSPoint } from "../../lib/gps";
import { THEME } from "../../lib/theme";
import type { GhostChoice } from "@/lib/runGhost";
import {
  LIVE_GHOST_EVEN_S,
  liveGhostAriaLabel,
  liveGhostShortLabel,
} from "@/lib/liveGhost";

export interface LiveGhostDisplay {
  onRoute: boolean;
  gapSec: number | null;
  choice: GhostChoice;
}

interface GhostDeltaChipProps {
  targetRoute?: GPSPoint[];
  currentPoint: GPSPoint | null;
  elapsedSec: number;
  /** Run32 steps 2 & 3 live ghost evaluation (monotonic route tracker or
   *  distance-split race tracker). Takes precedence over raw GPX timestamp
   *  comparison when supplied. */
  liveGhost?: LiveGhostDisplay | null;
}

function fmtDelta(sec: number): string {
  return formatClock(Math.abs(sec));
}

/**
 * Live ghost pacing chip (Run32 steps 2 & 3, plus GPX timestamp fallback):
 * compares your current elapsed time against your ghost (your best or last
 * time). Ahead shows a green chevron beside neutral words; behind is neutral,
 * since coral means running (DS10 call 2).
 */
export default function GhostDeltaChip({
  targetRoute = [],
  currentPoint,
  elapsedSec,
  liveGhost = null,
}: GhostDeltaChipProps) {
  let delta: number | null = null;
  let visibleLabel: string;
  let ariaLabel: string;

  if (liveGhost) {
    if (!liveGhost.onRoute || liveGhost.gapSec === null) return null;
    delta = liveGhost.gapSec;
    visibleLabel = liveGhostShortLabel(delta);
    ariaLabel = liveGhostAriaLabel(delta, liveGhost.choice);
  } else {
    if (!currentPoint || targetRoute.length < 2) return null;
    const progress = routeProgress(
      targetRoute,
      currentPoint.lat,
      currentPoint.lon
    );
    if (!progress) return null;
    const original = routeTimeAtDistance(targetRoute, progress.coveredMeters);
    if (original == null) return null;
    delta = elapsedSec - original;
    const aheadFallback = delta < -LIVE_GHOST_EVEN_S;
    const behindFallback = delta > LIVE_GHOST_EVEN_S;
    visibleLabel = aheadFallback
      ? `${fmtDelta(delta)} ahead`
      : behindFallback
        ? `${fmtDelta(delta)} behind`
        : "On last time";
    ariaLabel = aheadFallback
      ? `${fmtDelta(delta)} ahead of your last run`
      : behindFallback
        ? `${fmtDelta(delta)} behind your last run`
        : "Level with your last run";
  }

  const ahead = delta < -LIVE_GHOST_EVEN_S;
  const behind = delta > LIVE_GHOST_EVEN_S;
  const chevron = ahead ? THEME.success : undefined;

  return (
    <div
      className="flex items-center gap-1 rounded-full bg-black/55 px-3 py-1 text-xs text-white backdrop-blur transparency-reduce:backdrop-blur-none transparency-reduce:bg-black"
      /* One thing to touch and hear. Not a live region: the gap moves by
         the second. */
      role="img"
      aria-label={ariaLabel}
    >
      {ahead ? (
        <ChevronUp
          className="size-3.5 shrink-0"
          style={{ color: chevron }}
          aria-hidden="true"
        />
      ) : behind ? (
        <ChevronDown className="size-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <Minus className="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
      )}
      <span className="font-mono font-semibold tabular-nums">
        {visibleLabel}
      </span>
    </div>
  );
}
