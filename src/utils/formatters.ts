/**
 * Formatting utilities for display values across the app.
 */
import { liftUnitLabel, liftVolumeIn, type LiftUnit } from "@/lib/liftLoad";

/**
 * Format lifting volume (stored as kg) in the lifter's unit (500 → "500",
 * 1500 → "1.5k", 1,500,000 → "1.5M"). Millions are their own step because a lifetime
 * total reaches them in a year or two of regular lifting, and "1500.0k"
 * was wider than History's Lifetime tile on a 320 px phone.
 */
export function formatVolume(
  kg: number,
  liftUnit: LiftUnit
): { value: string; unit: string } {
  if (kg <= 0) return { value: "\u2014", unit: "" };
  const amount = liftVolumeIn(kg, liftUnit);
  const unit = liftUnitLabel(liftUnit);
  if (amount >= 1000) {
    const thousands = (amount / 1000).toFixed(1);
    if (Number(thousands) < 1000) return { value: thousands + "k", unit };
    return { value: (amount / 1_000_000).toFixed(1) + "M", unit };
  }
  return { value: String(Math.round(amount)), unit };
}

/**
 * Abbreviate a number with a "k" suffix past 1000 (e.g. 1500 -> "1.5k",
 * 500 -> "500"). The single home for the thousands-abbreviation that was
 * previously hand-rolled per chart with drifting decimal precision
 * (VolumeChart's axis used 0 decimals while its own tooltip used 1, so a
 * 1500 kg bar sat against a gridline labelled "2k").
 */
export function abbreviateK(n: number): string {
  if (!Number.isFinite(n)) return "0";
  if (Math.abs(n) >= 1000) return (n / 1000).toFixed(1) + "k";
  return String(Math.round(n));
}

/**
 * Round parts to integer percentages that sum to EXACTLY 100
 * (largest-remainder method). Independent Math.round per slice can total
 * 99 or 101 (33.3/33.3/33.4 -> 33+33+33), which reads as an arithmetic
 * error in any labelled breakdown. Zero/empty totals return all zeros.
 */
export function percentagesSummingTo100(values: number[]): number[] {
  const total = values.reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map((v) => ((Number.isFinite(v) ? v : 0) / total) * 100);
  const floors = exact.map(Math.floor);
  let remainder = 100 - floors.reduce((s, v) => s + v, 0);
  // Distribute the leftover points to the largest fractional parts.
  const order = exact
    .map((v, i) => ({ frac: v - floors[i], i }))
    .sort((a, b) => b.frac - a.frac);
  const result = [...floors];
  for (const { i } of order) {
    if (remainder <= 0) break;
    result[i] += 1;
    remainder -= 1;
  }
  return result;
}

/**
 * A day written in en-GB. The formatter is built once, on the first call,
 * and kept: `toLocaleDateString` builds one each time, which costs more
 * than the writing, and Progress writes hundreds of dates. It was the
 * largest cost of the app's own code in opening that page; without it the
 * page's long tasks came to about 15% less (medians of five loads at a
 * quarter of a desktop's speed, 21 December 2026).
 *
 * A formatter also keeps the time zone it was built in, so one kept
 * through a flight would name the wrong day. The day's own year, month
 * and date are handed over as UTC and written as UTC: what is written is
 * the device's day, wherever it is now.
 */
function dayText(options: Intl.DateTimeFormatOptions): (d: Date) => string {
  let format: Intl.DateTimeFormat | null = null;
  /* en-GB shortens September to "Sept", the one month in four letters, so a
     column of dates stepped out of line and an axis label ran wide. */
  const short = options.month === "short";
  return (d) => {
    // As `toLocaleDateString` says it; `format` would throw.
    if (Number.isNaN(d.getTime())) return "Invalid Date";
    format ??= new Intl.DateTimeFormat("en-GB", {
      ...options,
      timeZone: "UTC",
    });
    const text = format.format(
      Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
    );
    return short ? text.replace("Sept", "Sep") : text;
  };
}

