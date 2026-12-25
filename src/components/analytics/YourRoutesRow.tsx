import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import RouteShape from "@/components/run/RouteShape";
import { PRESS_CARD } from "@/components/ui/buttonClasses";
import { haptic } from "@/lib/haptic";
import { routeShapePath } from "@/lib/routeShape";
import type { SavedRun } from "@/lib/savedRuns";
import { cn } from "@/lib/utils";

/** The latest shapes, as many as a small phone holds in a line. */
const SHAPES = 4;

/**
 * Progress › Running's way to Your routes: the page's own picture, the
 * latest routes by their shapes, over its name. Not drawn for someone with
 * no route yet, whose page would say only that.
 */
export default function YourRoutesRow({
  runs,
}: {
  /** Any order; the newest with a route are drawn. */
  runs: readonly Pick<SavedRun, "id" | "day" | "routePreview">[];
}) {
  const drawn = runs
    .filter((run) => routeShapePath(run.routePreview ?? [], 36, 4) !== null)
    .sort((a, b) => b.day.localeCompare(a.day))
    .slice(0, SHAPES);
  if (drawn.length === 0) return null;

  return (
    <Link
      to="/history/routes"
      onClick={() => haptic("light")}
      className={cn(
        "block rounded-2xl bg-card p-4 surface-flat focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        PRESS_CARD
      )}
    >
      <span className="flex items-center gap-[12px]">
        <span className="min-w-0 flex-1 text-base font-semibold text-foreground">
          Your routes
        </span>
        <ChevronRight
          className="size-[16px] shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
      </span>
      <span className="mt-3 grid grid-cols-4 gap-[12px]" aria-hidden="true">
        {drawn.map((run) => (
          <RouteShape
            key={run.id}
            points={run.routePreview ?? []}
            strokeWidth={1.8}
            className="aspect-square w-full text-running"
          />
        ))}
      </span>
    </Link>
  );
}
