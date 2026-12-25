import { useRef } from "react";
import { Check } from "lucide-react";
import type { LayoutDay, LayoutLift, WeekLayout } from "@/lib/layOutWeek";
import { parseLocalDate } from "@/lib/dateHelpers";
import { haptic } from "@/lib/haptic";
import { cn } from "@/lib/utils";
import { formatWeekdayDayMonth } from "@/utils/formatters";
import { Button } from "@/components/ui/Button";

const WEEKDAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"] as const;

interface UnifiedTrainWeekStripProps {
  week: WeekLayout;
  /** Currently selected calendar date ("YYYY-MM-DD"), or null when an overflow
   *  `stillToDo` lift is active. */
  selectedDate: string | null;
  /** Currently selected overflow lift index from `week.stillToDo`, if any. */
  selectedStillToDoIndex?: number | null;
  onSelectDate: (dateKey: string) => void;
  onSelectStillToDo?: (liftIndex: number) => void;
  /** Display names for each lift day in the week (`liftWeekDayNames`). */
  liftDayNames: readonly string[];
  /** Optional concise run label for a day (e.g. "Easy 30") used in aria-label. */
  runLabelForDay?: (day: LayoutDay) => string | null;
  ariaLabel?: string;
}

function dayPlannedAllDone(day: LayoutDay): boolean {
  const hasLift = day.lanes.lift !== "none";
  const hasRun = day.lanes.run !== "none";
  if (!hasLift && !hasRun) return false;
  const liftDone = !hasLift || day.lanes.lift === "done";
  const runDone = !hasRun || day.lanes.run === "done";
  return liftDone && runDone;
}

/**
 * Unified 7-day hybrid training strip (`M T W T F S S`) powered by `layOutWeek`.
 *
 * Replaces the split `[ Lift | Run ]` tab switcher and its two incompatible
 * day pickers (`1..6` rotation vs `M..S` calendar) with one calm weekly strip:
 *   - ONE solid selected circle, ink as Home's and Food's weeks draw it, so
 *     Today and Selected never visually fight each other.
 *   - A day done is a circle filled in its sport with a tick, as Home fills
 *     its bars. Every other day keeps its number over sport dots: purple =
 *     lift, coral = run, both = double day; filled is done, hollow is still
 *     to do, on the pills under the days as well.
 *   - Compact overflow pills (`week.stillToDo`) when extra rotation lifts sit
 *     beyond the remaining lift days of the week.
 */