const DAY_MONTH = dayText({ day: "numeric", month: "short" });
const DAY_MONTH_YEAR = dayText({
  day: "numeric",
  month: "short",
  year: "numeric",
});
const WEEKDAY_DAY_MONTH = dayText({
  weekday: "long",
  day: "numeric",
  month: "long",
});
const DAY_MONTH_LONG = dayText({ day: "numeric", month: "long" });
const SHORT_WEEKDAY = dayText({ weekday: "short" });
const WEEKDAY = dayText({ weekday: "long" });
const MONTH_YEAR = dayText({ month: "long", year: "numeric" });
const SHORT_MONTH_YEAR = dayText({ month: "short", year: "numeric" });
const SHORT_MONTH = dayText({ month: "short" });
const MONTH = dayText({ month: "long" });
const DAY_MONTH_YEAR_LONG = dayText({
  day: "numeric",
  month: "long",
  year: "numeric",
});

/**
 * "20 Mar" — the one home for the day+month display label that was
 * hand-rolled as toLocaleDateString("en-GB", { day, month }) in four
 * analytics files (chart tooltips, PR dates, aria summaries).
 */
export function formatDayMonth(d: Date): string {
  return DAY_MONTH(d);
}

/** "20 Mar 2026" — the year-carrying variant (tooltip detail lines). */
export function formatDayMonthYear(d: Date): string {
  return DAY_MONTH_YEAR(d);
}

/** "Sat 11 Oct" — the short weekday form (a session's day in a list, Home's
 *  kicker). Built from its two parts because engines disagree on the
 *  whole: Chromium's ICU writes "Sat, 11 Oct", Node's "Sat 11 Oct". */
export function formatShortWeekdayDayMonth(d: Date): string {
  return `${SHORT_WEEKDAY(d)} ${DAY_MONTH(d)}`;
}

/** "Saturday 22 August" — the long weekday form (sheet subtitles). The
 *  en-GB order, like the two helpers above: an absent locale follows the
 *  DEVICE, so it renders "Saturday, August 22" on a US phone — the bug
 *  class a 2026-08-22 sweep found six of. */
export function formatWeekdayDayMonth(d: Date): string {
  return WEEKDAY_DAY_MONTH(d);
}

/** "22 August" — the month in full, without a weekday (an aria-label's
 *  "Week of 22 August"). */
export function formatDayMonthLong(d: Date): string {
  return DAY_MONTH_LONG(d);
}

/** "Mon": the weekday alone, short ("Done Tue", a day column's head). */
export function formatShortWeekday(d: Date): string {
  return SHORT_WEEKDAY(d);
}

/** "Monday": the weekday alone, in full ("The next one starts Monday."). */
export function formatWeekday(d: Date): string {
  return WEEKDAY(d);
}

/** "November 2026": a month and its year (a heading over a month's list). */
export function formatMonthYear(d: Date): string {
  return MONTH_YEAR(d);
}

/** "Nov 2026": a month and its year, short (the edition a medal carries). */
export function formatShortMonthYear(d: Date): string {
  return SHORT_MONTH_YEAR(d);
}

/** "Nov": the month alone, short (a medal's edition across two months). */
export function formatShortMonth(d: Date): string {
  return SHORT_MONTH(d);
}

/** "November": the month alone, in full ("You're in for November."). */
export function formatMonth(d: Date): string {
  return MONTH(d);
}

/** "22 August 2026" — the full month with its year (a race's date, said
 *  in full). */
export function formatDayMonthYearLong(d: Date): string {
  return DAY_MONTH_YEAR_LONG(d);
}

/** "Saturday 22 August 2026" — the long weekday form with its year.
 *  Built on formatWeekdayDayMonth rather than asked of Intl with a year,
 *  which puts a comma after the weekday ("Saturday, 22 August 2026") that
 *  none of the forms above carries. */
export function formatWeekdayDayMonthYear(d: Date): string {
  return `${formatWeekdayDayMonth(d)} ${d.getFullYear()}`;
}

/**
 * "07:10", "13:13" — a clock time of day: 24-hour, the hour zero-padded,
 * in the device's time zone. The app's one time format, as day-first is
 * its one date order. Built from the hours and minutes, not by Intl,
 * whose time follows a locale's convention, so the same moment would
 * read two ways on two phones. Not for an elapsed time ("23:41"): that
 * is formatClock. timeTreatment.test.ts keeps this the only one.
 */
