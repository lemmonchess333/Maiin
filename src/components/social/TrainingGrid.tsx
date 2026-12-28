import SportMark from "@/components/ui/SportMark";
import { useSlideChoice } from "@/hooks/useSlideChoice";
import type { SharedWeek } from "@/lib/sharedWeeks";
import { cn } from "@/lib/utils";

/** Monday first; every other day is named, as the rows are 18px apart. */
const DAYS = ["M", "", "W", "", "F", "", "S"];
/** The day letters' column, its gap included, and a day's row. */
const LETTERS = 20;
const ROW = 18;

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
      {/* The days, as the drawing's own axis: its rows do not grow with the
          text, so neither do these. */}
      <svg
        aria-hidden="true"
        width={LETTERS}
        height={12 + 7 * ROW}
        className="shrink-0 fill-muted-foreground"
      >
        {DAYS.map((day, i) => (
          <text
            key={i}
            x={0}
            y={6 + (i + 0.5) * ROW}
            dominantBaseline="central"
            fontSize={12}
            fontWeight={500}
          >
            {day}
          </text>
        ))}
      </svg>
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
