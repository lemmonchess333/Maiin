import {
  addLocalDays,
  localDateString,
  parseLocalDate,
  WEEK_STARTS_ON,
} from "@/lib/dateHelpers";
import {
  formatDayMonthLong,
  formatDayMonthYearLong,
  formatMonth,
  formatWeekdayDayMonth,
  keepTogether,
} from "@/utils/formatters";

/**
 * The streak page's month (Mob1 call 4): each day of a month marked as
 * logged, the plan's rest day, a day off, or none of them.
 *
 * "Logged" is the streak's own active day (`computeActiveDateSet`): a
 * workout, a valid run or a meal with something in it. The streak counts
 * all three, so a calendar marking only the trained days would show
 * gaps inside a streak that has none. "Rest" is one of the plan's rest
 * days the current streak counts (App1 Q32), and "off" a day the grace
 * bridged inside it (`bridgedDates`, Streak1): never more than one in
 * seven, and shown only after the fact. They were one mark, "Covered",
 * which said a planned rest and a day with nothing on it were the same
 * thing (owner, 26 December 2026, §14bb). "Held" is a day the streak stood
 * still over because the person was ill or hurt (`heldDates`, D2): marked
 * apart, since it is not in the count. A day still to come, and today
 * before anything is logged, carry no mark: the page never says a streak
 * is at risk.
 */
export type StreakDayState =
  | "logged"
  | "rest"
  | "off"
  | "held"
  | "none"
  | "ahead"
  /** Before the first day the streak reads: nothing is known of it. */
  | "unread";

export interface StreakCalendarDay {
  key: string;
  /** The day of the month, 1 to 31. */
  date: number;
  state: StreakDayState;
  isToday: boolean;
  /** What a screen reader says for the day: "Monday 19 October, logged". */
  label: string;
}

export interface StreakMonth {
  /** "October 2026". */
  title: string;
  /** Empty cells before the 1st, for a week that starts on Monday. */
  leadingBlanks: number;
  days: StreakCalendarDay[];
}

const STATE_WORDS: Record<StreakDayState, string> = {
  logged: "logged",
  rest: "rest day",
  off: "day off",
  held: "ill or hurt",
  none: "nothing logged",
  ahead: "",
  unread: "",
};

/** The first of the month holding `dayKey`. */
export function monthOf(dayKey: string): Date {
  const d = parseLocalDate(dayKey);
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/** The earliest month the streak can show: its reads reach back
 *  `windowDays` (`STREAK_WINDOW_DAYS`), and nothing older is known. */
export function earliestStreakMonth(
  todayKey: string,
  windowDays: number
): Date {
  return monthOf(streakReadFrom(todayKey, windowDays));
}

/** The first day the streak's reads reach (`streakWindowStart`). */
export function streakReadFrom(todayKey: string, windowDays: number): string {
  return localDateString(addLocalDays(parseLocalDate(todayKey), -windowDays));
}

/**
 * A month of the streak. `readFrom` is the first day the streak's reads
 * cover (`streakWindowStart`): the earliest month it can show starts
 * before it, and a day before it says nothing, logged or not, rather than
 * "nothing logged" over days that may have been.
 */
export function streakMonth(
  month: Date,
  logged: ReadonlySet<string>,
  kept: {
    /** The plan's rest days the streak counts. */
    rest: readonly string[];
    /** The days off it covers, one in any seven. */
    off: readonly string[];
    /** The days it stood still over: ill or hurt. */
    held?: readonly string[];
  },
  todayKey: string,
  readFrom?: string
): StreakMonth {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const length = new Date(
    month.getFullYear(),
    month.getMonth() + 1,
    0
  ).getDate();
  const rest = new Set(kept.rest);
  const off = new Set(kept.off);
  const held = new Set(kept.held);
  const days: StreakCalendarDay[] = [];
  for (let date = 1; date <= length; date++) {
    const d = new Date(first.getFullYear(), first.getMonth(), date);
    const key = localDateString(d);
    const isToday = key === todayKey;
    const state: StreakDayState = logged.has(key)
      ? "logged"
      : rest.has(key)
        ? "rest"
        : off.has(key)
          ? "off"
          : held.has(key)
            ? "held"
            : key >= todayKey
              ? "ahead"
              : readFrom && key < readFrom
                ? "unread"
                : "none";
    const name = `${formatWeekdayDayMonth(d)}${isToday ? ", today" : ""}`;
    days.push({
      key,
      date,
      state,
      isToday,
      label: STATE_WORDS[state] ? `${name}, ${STATE_WORDS[state]}` : name,
    });
  }
  return {
    title: `${formatMonth(first)} ${first.getFullYear()}`,
    leadingBlanks: (first.getDay() - WEEK_STARTS_ON + 7) % 7,
    days,
  };
}

/**
 * The line under the count: the days the streak runs over. "3–26 December"
 * once today is in it, "Since 3 December" while today is still open, which
 * a last day of yesterday would call over. Yesterday covered takes its
 * place, Streak1's one word of reassurance, after the fact: the day itself
 * says the rest when it is tapped. Null with no streak.
 */
export function streakDatesLine({
  streak,
  todayKept,
  off,
  held = [],
  todayKey,
}: {
  streak: number;
  /** Today is logged, or the plan's rest day: the streak holds it. */
  todayKept: boolean;
  off: readonly string[];
  /** The days it stood still over: inside the dates, and not in the count. */
  held?: readonly string[];
  todayKey: string;
}): string | null {
  if (streak <= 0) return null;
  const today = parseLocalDate(todayKey);
  const yesterday = addLocalDays(today, -1);
  if (off.includes(localDateString(yesterday))) return "Yesterday was covered";
  const last = todayKept ? today : yesterday;
  const lastKey = localDateString(last);
  const stood = held.filter((day) => day <= lastKey).length;
  const first = addLocalDays(last, 1 - streak - stood);
  const oneYear = first.getFullYear() === today.getFullYear();
  const day = (d: Date) =>
    keepTogether(oneYear ? formatDayMonthLong(d) : formatDayMonthYearLong(d));
  if (!todayKept) return `Since ${day(first)}`;
  if (streak === 1 && !stood) return "Started today";
  if (oneYear && first.getMonth() === last.getMonth())
    return keepTogether(`${first.getDate()}–${formatDayMonthLong(last)}`);
  return `${day(first)} – ${day(last)}`;
}

/** What a chosen day was, as far as the streak itself knows: the words
 *  under its date, or null when what was logged says it. */
export function dayWords(
  day: Pick<StreakCalendarDay, "state" | "isToday">,
  streak: number,
  /** What logging today makes a streak that missed yesterday. */
  pickUp: number | null = null
): string | null {
  switch (day.state) {
    case "logged":
      return null;
    case "rest":
      return "Your plan’s rest day. It keeps your streak going.";
    case "off":
      return "Nothing logged. One day off in any seven is covered.";
    case "held":
      return "A day off for being ill or hurt doesn’t break your streak, or count towards it.";
    default:
      if (!day.isToday) return "Nothing logged.";
      // An open day, never a warning (Streak1).
      if (pickUp)
        return `Log a lift, run or meal today to reach ${pickUp} days.`;
      return streak > 0
        ? "Nothing logged yet."
        : "Log a workout, a run or a meal and your streak starts.";
  }
}
