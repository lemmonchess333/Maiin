import SportMark from "@/components/ui/SportMark";
import { useSlideChoice } from "@/hooks/useSlideChoice";
import type { SharedWeek } from "@/lib/sharedWeeks";
import { cn } from "@/lib/utils";

/** Monday first; every other day is named, as the rows are 18px apart. */
const DAYS = ["M", "", "W", "", "F", "", "S"];
/** The day letters' column, and its gap. */
const LETTERS = 20;

/**
 * Weeks of training a column each, a mark a day, with one of them chosen: a
 * tap or a finger along it moves the outline from week to week. What the
 * week held is its host's to say beside it, with a way to step for a
 * keyboard and a screen reader; to a reader the grid is one picture.
 */
export default function TrainingGrid({
  weeks,
  chosen,
  onChoose,
  label,
}: {
  weeks: readonly SharedWeek[];
  chosen: number;
  onChoose: (index: number) => void;
  label: string;
}) {
  const { surface } = useSlideChoice({
    count: weeks.length,
    chosen,
    onChoose,
    left: LETTERS,
    cells: true,
  });
  return (
    <div
      role="img"
      aria-label={label}
      data-testid="training-grid"
      data-no-page-swipe=""
      className="flex cursor-pointer touch-pan-y select-none"
      {...surface}
    >
      <div
        aria-hidden="true"
        className="mr-[6px] flex w-[14px] flex-col py-[6px] text-[11px] font-medium text-muted-foreground"
      >
        {DAYS.map((day, i) => (
          <span key={i} className="flex h-[18px] items-center leading-none">
            {day}
          </span>
        ))}
      </div>
      <div className="relative flex min-w-0 flex-1">
        {weeks.map((week, i) => (
          <div
            key={week.key}
            data-week={week.key}
            data-chosen={i === chosen || undefined}
            className="flex flex-1 flex-col py-[6px]"
          >
            {week.days.map((day) => (
              <span
                key={day.dateKey}
                className={cn(
                  "flex h-[18px] items-center justify-center",
                  day.inFuture && "opacity-40"
                )}
              >
                {day.kind ? (
                  <SportMark kind={day.kind} />
                ) : (
                  <span className="size-[4px] rounded-full bg-muted-foreground/35" />
                )}
              </span>
            ))}
          </div>
        ))}
        {/* The chosen week, in the plain outline of a chosen day. */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 rounded-full border-2 border-foreground bg-foreground/8 motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out"
          style={{
            width: `${100 / weeks.length}%`,
            transform: `translateX(${chosen * 100}%)`,
          }}
        />
      </div>
    </div>
  );
}