export default function UnifiedTrainWeekStrip({
  week,
  selectedDate,
  selectedStillToDoIndex = null,
  onSelectDate,
  onSelectStillToDo,
  liftDayNames,
  runLabelForDay,
  ariaLabel,
}: UnifiedTrainWeekStripProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const label =
    ariaLabel ??
    (!week.kind.lifts && week.kind.runs ? "Run week" : "Training week");

  const sessionSummaryFor = (day: LayoutDay): string => {
    const parts: string[] = [];
    for (const session of day.sessions) {
      if (session.sport === "lift" && session.plan && session.index !== null) {
        const name = liftDayNames[session.index] ?? session.workout?.dayName;
        if (name) parts.push(name);
      } else if (session.sport === "run" && session.plan) {
        const rName = runLabelForDay?.(day);
        if (rName) parts.push(rName);
      }
    }
    return parts.join(", ");
  };

  const overflowLifts = week.stillToDo.filter(
    (lift): lift is LayoutLift & { index: number } => lift.index !== null
  );

  return (
    <div className="space-y-2">
      <div
        ref={rowRef}
        role="tablist"
        aria-label={label}
        className="grid grid-cols-7 gap-1 px-0.5 py-0.5"
      >
        {week.days.map((day, idx) => {
          const isSelected =
            selectedStillToDoIndex === null && selectedDate === day.date;
          const isToday = day.isToday;
          const allDone = dayPlannedAllDone(day);
          const hasLift = day.lanes.lift !== "none";
          const hasRun = day.lanes.run !== "none";
          const hasSession = hasLift || hasRun;
          const dayNum = String(parseLocalDate(day.date).getDate());
          /* As Home's week says it: the day, what it holds, then what of
             it is done. It was "25, Push A" and a bare "26", which left the
             weekday, a rest day and a done day's sport to the drawing. The
             circle's number is in the date, for Voice Control. */
          const dayLabel = [
            formatWeekdayDayMonth(parseLocalDate(day.date)),
            sessionSummaryFor(day),
            day.lanes.lift === "done" && "completed lift",
            day.lanes.run === "done" && "completed run",
            !hasSession &&
              (day.beforeStart
                ? "before you started"
                : day.rest === "race"
                  ? "rest before your race"
                  : "rest day"),
            isToday && "today",
          ]
            .filter(Boolean)
            .join(", ");

          /* Filled in what was done, as Home's week fills its bars; a day
             of both is half each. */
          const doneClass =
            hasLift && hasRun
              ? "bg-[linear-gradient(90deg,hsl(var(--lifting))_50%,hsl(var(--running))_50%)]"
              : hasRun
                ? "bg-running"
                : "bg-lifting";
          const showsDone = allDone && !isSelected;

          return (
            <div
              key={day.date}
              className="flex min-w-0 flex-col items-center gap-1"
            >
              <span
                className={cn(
                  "text-micro leading-none",
                  isToday
                    ? "font-bold text-foreground"
                    : "font-medium text-muted-foreground"
                )}
              >
                {WEEKDAY_LETTERS[idx]}
              </span>
              <button
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-current={isToday ? "date" : undefined}
                tabIndex={isSelected || (!selectedDate && idx === 0) ? 0 : -1}
                aria-label={dayLabel}
                onClick={() => {
                  haptic("select");
                  onSelectDate(day.date);
                }}
                onKeyDown={(event) => {
                  const next =
                    event.key === "ArrowRight"
                      ? (idx + 1) % week.days.length
                      : event.key === "ArrowLeft"
                        ? (idx - 1 + week.days.length) % week.days.length
                        : event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? week.days.length - 1
                            : null;
                  if (next === null) return;
                  event.preventDefault();
                  haptic("select");
                  onSelectDate(week.days[next].date);
                  const buttons =
                    rowRef.current?.querySelectorAll<HTMLButtonElement>(
                      '[role="tab"]'
                    );
                  buttons?.[next]?.focus();
                }}
                className="@container flex min-h-[44px] w-full flex-col items-center justify-center gap-1.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.95] transition-transform"
              >
                <span
                  data-day-done={showsDone || undefined}
                  className={cn(
                    // A seventh of the row at most, and the number half of
                    // that: at the largest text size on a small phone the
                    // circles ran into each other and the picked day's white
                    // number ran past its circle.
                    "flex aspect-square w-9 max-w-full items-center justify-center rounded-full font-mono text-[min(0.9375rem,50cqi)] font-semibold tabular-nums transition-colors",
                    isSelected
                      ? "bg-foreground text-background"
                      : allDone
                        ? cn(doneClass, "text-white")
                        : isToday
                          ? "border border-foreground/45 text-foreground"
                          : hasSession
                            ? "border border-foreground/25 text-foreground/85"
                            : "text-muted-foreground"
                  )}
                >
                  {showsDone ? (
                    <Check
                      className="size-4 max-w-[60%]"
                      strokeWidth={2.75}
                      aria-hidden="true"
                    />
                  ) : (
                    dayNum
                  )}
                </span>
                <span
                  className="flex h-2 items-center justify-center gap-1"
                  aria-hidden="true"
                >
                  {/* A filled day has said its sport. */}
                  {hasLift && !showsDone && (
                    <span
                      data-sport-dot="lift"
                      className={cn(
                        "rounded-full",
                        day.lanes.lift === "done"
                          ? "size-1.5 bg-lifting"
                          : day.lanes.lift === "active"
                            ? "size-2 bg-lifting ring-2 ring-lifting/30"
                            : "size-1.5 border-[1.5px] border-lifting bg-transparent"
                      )}
                    />
                  )}
                  {hasRun && !showsDone && (
                    <span
                      data-sport-dot="run"
                      className={cn(
                        "rounded-full",
                        day.lanes.run === "done"
                          ? "size-1.5 bg-running"
                          : day.lanes.run === "active"
                            ? "size-2 bg-running ring-2 ring-running/30"
                            : day.lanes.run === "missed"
                              ? "size-1.5 border border-muted-foreground/50"
                              : "size-1.5 border-[1.5px] border-running bg-transparent"
                      )}
                    />
                  )}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {overflowLifts.length > 0 && onSelectStillToDo && (
        <div
          className="-mx-[16px] -my-1 flex items-center gap-1.5 overflow-x-auto px-[16px] py-1"
          aria-label="More sessions this week"
        >
          <span className="shrink-0 text-micro font-medium text-muted-foreground">
            Also this week
          </span>
          {overflowLifts.map((lift) => {
            const active = selectedStillToDoIndex === lift.index;
            const title =
              liftDayNames[lift.index] ?? lift.workout?.dayName ?? "Lift";
            return (
              <Button
                key={lift.index}
                variant={active ? "neutral" : "secondary"}
                size="sm"
                onClick={() => {
                  haptic("select");
                  onSelectStillToDo(lift.index);
                }}
                className="shrink-0 rounded-full px-3 text-xs"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-1.5 rounded-full",
                    "border-[1.5px]",
                    active ? "border-current" : "border-lifting"
                  )}
                />
                {title}
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}
