import { format } from "date-fns";
import { cn } from "@/lib/utils";

/**
 * A day's letter in a week row, as Home's week and Food's week draw it
 * (owner, 28 November 2026: make the days readable at a glance).
 *
 * The letters were 12 px grey, today told apart by weight alone, and on
 * Home by an outline on its segment that hid what the day held. They are
 * 14 px now (`text-sm`, a size both screens already use), and today is the
 * letter in a filled disc of the foreground colour, as the iOS calendar
 * marks today and as Future and Ladder mark it on their week rows. It is
 * neutral chrome, not a sport's colour (DS10), and it leaves the segment
 * under it free to say what the day holds. The disc is sized in `em`, so
 * it grows with the phone's text size, and never past its day's column: at
 * double text on a 320 px phone it would have run 2 px off Food's
 * edge-to-edge strip.
 *
 * One letter, not two: the row is always the calendar week, so position
 * tells the two S's and the two T's apart, as on the iOS week row.
 */
export default function WeekDayLetter({
  date,
  isToday,
}: {
  date: Date;
  isToday: boolean;
}) {
  return (
    <span
      data-today-letter={isToday || undefined}
      className={cn(
        "inline-flex aspect-square w-[1.75em] max-w-full items-center justify-center rounded-full text-sm leading-none",
        isToday
          ? "bg-foreground font-bold text-background"
          : "font-semibold text-muted-foreground"
      )}
    >
      {format(date, "EEEEE")}
    </span>
  );
}
