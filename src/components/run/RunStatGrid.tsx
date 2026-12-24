import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/utils";

export interface RunStat {
  label: string;
  value: string;
  /** Set small beside the figure ("/km", "m", "kcal"). */
  unit?: string;
  /** A second figure under the first, as a line of text: the elapsed time
   *  under the moving time (Run28 call 2). */
  detail?: { label: string; value: string };
}

/** The rules between three figures: down their sides in a row, then under
 *  the first two with the last across the card, then one under another. */
const THREE_ACROSS = [
  "border-r @max-[14em]:border-r-0",
  "border-r @max-[20em]:border-r-0 @max-[14em]:border-t",
  "@max-[20em]:col-span-2 @max-[20em]:border-t @max-[14em]:col-span-1",
];

/**
 * A run's numbers as one card of four: a label over each figure, the unit
 * small beside it (DS3). The run detail and the run finish screen both
 * lead with the map and the distance, then this. Three of them stand in a
 * row: a run with no trace has no climb to show, and the finish screen has
 * said the time already. Where a row of three will not fit they go two and
 * one, the last taking the card's width.
 *
 * The figures are plain foreground. They were each tinted a different
 * colour — pace in the hydration teal, calories in amber or green —
 * which spent colour on nothing: DS3 keeps each colour for one job.
 */
export default function RunStatGrid({ stats }: { stats: RunStat[] }) {
  const three = stats.length === 3;
  return (
    <Card padded={false} tone="flat" className="@container overflow-hidden">
      {/* Two by two, and one per row under 14em of card (larger text, from
          1.35x on a 320px phone): "Elevation" and an hour's "1:02:15" no
          longer fit half the card. The side padding then holds at 16px, as
          iOS keeps its margins, so a figure keeps the room the text grew
          into. Wide-first. A row of three needs 20em. */}
      <div
        className={cn(
          "grid @max-[14em]:grid-cols-1",
          three ? "grid-cols-3 @max-[20em]:grid-cols-2" : "grid-cols-2"
        )}
      >
        {stats.map((stat, i) => {
          const lone = stats.length % 2 === 1 && i === stats.length - 1;
          return (
            <div
              key={stat.label}
              className={cn(
                "border-border p-4 @max-[14em]:px-[16px]",
                three && "px-[14px] @max-[20em]:px-4",
                three && THREE_ACROSS[i],
                !three && lone && "col-span-2 @max-[14em]:col-span-1",
                !three &&
                  i % 2 === 0 &&
                  !lone &&
                  "border-r @max-[14em]:border-r-0",
                !three && i >= 2 && "border-t",
                !three && i === 1 && "@max-[14em]:border-t"
              )}
            >
              <p
                className={cn(
                  "text-muted-foreground",
                  // A third of a phone holds "Elevation gain" on one line
                  // at 13px and not at 15.
                  three ? "text-xs @max-[20em]:text-sm" : "text-sm"
                )}
              >
                {stat.label}
              </p>
              <p className="mt-1 text-h3 font-extrabold font-figure text-foreground">
                {stat.value}
                {/* A real space before the unit, so it reads "30 m" to a
                  screen reader as well as on screen. */}
                {stat.unit && (
                  <>
                    {" "}
                    <span className="font-sans text-sm font-semibold text-muted-foreground">
                      {stat.unit}
                    </span>
                  </>
                )}
              </p>
              {stat.detail && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {stat.detail.label}{" "}
                  <span className="font-semibold text-foreground">
                    {stat.detail.value}
                  </span>
                </p>
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
