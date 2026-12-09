import { Suspense } from "react";
import { ChevronRight } from "lucide-react";
import { lazyRetry } from "@/lib/lazyRetry";
import { cardClasses } from "@/components/ui/cardClasses";
import { Skeleton } from "@/components/LoadingSkeleton";
import { haptic } from "@/lib/haptic";
import { CATEGORY_DISPLAY } from "./muscleGroupTaxonomy";
/* The body diagrams carry their own chunk (`body-highlighter`); the
   overview should not pull it into the page's first paint. */
const MuscleHeatMap = lazyRetry(
  () => import("@/components/analytics/MuscleHeatMap")
);

/**
 * The overview's Muscles card (DS3): the muscle map small, beside the
 * four groups trained most in the range. The whole card opens the Lifting
 * page, which holds the full map with every group and its recovery.
 *
 * It is the first card under the overview's "Muscles and form" heading
 * (owner, 28 November 2026), so its name is the card's own title, as
 * Fitness and form's is, and the heading on the page names the group.
 */
export default function AnalyticsMuscles({
  data,
  onOpen,
}: {
  /** Sets per muscle group in the range, as the Lifting page's map takes. */
  data: Record<string, number>;
  onOpen: () => void;
}) {
  if (!Object.values(data).some((sets) => sets > 0)) return null;
  const trainedSet = new Set(
    Object.entries(data)
      .filter(([, sets]) => sets > 0)
      .map(([key]) => CATEGORY_DISPLAY[key] ?? key)
  );
  const hasLegsAggregate = trainedSet.has("Legs");
  const hasBackAggregate = trainedSet.has("Back");
  const untrained = Object.values(CATEGORY_DISPLAY).filter(
    (muscle) =>
      !trainedSet.has(muscle) &&
      !(
        hasLegsAggregate &&
        (muscle === "Quads & Glutes" || muscle === "Hamstrings & Glutes")
      ) &&
      !(hasBackAggregate && muscle === "Lats")
  );
  return (
    <section aria-label="Muscles trained">
      <button
        type="button"
        onClick={() => {
          haptic("select");
          onOpen();
        }}
        className={cardClasses({
          tone: "flat",
          className:
            "block w-full text-left transition-transform motion-safe:active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
        })}
      >
        <span className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold text-foreground">
          <span>Muscles trained</span>
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </span>
        <Suspense fallback={<Skeleton className="h-32 w-full" />}>
          <MuscleHeatMap data={data} variant="compact" />
        </Suspense>
        {untrained.length > 0 && (
          <p className="mt-3 pt-2.5 border-t border-border/40 text-xs text-muted-foreground">
            Not trained in this range: {untrained.slice(0, 3).join(", ")}
            {untrained.length > 3 ? ` +${untrained.length - 3} more` : ""}
          </p>
        )}
      </button>
    </section>
  );
}
