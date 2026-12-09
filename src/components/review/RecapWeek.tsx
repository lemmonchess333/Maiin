import type { CSSProperties } from "react";
import { Card } from "@/components/ui/Card";
import WeekDayLetter from "@/components/ui/WeekDayLetter";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { parseLocalDate } from "@/lib/dateHelpers";
import { cn } from "@/lib/utils";
import type { RecapDay } from "@/lib/weeklyReviewViewModel";
import { formatDayMonthLong, formatWeekdayDayMonth } from "@/utils/formatters";

/** A day with nothing done, in Home's track grey: cut into the card in
 *  the dark theme (§14o), the page's grey at 15% in the light. */
const REST = "bg-muted-foreground/15 dark:track-cut";
/** A day before the account began, quieter still, as Home draws it. */
const BEFORE =
  "bg-muted-foreground/8 dark:bg-track/60 dark:shadow-[var(--ds-shadow-track)]";

/** The gap between two bars on one day, in px. */
const GAP = 3;

/** What a day held, in the words Home's week strip reads a day with. */
function dayWords(day: RecapDay): string {
  if (day.lift !== null && day.run !== null)
    return "completed lift and completed run";
  if (day.lift !== null) return "completed lift";
  if (day.run !== null) return "completed run";
  return day.beforeStart ? "before you started" : "rest day";
}

/**
 * The week's seven days as the weekly recap's picture (owner, 29 November
 * 2026, from the moments canvas), above its counts: Home's week, a bar a
 * session, lifts purple and runs coral, a day with both drawn as both, the
 * lift under the run, and a day with neither a short grey mark. Fitbit,
 * Duolingo, Runna, Hevy, Nike Run Club and WHOOP open a week's recap on
 * its days.
 *
 * A bar's height is the minutes it took against the week's longest day
 * (`recapDays`), so the long run stands tallest. A planned session not done
 * is a grey mark like a rest day: the recap says what was done, never what
 * was missed (§14n rule 47). The bars rise once as the slide opens, a day
 * after the one before from Monday; under Reduce Motion they stand where
 * they end.
 *
 * Read out as one list, a day at a time.
 */
export default function RecapWeek({ days }: { days: readonly RecapDay[] }) {
  const reduce = useReducedMotion();
  if (days.length !== 7) return null;
  const monday = parseLocalDate(days[0].day);
  return (
    <Card size="compact" tone="flat" data-recap-week>
      <ul
        aria-label={`Week of ${formatDayMonthLong(monday)}`}
        className="grid grid-cols-7 gap-x-2"
      >
        {days.map((day, i) => {
          const both = day.lift !== null && day.run !== null;
          const bar = (share: number, sport: "lift" | "run") => (
            <span
              data-bar={sport}
              className={cn(
                "block w-full rounded-md",
                sport === "lift" ? "bg-lifting" : "bg-running",
                !reduce && "ds-bar-rise"
              )}
              style={
                {
                  height: both
                    ? `calc(${(share * 100).toFixed(1)}% - ${GAP / 2}px)`
                    : `${(share * 100).toFixed(1)}%`,
                  animationDelay: reduce ? undefined : `${200 + i * 60}ms`,
                } as CSSProperties
              }
            />
          );
          return (
            <li key={day.day} className="min-w-0">
              <span className="sr-only">
                {`${formatWeekdayDayMonth(parseLocalDate(day.day))}, ${dayWords(day)}`}
              </span>
              <span
                aria-hidden="true"
                className="flex flex-col items-center gap-2"
              >
                <span
                  className="flex h-24 w-full flex-col justify-end"
                  style={{ gap: GAP }}
                >
                  {day.run !== null && bar(day.run, "run")}
                  {day.lift !== null && bar(day.lift, "lift")}
                  {day.lift === null && day.run === null && (
                    <span
                      data-bar="none"
                      className={cn(
                        "block h-1.5 w-full rounded-full",
                        day.beforeStart ? BEFORE : REST
                      )}
                    />
                  )}
                </span>
                <WeekDayLetter date={parseLocalDate(day.day)} isToday={false} />
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
