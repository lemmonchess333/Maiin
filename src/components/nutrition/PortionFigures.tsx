import type { ReactNode } from "react";
import MacroSwatch from "@/components/food/MacroSwatch";
import { cn } from "@/lib/utils";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

const MACRO_NAME = { protein: "Protein", carbs: "Carbs", fat: "Fat" } as const;

/**
 * What the amount on a sheet comes to: the calories large, then the three
 * macros under them. A food from search, a food logged again and an entry
 * copied to another day all say it here, so the figure someone opened the
 * sheet for is in one place and one size.
 */
export default function PortionFigures({
  figures,
  macroText = (n) => String(Math.round(n)),
  caloriesClassName,
  caloriesFigure,
}: {
  /** Null while the amount cannot be read: a dash, never a stale figure. */
  figures: {
    calories: number;
    protein: number;
    carbs: number;
    fat: number;
  } | null;
  macroText?: (grams: number) => string;
  /** For the tick a stepped portion gives the figure. */
  caloriesClassName?: string;
  /** Drawn in place of the plain number, for a total that counts up. */
  caloriesFigure?: ReactNode;
}) {
  return (
    <div className="@container">
      <p className={cn("origin-left", caloriesClassName)}>
        <span className="font-figure text-hero font-bold text-foreground">
          {caloriesFigure ?? (figures ? formatCalories(figures.calories) : "–")}
        </span>{" "}
        <span className="text-base text-muted-foreground">{CALORIE_UNIT}</span>
      </p>
      {/* Three across until a third is narrower than "Protein": at double
          text the word ran into Carbs. */}
      <dl className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,--spacing(15)),1fr))] gap-2">
        {(["protein", "carbs", "fat"] as const).map((macro) => (
          <div key={macro} className="min-w-0">
            <dt className="flex items-center gap-1 text-sm text-muted-foreground">
              {/* Gives its room to the word at larger text on a small phone,
                  where "Protein" ran into the next macro's mark. */}
              <span className="flex shrink-0 @max-[16em]:hidden">
                <MacroSwatch macro={macro} />
              </span>
              {MACRO_NAME[macro]}
            </dt>
            <dd className="font-mono text-base font-semibold text-foreground">
              {figures ? `${macroText(figures[macro])}g` : "–"}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
