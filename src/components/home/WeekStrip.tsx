import { useMemo } from "react";
import type { WeekLayout } from "@/lib/layOutWeek";
import WeekDayLetter from "@/components/ui/WeekDayLetter";
import WeekSegment from "@/components/home/WeekSegment";
import { parseLocalDate } from "@/lib/dateHelpers";
import { weekDayTraining, weekStripDays } from "@/lib/weekStripDays";
import { haptic } from "@/lib/haptic";
import { formatDayMonthLong, formatWeekdayDayMonth } from "@/utils/formatters";

/* What each day shows, and why the strip is the calendar week holding
   today, are `weekStripDays`'s (weekStripDays.ts), from the week laid out
   (`layOutWeek`): the Home Screen widget's week reads the same seven days.
   What a day says in words is `weekDayTraining`'s, and its segment is
   `WeekSegment`, which the lift's finish screen draws too.

   Read at a glance (owner, 28 November 2026): the day's letter over its
   segment, as on Food's week, at 14 px; a finished day filled in its
   sport's colour; today's letter in a filled disc (`WeekDayLetter`), so
   today's segment is free to say what the day holds, a planned session
   in full strength; the days still to come quiet, their plan a faint
   outline. The segments are 14 px tall where they were 10. */

export default function WeekStrip({
  todayKey,
  dayMap,
  week,
  selectedDate,
  onDayTap,
}: {
  /** Today, "yyyy-MM-dd": Home's day key (`useLocalDateKey`), so the strip
   *  turns over with the rest of the page. It read `new Date()` inside a
   *  memo that nothing re-ran at midnight, and kept yesterday as today. */
  todayKey: string;
  dayMap: Map<
    string,
    { workouts: number; meals: number; caloriesHit: boolean }
  >;
  /** The calendar week holding today, laid out (`layOutWeek`): the days
   *  the strip draws, Monday to Sunday. Home's session card and day card
   *  read the same layout, so the strip never puts a lift on a day another
   *  surface gives another. */
  week: WeekLayout;
  selectedDate: string | null;
  onDayTap: (dk: string) => void;
}) {
  const days = useMemo(
    () =>
      weekStripDays(week, todayKey).map((day) => {
        const data = dayMap.get(day.key);
        return {
          ...day,
          date: parseLocalDate(day.key),
          hasActivity: !!(data && (data.workouts > 0 || data.meals > 0)),
          isSelected: day.key === selectedDate,
        };
      }),
    [week, dayMap, todayKey, selectedDate]
  );
  return (
    /* Seven equal columns, each segment its column's width less the gap.
       The gap is px, so it does not grow with the text and squeeze "W"
       past its column at double size on a 320px phone. Fixed 44px buttons
       needed more than a 320px phone has once the text is larger, and
       pushed Sunday off the screen. The 44px height stays
       the tap target. Named as Food's strip is, so a screen reader hears
       seven days as one week rather than seven loose buttons. */
    <div
      role="group"
      aria-label={
        days[0] ? `Week of ${formatDayMonthLong(days[0].date)}` : undefined
      }
      className="grid grid-cols-7 items-center gap-x-[6px]"
    >
      {days.map(function (day) {
        return (
          <button
            type="button"
            key={day.key}
            onClick={function () {
              haptic("select");
              onDayTap(day.key);
            }}
            /* The strip is a 7-way selector. `aria-pressed` is the
               selection state; adding it to the label as well would
               double-announce against it. */
            aria-pressed={day.isSelected}
            aria-current={day.isToday ? "date" : undefined}
            aria-label={
              // en-GB day-before-month, the app's one date treatment —
              // "Saturday 23 August", not "Saturday, August 23". The
              // capture spec's day-cell selector parses this shape;
              // weekStripCaptureSelector.test.tsx pins the two together.
              formatWeekdayDayMonth(day.date) +
              ", " +
              weekDayTraining(day) +
              // Kept, but named for what it is: `dayMap` counts meals, and
              // Food.tsx is the only writer of the collection it comes from.
              (day.hasActivity ? " (food logged)" : "") +
              (day.isToday ? " (today)" : "")
            }
            className="flex flex-col items-center gap-1.5 active:scale-[0.95] transition-transform w-full min-w-0 min-h-[44px] justify-center"
          >
            <WeekDayLetter date={day.date} isToday={day.isToday} />
            <WeekSegment day={day} selected={day.isSelected} />
          </button>
        );
      })}
    </div>
  );
}
