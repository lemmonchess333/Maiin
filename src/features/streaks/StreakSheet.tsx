import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { IconButton } from "@/components/ui/IconButton";
import { buttonClasses } from "@/components/ui/buttonClasses";
import { cn } from "@/lib/utils";
import { useLocalDateKey } from "@/hooks/useLocalDateKey";
import { STREAK_WINDOW_DAYS, useStreaks } from "./useStreaks";
import { streakStanding } from "./streakStanding";
import StreakStandingBand from "./StreakStandingBand";
import {
  coveredDayLine,
  earliestStreakMonth,
  streakReadFrom,
  monthOf,
  streakMonth,
  type StreakDayState,
} from "./streakCalendar";

/** Monday first, as the app's weeks are (`WEEK_STARTS_ON`). */
const WEEKDAY_INITIALS = ["M", "T", "W", "T", "F", "S", "S"];

/** A day's circle: the logged days filled in the flame's purple, a
 *  covered day ringed in it, a held day in a dashed grey ring, the rest
 *  plain. */
const DAY_CLASSES: Record<StreakDayState, string> = {
  logged: "bg-lifting/30 text-foreground",
  covered: "border-2 border-lifting text-foreground",
  held: "border-2 border-dashed border-muted-foreground text-foreground",
  none: "text-muted-foreground",
  ahead: "text-muted-foreground",
  unread: "text-muted-foreground",
};

/**
 * The streak's days (Mob1 call 4), opened from Home's flame: a month of
 * logged and covered days, one line of reassurance when a day was
 * covered, and the way to the badges. Streak1's register holds: no
 * freezes, shields or tokens, and nothing about a streak at risk. The
 * month goes back as far as the streak reads (`STREAK_WINDOW_DAYS`).
 * Covered is a day grace forgave or one of the plan's rest days the
 * streak counts (App1 Q32); the line of reassurance is for the first
 * alone, since a rest day is the plan's and needs none. A day off for being
 * ill or hurt is held (D2): it has its own mark and one line saying what it
 * does, and only a streak that holds one shows either.
 */
export default function StreakSheet({
  open,
  onOpenChange,
  badgesTo,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where "See your badges" goes: the person's own badge collection, on
   *  their profile (`badgeShelfPath`). The sheet's host knows whose. */
  badgesTo: string;
}) {
  const {
    currentStreak,
    longestStreak,
    allBadges,
    activeDates,
    bridgedDates,
    restDates,
    heldDates,
    coversRestDays,
    loading,
    loadFailed,
  } = useStreaks();
  const standing = streakStanding(
    currentStreak,
    longestStreak,
    new Set(
      (allBadges ?? []).filter((badge) => badge.earnedAt).map((b) => b.id)
    )
  );
  const todayKey = useLocalDateKey();
  const current = monthOf(todayKey);
  const earliest = earliestStreakMonth(todayKey, STREAK_WINDOW_DAYS);
  /** Months back from this one. */
  const [back, setBack] = useState(0);
  const maxBack =
    (current.getFullYear() - earliest.getFullYear()) * 12 +
    (current.getMonth() - earliest.getMonth());
  const shownBack = Math.min(back, maxBack);
  const month = streakMonth(
    new Date(current.getFullYear(), current.getMonth() - shownBack, 1),
    activeDates,
    [...bridgedDates, ...restDates],
    todayKey,
    streakReadFrom(todayKey, STREAK_WINDOW_DAYS),
    heldDates
  );
  const reassurance = coveredDayLine(bridgedDates, currentStreak, todayKey);
  return (
    <BottomSheet
      open={open}
      onOpenChange={(next) => {
        if (!next) setBack(0);
        onOpenChange(next);
      }}
      title={
        currentStreak > 0
          ? `${currentStreak}-day streak`
          : // 0 before the record has loaded is not this person's streak.
            loading || loadFailed
            ? "Your streak"
            : "Start a streak"
      }
    >
      <div className="overflow-y-auto px-4 pt-3 pb-4 space-y-4">
        {reassurance && (
          <p className="text-sm text-foreground">{reassurance}</p>
        )}

        {/* Only once the record has loaded: before it, or after a failed
            read, the stored longest is 0 and a held badge reads as locked,
            which is not this person's record. */}
        {!loading && !loadFailed && (
          <StreakStandingBand standing={standing} current={currentStreak} />
        )}

        {/* A container for the days: under 13em of it (double text on a
            narrow phone) a day's number steps down a size, so two digits
            keep clear of the next day's in a seventh of the width. */}
        <section
          aria-labelledby="streak-month"
          className="@container space-y-3"
        >
          {/* The month's name holds the row; at large text, where the two
              arrows (sized in rem) would squeeze it below its longest
              word, they wrap under it. */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3
              id="streak-month"
              className="min-w-[min(100%,7em)] flex-1 text-base font-bold"
              aria-live="polite"
            >
              {month.title}
            </h3>
            <div className="ml-auto flex gap-1">
              <IconButton
                aria-label="Previous month"
                variant="ghost"
                icon={<ChevronLeft className="size-5" />}
                disabled={shownBack >= maxBack}
                onClick={() => setBack(shownBack + 1)}
              />
              <IconButton
                aria-label="Next month"
                variant="ghost"
                icon={<ChevronRight className="size-5" />}
                disabled={shownBack === 0}
                onClick={() => setBack(shownBack - 1)}
              />
            </div>
          </div>
          <div
            className="grid grid-cols-7 gap-1 text-center text-xs text-muted-foreground"
            aria-hidden="true"
          >
            {WEEKDAY_INITIALS.map((initial, i) => (
              <span key={i}>{initial}</span>
            ))}
          </div>
          <ol
            aria-label={month.title}
            className="grid grid-cols-7 gap-1 list-none p-0 m-0"
          >
            {month.days.map((day, i) => (
              <li
                key={day.key}
                className="flex justify-center min-w-0"
                style={
                  i === 0 && month.leadingBlanks > 0
                    ? { gridColumnStart: month.leadingBlanks + 1 }
                    : undefined
                }
              >
                <span
                  className={cn(
                    "flex aspect-square w-full max-w-10 items-center justify-center rounded-full text-sm @max-[13em]:text-xs font-semibold font-mono tabular-nums",
                    DAY_CLASSES[day.state],
                    day.isToday && "underline underline-offset-4"
                  )}
                >
                  <span aria-hidden="true">{day.date}</span>
                  <span className="sr-only">{day.label}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>

        <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
          <li className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-4 shrink-0 rounded-full bg-lifting/30"
            />
            Logged
          </li>
          <li className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-4 shrink-0 rounded-full border-2 border-lifting"
            />
            Covered
          </li>
          {heldDates.length > 0 && (
            <li className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-4 shrink-0 rounded-full border-2 border-dashed border-muted-foreground"
              />
              Held
            </li>
          )}
        </ul>
        <p className="text-sm text-muted-foreground">
          {coversRestDays
            ? "A workout, a run or a meal logged keeps the streak going, and so do your plan’s rest days. One other day off in any seven is covered."
            : "A workout, a run or a meal logged keeps the streak going. One rest day in any seven is covered."}
        </p>
        {heldDates.length > 0 && (
          <p className="text-sm text-muted-foreground">
            A day off because you’re ill or hurt doesn’t break the streak, and
            doesn’t count towards it.
          </p>
        )}

        <Link
          to={badgesTo}
          state={{ from: "home" }}
          onClick={() => onOpenChange(false)}
          className={buttonClasses({
            variant: "secondary",
            fullWidth: true,
          })}
        >
          See your badges
        </Link>
      </div>
    </BottomSheet>
  );
}
