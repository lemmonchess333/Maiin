import SectionHeading from "@/components/ui/SectionHeading";
import { SkeletonText } from "@/components/LoadingSkeleton";
import type { FoodDaysReading } from "@/lib/foodDays";
import { CALORIE_TARGET_BAND } from "@/lib/foodDays";
import { CALORIE_UNIT, formatCalories } from "@/utils/formatNutrition";

interface Row {
  label: string;
  value: string;
  /** Words after the figure: "of 25 days", "kcal". */
  suffix: string;
  /** The row's read is still out: its figure and words are stand-ins,
   *  drawn as a placeholder of their size. */
  pending?: boolean;
}

/** The figure and words a target row holds its place with: two digits
 *  each, as most ranges count. */
const PENDING_DAYS = { value: "00", suffix: "of 00 days", pending: true };

/**
 * How the days went, on the Food page (DS3): days on the calorie target,
 * days protein was met, the weekend against the week, and protein per
 * kilogram of body weight.
 *
 * Counted by day, each against the target it had that day (`foodDays`):
 * an average close to target can hide a week of undereating and a
 * weekend of the opposite, and the day count cannot. Today is left out
 * because it is not over. A row that has nothing to count is left out
 * rather than shown as 0 of 0.
 *
 * A section on the page with ruled rows, not a card: nothing in it is
 * tapped.
 *
 * The rows are filled by different reads. The meals are in before the
 * section is drawn; each day's target (`targetsPending`) can land after
 * them. The section is drawn with the meals, and the two target rows
 * hold their places until the targets land, each with its name and a
 * placeholder for its figure, so the macro and balance cards under the
 * section do not move. They are held only when the range has a finished
 * food day: without one there is nothing to judge and the rows will not
 * come. Protein per kilogram is not held: whether an account has a
 * weigh-in is not known before its read.
 */
export default function FoodDaysCard({
  reading,
  proteinPerKg,
  targetsPending = false,
}: {
  reading: FoodDaysReading;
  /** Average protein a day over the trend weight, or null (no weigh-ins,
   *  or the weight is hidden and this would reveal it). */
  proteinPerKg: number | null;
  /** The days' targets are still being read. */
  targetsPending?: boolean;
}) {
  const rows: Row[] = [];
  const { calories, protein } = reading;
  const holdTargets = targetsPending && reading.averageProtein !== null;
  if (calories.judged > 0) {
    rows.push({
      label: "Calories on target",
      value: String(calories.onTarget),
      suffix: `of ${calories.judged} ${calories.judged === 1 ? "day" : "days"}`,
    });
  } else if (holdTargets) {
    rows.push({ label: "Calories on target", ...PENDING_DAYS });
  }
  if (protein.judged > 0) {
    rows.push({
      label: "Protein target met",
      value: String(protein.met),
      suffix: `of ${protein.judged} ${protein.judged === 1 ? "day" : "days"}`,
    });
  } else if (holdTargets) {
    rows.push({ label: "Protein target met", ...PENDING_DAYS });
  }
  if (reading.weekendCalories !== null && reading.weekdayCalories !== null) {
    rows.push(
      {
        label: "Weekend days",
        value: formatCalories(reading.weekendCalories),
        suffix: CALORIE_UNIT,
      },
      {
        label: "Weekdays",
        value: formatCalories(reading.weekdayCalories),
        suffix: CALORIE_UNIT,
      }
    );
  }
  if (proteinPerKg !== null) {
    rows.push({
      label: "Protein",
      value: proteinPerKg.toFixed(1),
      suffix: "g per kg of body weight",
    });
  }
  if (rows.length === 0) return null;

  return (
    <section aria-label="How the days went" className="space-y-1 pt-4">
      <div>
        <SectionHeading size="compact">How the days went</SectionHeading>
        <p className="text-sm text-muted-foreground">
          Before today. On target is within{" "}
          {Math.round(CALORIE_TARGET_BAND * 100)}% of calories.
        </p>
      </div>
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li
            key={row.label}
            className="flex min-h-12 flex-wrap items-baseline justify-between gap-x-3 py-3"
          >
            <span className="text-sm text-foreground">{row.label}</span>
            {row.pending ? (
              <span
                className="text-right text-sm"
                data-testid="food-days-pending"
              >
                <SkeletonText className="text-base font-bold font-mono tabular-nums">
                  {row.value}
                </SkeletonText>{" "}
                <SkeletonText>{row.suffix}</SkeletonText>
              </span>
            ) : (
              <span className="text-right text-sm text-muted-foreground">
                <span className="text-base font-bold font-mono tabular-nums text-foreground">
                  {row.value}
                </span>{" "}
                {row.suffix}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
