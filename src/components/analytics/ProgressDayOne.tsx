import type { CSSProperties } from "react";
import { Link } from "react-router-dom";

import { RunIcon, LiftIcon } from "@/components/icons/TroposIcons";
import WeekSummary from "@/components/home/WeekSummary";
import WeekDayLetter from "@/components/ui/WeekDayLetter";
import { buttonClasses } from "@/components/ui/buttonClasses";
import { useFirstWeek, type FirstWeekRead } from "@/hooks/useFirstWeek";
import { useDistanceUnit } from "@/hooks/useDistanceUnit";
import { useLiftUnit } from "@/hooks/useLiftUnit";
import { distanceUnitLabel, type DistanceUnit } from "@/lib/distanceUnits";
import { liftUnitLabel, type LiftUnit } from "@/lib/liftLoad";
import { localWeekKey, parseLocalDate } from "@/lib/dateHelpers";
import { drawnSessions } from "@/lib/firstWeekPicture";
import type { LayoutSession } from "@/lib/layOutWeek";
import { weekDays } from "@/lib/trainingWeek";
import { cn } from "@/lib/utils";
import { weekDayTraining } from "@/lib/weekStripDays";
import { formatDayMonthLong, formatWeekdayDayMonth } from "@/utils/formatters";

/**
 * Progress before the first session: the person's own first week as the
 * picture (owner, 6 December 2026, DESIGN_GUIDE §14w), over the words and
 * the button the first-week card has always had. A first use is not an
 * empty state (§0 rule 11), and the picture is the plan they have just
 * made: each day a column, a day with a session an outlined bar in its
 * sport's colour, a day with a lift and a run split between the two, a
 * rest day the bare track. Nothing in it is made up: an outline is a
 * session still to do, as Home's week draws one, and it fills only for
 * what was done.
 *
 * The week is Home's own (`useFirstWeek`, which lays it out as Home
 * does), so this page and Home cannot plan one week two ways: this week
 * while it holds a session, else next week as Home will draw it on
 * Monday, said as "Next week" (`firstWeekPicture`). It is read once, when
 * the page opens with nothing logged; the stage keeps its height while it
 * is read and when the read fails, so the words and the button never move.
 *
 * The bars stand on the plain page (§14o: no light behind a hero). Each
 * is told apart by its icon as well as its colour, and every day is read
 * out as Home's strip reads it.
 *
 * Motion is CSS (`animations.css`, "Day one on Progress"): the bars rise
 * from Monday on, 50 ms apart. Transform and opacity only, and only when
 * motion is welcome.
 */

/** When each day's bars rise (ms): Monday first. */
const riseAt = (index: number): CSSProperties => ({
  animationDelay: `${100 + index * 50}ms`,
});

/** A bar's colours. Still to do it is an outline over a tint of its own
 *  colour, at full strength on the day up next and quieter on the days
 *  after it, as Home's planned segments are; done, it is filled. */
function barClasses(session: LayoutSession, upNext: boolean): string {
  const lift = session.sport === "lift";
  // The fills that carry white at 4.5:1 (`--lifting-fill`, `--running-fill`).
  if (session.state === "done")
    return lift
      ? "border-lifting-fill bg-lifting-fill text-white"
      : "border-running-fill bg-running-fill text-white";
  if (lift)
    return cn(
      "bg-lifting/10 text-lifting-strong",
      upNext ? "border-lifting" : "border-lifting/45"
    );
  return cn(
    "bg-running/10 text-running-strong",
    upNext ? "border-running" : "border-running/45"
  );
}

/** The bare track of a day with no bar: rest, or before the account
 *  began (fainter, as Home's strip draws the two). */
function Track({ before = false }: { before?: boolean }) {
  return (
    <span
      data-dayone-track=""
      className={cn(
        "h-1.5 w-full rounded-full",
        before
          ? "bg-muted-foreground/8 dark:bg-muted/50"
          : "bg-muted-foreground/15 dark:bg-muted"
      )}
    />
  );
}