export function formatTimeOfDay(d: Date): string {
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

/** U+2212, the typographic minus. A screen reader says it as "minus",
 *  where it reads the hyphen a negative number prints with as "dash", and
 *  it is the width of the plus beside it. */
export const MINUS_SIGN = "\u2212";

/**
 * A figure with its sign, given its size already written the way it
 * should read: `withSign(-2400, formatCalories(2400))` is "−2,400",
 * `withSign(3, "3")` is "+3". Negative takes the true minus (MINUS_SIGN),
 * not the hyphen `toFixed` and `toLocaleString` print, and a size that
 * reads as zero ("0", "0.00") takes no sign at all, so a rate of −0.001
 * is not "−0.00". unitTreatment.test.ts refuses the hand-rolled
 * `x > 0 ? "+" : ""`, which leaves a negative to print its hyphen.
 */
export function withSign(value: number, magnitude: string): string {
  if (!/[1-9]/.test(magnitude)) return magnitude;
  return `${value < 0 ? MINUS_SIGN : "+"}${magnitude}`;
}

/** A signed figure to `decimals` places: "+0.25", "−0.27", "0.00". */
export function formatSigned(value: number, decimals = 0): string {
  return withSign(value, Math.abs(value).toFixed(decimals));
}

/**
 * A span of time in words, its units spaced like every other unit's:
 * "45 s", "12 min", "1 h", "1 h 5 min". Whole minutes by default, rounded,
 * which is what a planned or estimated span needs; `seconds` keeps the
 * part minute, which an interval's work time needs ("1 min 30 s"). Under
 * a minute is always seconds. Not for a stopwatch or a run's moving time,
 * which read as a clock: that is formatClock.
 */
export function formatDuration(
  totalSeconds: number,
  { seconds = false }: { seconds?: boolean } = {}
): string {
  const total = Math.max(0, Math.round(totalSeconds));
  if (total < 60) return `${total} s`;
  const wholeMinutes = seconds
    ? Math.floor(total / 60)
    : Math.round(total / 60);
  const h = Math.floor(wholeMinutes / 60);
  const m = wholeMinutes % 60;
  const s = seconds ? total % 60 : 0;
  return [h > 0 && `${h} h`, m > 0 && `${m} min`, s > 0 && `${s} s`]
    .filter(Boolean)
    .join(" ");
}

/**
 * The spaces in a short phrase made non-breaking, so a line that wraps
 * keeps "180 g", "30 Aug" or "target 2,350" whole. A lone "g" under
 * "target 180" reads as a second, unexplained figure.
 */
export function keepTogether(phrase: string): string {
  return phrase.replace(/ /g, "\u00A0");
}

/**
 * A sentence whose hyphened words stay whole when it wraps: "weigh-ins" and
 * "4-week" were cut at the hyphen, "from your meals and weigh-" over "ins".
 * A word joiner after the hyphen, which draws nothing, rather than U+2011:
 * Barlow has no such hyphen, so the phone's own font drew a shorter one.
 */
export function keepHyphens(sentence: string): string {
  return sentence.replace(/(\w-)(?=\w)/g, "$1\u2060");
}

/**
 * Facts on one line with a middot between them ("6 of 7 days · This is your
 * longest"). The dot is tied to the fact before it, so a line that wraps
 * ends with a dot and never starts with one. For a string: a line of its
 * own is `MetaLine`, which drops the dot at the break.
 */
export function joinFacts(
  facts: readonly (string | false | null | undefined)[]
): string {
  return facts.filter(Boolean).join("\u00A0· ");
}

/** What is left of a week or a month, given in ms: "3 days left", "30 hours
 *  left" inside two days, "9 min left". The challenges and the league's
 *  row say it alike. */
export function timeLeftWords(ms: number): string {
  const days = Math.floor(ms / 86_400_000);
  if (days > 1) return `${days} days left`;
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 1) return hours === 1 ? "1 hour left" : `${hours} hours left`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min left`;
}

/** Format distance, showing "—" when zero/null */
export function formatDistance(km: number | null | undefined): string {
  if (!km || km <= 0) return "\u2014";
  return km.toFixed(1);
}

/**
 * Elapsed or remaining time as a clock: "m:ss" below an hour, "h:mm:ss"
 * from an hour ("0:08", "1:12", "1:01:01"). Rounds to the nearest second
 * and clamps at zero; a caller that needs floor/ceil semantics (a
 * stopwatch, a countdown) rounds before passing. Replaced twelve local
 * copies across the run, workout and share surfaces.
 */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mmss = `${m}:${String(sec).padStart(2, "0")}`;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
    : mmss;
}
