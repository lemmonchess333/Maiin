import { dayOfWeekLetters, monthCells, trainedWords } from "./recapDays";
import type { TrainingRecap } from "@/lib/trainingRecap";
import { cn } from "@/lib/utils";

/** A day's fill. One with a lift and a run is cut in two on the slant. */
function fill(day: { lift: boolean; run: boolean } | undefined): string {
  if (day?.lift && day.run)
    return "bg-[linear-gradient(135deg,hsl(var(--lifting-fill))_50%,hsl(var(--running-fill))_50%)] text-white";
  if (day?.lift) return "bg-lifting-fill text-white";
  if (day?.run) return "bg-running-fill text-white";
  return "text-muted-foreground";
}

/**
 * The month a person trained, as its calendar: a lift's day in violet, a
 * run's in coral, a rest day only its number. Nothing marks a day missed
 * (§14n rule 47). Read out as one line, since 31 cells of numbers say
 * nothing one at a time.
 */
export default function RecapCalendar({
  start,
  days,
}: {
  /** The month's first day, as a local date key. */
  start: string;
  days: TrainingRecap["days"];
}) {
  const cells = monthCells(start);
  return (
    <div role="img" aria-label={trainedWords(days)}>
      <div
        aria-hidden="true"
        className="grid grid-cols-7 gap-1.5 text-center text-xs font-semibold font-mono tabular-nums"
      >
        {dayOfWeekLetters().map((letter, i) => (
          <span key={i} className="pb-0.5 font-medium text-muted-foreground">
            {letter}
          </span>
        ))}
        {cells.map((cell, i) =>
          cell === null ? (
            <span key={`gap-${i}`} />
          ) : (
            <span
              key={cell.key}
              className={cn(
                "grid h-[clamp(28px,4.4svh,38px)] place-items-center rounded-lg",
                fill(days[cell.key])
              )}
            >
              {cell.day}
            </span>
          )
        )}
      </div>
    </div>
  );
}

const MONTH_LETTERS = "JFMAMJJASOND";

/** A year as its twelve months: a bar of each month's lifts and runs. */
export function RecapMonths({
  year,
  months,
}: {
  year: string;
  months: TrainingRecap["months"];
}) {
  const top = Math.max(1, ...months.map((m) => m.lifts + m.runs));
  const lifts = months.reduce((sum, m) => sum + m.lifts, 0);
  const runs = months.reduce((sum, m) => sum + m.runs, 0);
  return (
    <div
      role="img"
      aria-label={`${lifts} lifts and ${runs} runs across the months of ${year}`}
    >
      <div
        aria-hidden="true"
        className="grid grid-cols-12 gap-1.5 text-center text-xs font-medium text-muted-foreground"
      >
        {months.map((m, i) => (
          <span key={i} className="flex flex-col items-center gap-1.5">
            <span className="flex h-[clamp(96px,18svh,150px)] w-full flex-col justify-end gap-0.5">
              {m.lifts + m.runs === 0 && (
                <span className="h-1 rounded-full bg-muted" />
              )}
              {m.runs > 0 && (
                <span
                  className="rounded-md bg-running"
                  style={{ height: `${(m.runs / top) * 100}%` }}
                />
              )}
              {m.lifts > 0 && (
                <span
                  className="rounded-md bg-lifting"
                  style={{ height: `${(m.lifts / top) * 100}%` }}
                />
              )}
            </span>
            {MONTH_LETTERS[i]}
          </span>
        ))}
      </div>
    </div>
  );
}