export function DayOneWeek({
  read,
  today,
  compact = false,
}: {
  read: FirstWeekRead;
  /** The local day, "yyyy-MM-dd": its week is drawn while the read is
   *  out, and its letter is marked wherever it is on screen. */
  today: string;
  /** The trial offer's plan card (`TrialPlanCard`): the bars at half
   *  height, and no week's name or count under them, which the card's own
   *  words say. */
  compact?: boolean;
}) {
  const week = read.status === "ready" ? read.week : null;
  const next = read.status === "ready" && read.which === "next";
  const monday = parseLocalDate(
    week?.weekKey ?? localWeekKey(parseLocalDate(today))
  );
  /* The day up next: the first with a session still to do. Its bars take
     the full-strength outline, today's or a later day's. */
  const upNext =
    week?.days.find((day) =>
      drawnSessions(day).some((session) => session.state !== "done")
    )?.key ?? null;
  const counted =
    week !== null &&
    (week.runner || week.lifts.planned !== null || week.runs.planned !== null);
  return (
    <div
      data-testid="progress-day-one-picture"
      data-dayone-week={read.status}
      aria-hidden={week ? undefined : true}
      className="mx-auto w-full max-w-[358px] space-y-3"
    >
      {/* Said only of the week after this one: this week has today's
          letter marked, and needs no name. */}
      {next && !compact && (
        <p className="text-micro font-semibold text-muted-foreground">
          Next week
        </p>
      )}
      <ul
        aria-label={`Week of ${formatDayMonthLong(monday)}`}
        className="grid grid-cols-7 gap-x-[6px]"
      >
        {week
          ? week.days.map((day, index) => {
              const date = parseLocalDate(day.key);
              const sessions = drawnSessions(day);
              // Next week is laid out as on its Monday, which is not
              // today.
              const isToday = day.key === today;
              return (
                <li key={day.key} className="min-w-0">
                  <span className="sr-only">
                    {`${formatWeekdayDayMonth(date)}, ${weekDayTraining(day)}${isToday ? " (today)" : ""}`}
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex flex-col items-center",
                      compact ? "gap-1.5" : "gap-2"
                    )}
                  >
                    <span
                      className={cn(
                        "flex w-full flex-col justify-end gap-1",
                        compact ? "h-10" : "h-20"
                      )}
                    >
                      {sessions.length > 0 ? (
                        sessions.map((session, at) => {
                          const Icon =
                            session.sport === "lift" ? LiftIcon : RunIcon;
                          return (
                            <span
                              key={`${session.sport}-${at}`}
                              data-dayone-session={session.sport}
                              data-done={session.state === "done" || undefined}
                              className={cn(
                                "dayone-rise flex min-h-0 w-full flex-1 items-center justify-center border-2",
                                compact ? "rounded-[7px]" : "rounded-[10px]",
                                barClasses(session, day.key === upNext)
                              )}
                              style={riseAt(index)}
                            >
                              <Icon
                                className={cn(
                                  "shrink-0",
                                  compact ? "size-[12px]" : "size-[16px]"
                                )}
                              />
                            </span>
                          );
                        })
                      ) : (
                        <Track before={day.state === "before"} />
                      )}
                    </span>
                    <WeekDayLetter date={date} isToday={isToday} />
                  </span>
                </li>
              );
            })
          : weekDays(localWeekKey(monday)).map((key) => (
              <li
                key={key}
                className={cn(
                  "flex min-w-0 flex-col items-center",
                  compact ? "gap-1.5" : "gap-2"
                )}
              >
                <span
                  className={cn(
                    "flex w-full flex-col justify-end",
                    compact ? "h-10" : "h-20"
                  )}
                >
                  <Track />
                </span>
                <WeekDayLetter
                  date={parseLocalDate(key)}
                  isToday={key === today}
                />
              </li>
            ))}
      </ul>
      {/* The week in Home's words, for a week with a plan to count. */}
      {week && counted && !compact && (
        <div className="flex justify-center">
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
        </div>
      )}
    </div>
  );
}

/** The first-week card, drawn from a week already read. */
export function ProgressDayOneView({
  read,
  today,
  liftUnit = "kg",
  distanceUnit = "km",
}: {
  read: FirstWeekRead;
  today: string;
  liftUnit?: LiftUnit;
  distanceUnit?: DistanceUnit;
}) {
  const week = read.status === "ready" ? read.week : null;
  const hasLiftPlan = (week?.lifts.planned ?? 0) > 0;
  const hasRunPlan = (week?.runs.planned ?? 0) > 0 || Boolean(week?.runner);
  const runnerOnly = Boolean(week && !hasLiftPlan && hasRunPlan);
  const liftOnly = Boolean(week && hasLiftPlan && !hasRunPlan);
  const liftU = liftUnitLabel(liftUnit);
  const distU = distanceUnitLabel(distanceUnit);

  const summaryLine = runnerOnly
    ? `Finish your first run and this page draws your sessions and ${distU} run.`
    : liftOnly
      ? `Finish your first workout and this page draws your sessions and ${liftU} lifted.`
      : `Finish your first workout and this page draws your sessions, ${liftU} lifted and ${distU} run.`;
  const ctaTo = runnerOnly ? "/program?tab=run" : "/program";
  const ctaLabel = runnerOnly ? "Start a run" : "Start a workout";

  return (
    <div className="space-y-6 pb-10 pt-2 text-center">
      <DayOneWeek read={read} today={today} />
      <div className="space-y-4 px-[24px]" role="status">
        <div className="space-y-2">
          {/* Day one is a starting line (DS4 words rules): the first
              step, and what fills. The rules' rewrite of "No analytics
              yet". */}
          <p className="text-h3 font-semibold text-foreground break-words text-balance">
            Your first week starts here
          </p>
          <p className="text-small text-muted-foreground max-w-[260px] mx-auto leading-relaxed text-pretty">
            {summaryLine}
          </p>
        </div>
        {/* The screen's one filled button is neutral, as Home's and
            Train's Start are (§14m rule 12). */}
        <Link to={ctaTo} className={buttonClasses({ variant: "neutral" })}>
          {ctaLabel}
        </Link>
      </div>
    </div>
  );
}

/**
 * The first-week card: the person's week, then the words and the button
 * the card has always had.
 */
export default function ProgressDayOne() {
  const { read, today } = useFirstWeek();
  const liftUnit = useLiftUnit();
  const distanceUnit = useDistanceUnit();
  return (
    <ProgressDayOneView
      read={read}
      today={today}
      liftUnit={liftUnit}
      distanceUnit={distanceUnit}
    />
  );
}
