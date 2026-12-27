import InlineNumerals from "@/components/ui/InlineNumerals";
import WeekDayLetter from "@/components/ui/WeekDayLetter";
import WeekSegment from "@/components/home/WeekSegment";
import WeekSummary from "@/components/home/WeekSummary";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import type { SessionWeekRead } from "@/hooks/useSessionWeek";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { weekDays } from "@/lib/trainingWeek";
import { weekDayTraining } from "@/lib/weekStripDays";
import { cn } from "@/lib/utils";
import { formatDayMonthLong, formatWeekdayDayMonth } from "@/utils/formatters";

/**
 * The week on a finish screen, a lift's (owner, 29 November 2026, from the
 * moments canvas) and a run's (`RunFinishWeek`): Home's seven segments for the week it was done
 * in, under the session's figure and line, with what the week holds and
 * what comes next as their caption ("Lifts 3 of 3 · Runs 2", "Next: Push
 * A"). Ladder's weekly card and Runna's week put the week on the finish
 * the same way.
 *
 * The segments are Home's (`WeekSegment`, `weekStripDays` through
 * `sessionWeek`), so a lift's finish and Home cannot draw one day two
 * ways; the counts are Home's words (`WeekSummary`), lifts and runs listed
 * whichever the week holds, since no line above the segments says the
 * count here. The session's own day fills in once, only where motion is
 * welcome, and nothing glows (DS11 call 3).
 *
 * The days are not buttons: the finish screen has no day to open. Each is
 * read out as Home's strip reads it, and the row is one list.
 *
 * While the week is read it holds its place, unseen, so nothing on the
 * first screen moves when it arrives; a read that fails is the page's to
 * handle (the line says what comes next, as before).
 */
export default function FinishWeek({
  read,
  sessionDay,
  next,
  sport = "lift",
}: {
  read: Exclude<SessionWeekRead, { status: "failed" }>;
  /** The day the session counts for, "yyyy-MM-dd": its segment fills. */
  sessionDay: string;
  /** What comes next ("Next: Push A"), or null. */
  next: string | null;
  /** Whose colour the session's day holds while the week is read. */
  sport?: "lift" | "run";
}) {
  const reduce = useReducedMotion();
  const week = read.status === "ready" ? read.week : null;
  const monday = parseLocalDate(
    week?.weekKey ?? localWeekKey(parseLocalDate(sessionDay))
  );
  return (
    <div
      data-finish-week={read.status}
      aria-hidden={week ? undefined : true}
      className="w-full text-left"
    >
      <ul
        aria-label={`Week of ${formatDayMonthLong(monday)}`}
        className="grid grid-cols-7 gap-x-[6px]"
      >
        {week
          ? week.days.map((day) => {
              const date = parseLocalDate(day.key);
              return (
                <li key={day.key} className="min-w-0">
                  <span className="sr-only">
                    {`${formatWeekdayDayMonth(date)}, ${weekDayTraining(day)}${day.isToday ? " (today)" : ""}`}
                  </span>
                  <span
                    aria-hidden="true"
                    className="flex flex-col items-center gap-1.5"
                  >
                    <WeekDayLetter date={date} isToday={day.isToday} />
                    <WeekSegment
                      day={day}
                      surface="page"
                      arriving={!reduce && day.key === sessionDay}
                    />
                  </span>
                </li>
              );
            })
          : weekDays(localWeekKey(monday)).map((key) => {
              const isSessionDay = key === sessionDay;
              return (
                <li
                  key={key}
                  className="flex min-w-0 flex-col items-center gap-1.5"
                >
                  <WeekDayLetter
                    date={parseLocalDate(key)}
                    isToday={isSessionDay}
                  />
                  <span
                    className={cn(
                      "h-3.5 w-full rounded-full",
                      isSessionDay
                        ? sport === "run"
                          ? "bg-running/45"
                          : "bg-lifting/45"
                        : "bg-muted/60 motion-safe:animate-pulse"
                    )}
                  />
                </li>
              );
            })}
      </ul>
      <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        {week ? (
          <WeekSummary
            counts={{
              lifts: week.lifts,
              runs: week.runs,
              foodDays: null,
              foodDayTotal: 7,
            }}
            runner={week.runner}
            standalone
          />
        ) : (
          <span
            aria-hidden="true"
            className="inline-block h-4 w-28 rounded bg-muted/60 motion-safe:animate-pulse"
          />
        )}
        {next && (
          <p className="text-sm text-muted-foreground">
            <InlineNumerals>{next}</InlineNumerals>
          </p>
        )}
      </div>
    </div>
  );
}
