import { useMemo } from "react";
import { routeShapePath } from "@/lib/routeShape";
import type { RouteCoordinate } from "@/lib/routeSegments";

/**
 * A run's route by its shape alone, no map: the picture of the run in a
 * history row and on Your routes. Takes its colour from the text colour.
 * Decoration: whatever holds it names the run.
 */
export default function RouteShape({
  points,
  strokeWidth = 2.4,
  className,
}: {
  points: ReadonlyArray<Pick<RouteCoordinate, "lat" | "lon" | "breakBefore">>;
  /** In the drawing's own 36 units. */
  strokeWidth?: number;
  className?: string;
}) {
  const path = useMemo(() => routeShapePath(points, 36, 4), [points]);
  if (!path) return null;
  return (
    <svg
      viewBox="0 0 36 36"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
