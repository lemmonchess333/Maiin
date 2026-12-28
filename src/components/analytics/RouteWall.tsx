import { Link } from "react-router-dom";
import RouteShape from "@/components/run/RouteShape";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptic";
import { parseLocalDate } from "@/lib/dateHelpers";
import { distanceLabel, runTitle } from "@/lib/runLabels";
import type { DistanceUnit } from "@/lib/distanceUnits";
import type { SavedRun } from "@/lib/savedRuns";
import { formatDayMonth, formatDayMonthYear } from "@/utils/formatters";

/** Up to here the routes are drawn large, two across: three small shapes at
 *  the top of an empty page read as a page that failed to load. */
const LARGE_UNDER = 6;

export interface RouteWallProps {
  /** Runs with a route, newest first. */
  runs: readonly SavedRun[];
  /** The run to mark: the longest yet, drawn in the gold of a best. */
  longestId?: string;
  unit: DistanceUnit;
}

/**
 * Every route you have run, by its shape (G-3). No map tiles: twenty points
 * a run are already on the phone, so the page is there at once, offline
 * too. Each opens its run.
 */
export default function RouteWall({ runs, longestId, unit }: RouteWallProps) {
  const large = runs.length < LARGE_UNDER;
  return (
    <ul
      className={cn(
        "grid gap-[8px]",
        large
          ? "grid-cols-2"
          : "grid-cols-[repeat(auto-fill,minmax(min(100%,5.5rem),1fr))]"
      )}
    >
      {runs.map((run) => {
        const longest = run.id === longestId;
        const distance = distanceLabel(run.distance, unit);
        const day = parseLocalDate(run.day);
        return (
          <li key={run.id}>
            <Link
              to={`/run/${encodeURIComponent(run.id)}`}
              onClick={() => haptic("light")}
              aria-label={`${runTitle(run)}, ${distance}, ${formatDayMonthYear(day)}${longest ? ", your longest" : ""}`}
              className="flex h-full flex-col rounded-2xl bg-card p-[12px] surface-flat active:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <RouteShape
                points={run.routePreview ?? []}
                strokeWidth={large ? 1.2 : 1.6}
                className={cn(
                  "aspect-square w-full",
                  longest ? "text-achievement-strong" : "text-running"
                )}
              />
              <span className="mt-2 text-sm font-semibold text-foreground">
                {distance}
              </span>
              <span className="text-xs text-muted-foreground">
                {formatDayMonth(day)}
              </span>
              {longest && (
                <span className="text-xs font-semibold text-achievement-strong">
                  Longest
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
