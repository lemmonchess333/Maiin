import { SkeletonText } from "@/components/LoadingSkeleton";
import type { WeekSummaryCounts } from "@/lib/weekSummary";

interface Part {
  key: string;
  label: string;
  done: number;
  of: number | null;
}

/**
 * What the week's count is made of, as one quiet line under Home's week
 * segments (Trim1 call 1): "Lifts 2 of 3", "Runs 1 of 2", "Food logged on
 * 4 days".
 *
 * It was a card of its own at the foot of Home, three columns with bars
 * under a "This week" heading (DS3). The line above the segments ("3 of 5
 * sessions this week") read the same counts, so Home said the week twice.
 * The two are one card now, and the segments are its picture.
 *
 * Lifts and runs are listed only when the week plans both, or neither and
 * has done both. With one of them planned, the line above the segments is
 * already its count, and saying it again is what this card stopped doing:
 * a run beside a lifting plan is that line's "+1 run", where the two read
 * "1 of 6 sessions this week · +1 extra" over "Lifts 1 of 6, Runs 1". The
 * lift's finish screen has no
 * such line over its week (`FinishWeek`), so there they are listed
 * whichever the week holds (`standalone`).
 *
 * A discipline the week has neither planned nor logged is left out, so a
 * runner who does not lift is not shown "0 lifts" every week. A runner
 * always has Runs (Home4 (1)): on a free-run plan nothing is planned, and
 * it would otherwise appear only after the week's first run. Beside a
 * lifting plan it is listed alone, since the line above has the lifts.
 *
 * Food is listed once the week's meals are known. It is the one every
 * week has, and nothing else on Home counts its days. Its days are food
 * days (`foodDay.ts`: 800 kcal or more), as every screen counts them. The
 * seven days are the picture above, so the line does not count them again
 * (§14bd).
 *
 * While the meals are being read (`foodPending`), its words hold their
 * place with the count left out. The line then is as long as it will be,
 * and wraps where it will: appearing only once the meals landed, it
 * pushed Home's food card down a line, or two beside lifts and runs.
 */
export default function WeekSummary({
  counts,
  runner = false,
  standalone = false,
  foodPending = false,
}: {
  counts: WeekSummaryCounts;
  /** The plan has running in it (`trainingKind`). */
  runner?: boolean;
  /** No line above the segments says the week's count, so lifts and runs
   *  are listed even when the week holds only one of them. */
  standalone?: boolean;
  /** The week's meals are being read, and have not failed: the food
   *  line's place is kept until they are known. */
  foodPending?: boolean;
}) {
  const training: Part[] = [];
  if (counts.lifts.planned !== null || counts.lifts.done > 0)
    training.push({
      key: "lifts",
      label: "Lifts",
      done: counts.lifts.done,
      of: counts.lifts.planned,
    });
  if (runner || counts.runs.planned !== null || counts.runs.done > 0)
    training.push({
      key: "runs",
      label: "Runs",
      done: counts.runs.done,
      of: counts.runs.planned,
    });
  // The line above counts a lone planned discipline, and names the other's
  // sessions as extras, but for a free runner's runs, which are said here.
  const lifts = counts.lifts.planned !== null;
  const runs = counts.runs.planned !== null;
  const listed = standalone
    ? training
    : lifts === runs
      ? training.length > 1
        ? training
        : []
      : training.filter((p) => runner && lifts && p.key === "runs");
  const parts: Part[] = listed;
  const { foodDays } = counts;
  if (parts.length === 0 && foodDays === null && !foodPending) return null;

  return (
    <ul
      aria-label="This week so far"
      className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-0.5 text-sm text-muted-foreground"
    >
      {parts.map((p) => (
        <li key={p.key} data-week-part={p.key}>
          {p.label}{" "}
          <span className="font-mono font-semibold tabular-nums text-foreground">
            {p.done}
          </span>
          {p.of !== null && (
            <>
              {" of "}
              <span className="font-mono tabular-nums">{p.of}</span>
            </>
          )}
        </li>
      ))}
      {foodDays === 0 ? (
        <li data-week-part="food">No food logged yet</li>
      ) : foodDays !== null ? (
        <li data-week-part="food">
          Food logged on{" "}
          <span className="font-mono tabular-nums">{foodDays}</span>{" "}
          {foodDays === 1 ? "day" : "days"}
        </li>
      ) : (
        foodPending && (
          <li aria-hidden="true" data-week-part="food-pending">
            Food logged on{" "}
            <SkeletonText className="font-mono tabular-nums">0</SkeletonText>{" "}
            days
          </li>
        )
      )}
    </ul>
  );
}
