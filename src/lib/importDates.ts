/**
 * How the weight and food imports read a file's dates.
 *
 * A date written as three numbers does not say which of the first two is
 * the day: "03/04/2026" is 3 April in the UK and 4 March in the US. One
 * rule for both files. The whole file decides where it can: a first number
 * over 12 anywhere means day first, a second one means month first, and a
 * reading that lands weeks in the future is not the right one. Where it
 * cannot, the region the phone is set to decides, and where the phone names
 * none, or one that writes both ways, the person is asked
 * (`UnclearDateOrderError`).
 *
 * Read a row at a time, 1 to 12 April in a UK file became the fourth of
 * every month from January to December.
 */
import { localDateString } from "@/lib/dateHelpers";
import { deviceRegion, US_REGIONS } from "@/lib/deviceRegion";
import { UnclearDateOrderError, type DateOrder } from "@/lib/importResult";

/** Who settled the order: the file itself, the phone's region or the person.
 *  Null when no date in the file needed it. */
export type DateOrderSource = "file" | "region" | "person" | null;

export interface ImportDate {
  /** Local day, YYYY-MM-DD. */
  date: string;
  /** The moment, at noon for a date with no time. */
  ms: number;
}

export interface ImportDateReader {
  orderFrom: DateOrderSource;
  read(raw: string): ImportDate | null;
}

export interface ImportDateOptions {
  /** Local "YYYY-MM-DD"; a reading long after it is taken as the wrong one. */
  todayKey?: string;
  /** The person's answer, once they have been asked. */
  dateOrder?: DateOrder;
  /** The region the phone is set to; read from the phone when left out. */
  region?: string | null;
}

/** Regions besides the US and its territories that write the month first. */
const MONTH_FIRST_REGIONS: ReadonlySet<string> = new Set(["PH"]);
/** Regions where both ways are in everyday use, so it is asked. */
const EITHER_WAY_REGIONS: ReadonlySet<string> = new Set(["CA"]);

export function dateOrderForRegion(region: string | null): DateOrder | null {
  if (!region || EITHER_WAY_REGIONS.has(region)) return null;
  return US_REGIONS.has(region) || MONTH_FIRST_REGIONS.has(region)
    ? "mdy"
    : "dmy";
}

/* A diary can hold a meal planned for the days ahead, so a reading counts
   as "in the future" only past this. Swapping the day and the month moves a
   date by four weeks or more, so a wrong reading clears it. */
const PLANNED_AHEAD_DAYS = 14;

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

/** 1 to 12 for a month's name, whole or cut to three letters or more. */
function monthNumber(name: string): number | null {
  const lower = name.toLowerCase();
  const index = MONTHS.findIndex((month) => month.startsWith(lower));
  return lower.length < 3 || index === -1 ? null : index + 1;
}

interface Written {
  year: number;
  /** The two numbers as written, when the order has to be settled. */
  numbers?: [number, number];
  month?: number;
  day?: number;
  /** What follows the date. */
  rest: string;
}

function fullYear(text: string): number {
  const year = Number(text);
  return text.length === 2 ? 2000 + year : year;
}

function readWritten(raw: string): Written | null {
  const s = raw.trim();
  // 2026-10-12, 2026/10/12, 2026.10.12
  let m = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?!\d)/.exec(s);
  if (m)
    return {
      year: Number(m[1]),
      month: Number(m[3]),
      day: Number(m[4]),
      rest: s.slice(m[0].length),
    };
  // 12/10/2026, 12-10-26; a dotted date (12.10.2026) is always day first
  m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) {
    const [first, second] = [Number(m[1]), Number(m[3])];
    const year = fullYear(m[4]);
    const rest = s.slice(m[0].length);
    return m[2] === "."
      ? { year, day: first, month: second, rest }
      : { year, numbers: [first, second], rest };
  }
  // Oct 12, 2026
  m = /^([A-Za-z]{3,})\.?\s+(\d{1,2}),?\s+(\d{4})(?!\d)/.exec(s);
  if (m) {
    const month = monthNumber(m[1]);
    return month === null
      ? null
      : {
          year: Number(m[3]),
          month,
          day: Number(m[2]),
          rest: s.slice(m[0].length),
        };
  }
  // 12 Oct 2026, 12-Oct-26
  m = /^(\d{1,2})[\s-]+([A-Za-z]{3,})\.?,?[\s-]+(\d{4}|\d{2})(?!\d)/.exec(s);
  if (m) {
    const month = monthNumber(m[2]);
    return month === null
      ? null
      : {
          year: fullYear(m[3]),
          month,
          day: Number(m[1]),
          rest: s.slice(m[0].length),
        };
  }
  return null;
}

/** The time after a date ("T07:15:00", " 7:15 pm"), else noon. */
function readTime(rest: string): [number, number, number] {
  const m =
    /^[T,\s]*(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(?:([ap])\.?m\.?)?/i.exec(
      rest
    );
  if (!m) return [12, 0, 0];
  let hour = Number(m[1]);
  const lead = m[4]?.toLowerCase();
  if (lead === "a" && hour === 12) hour = 0;
  if (lead === "p" && hour < 12) hour += 12;
  if (hour > 23 || Number(m[2]) > 59) return [12, 0, 0];
  return [hour, Number(m[2]), Number(m[3] ?? 0)];
}

function buildDate(
  year: number,
  month: number,
  day: number,
  [hour, minute, second]: [number, number, number] = [12, 0, 0]
): ImportDate | null {
  if (year < 1970 || year > 2100) return null;
  const at = new Date(year, month - 1, day, hour, minute, second);
  if (
    at.getFullYear() !== year ||
    at.getMonth() !== month - 1 ||
    at.getDate() !== day
  )
    return null;
  return { date: localDateString(at), ms: at.getTime() };
}

/** Both readings of two numbers, each null where the calendar has no such
 *  day. */
function bothReadings(year: number, [first, second]: [number, number]) {
  return {
    dmy: buildDate(year, second, first),
    mdy: buildDate(year, first, second),
  };
}

const hasZone = (rest: string) => /\d(?:[Zz]|[+-]\d{2}:?\d{2})$/.test(rest);
/** A date a program wrote as midnight UTC: the day it names is the day. */
const isUtcMidnight = (rest: string) =>
  /^T00:00(?::00(?:\.0+)?)?[Zz]$/.test(rest);

/** Reads a file's dates by the one order the whole file is written in. */
export function importDateReader(
  cells: readonly string[],
  options: ImportDateOptions = {}
): ImportDateReader {
  const todayKey = options.todayKey ?? localDateString();
  const [y, mo, d] = todayKey.split("-").map(Number);
  const latest = localDateString(
    new Date(y, mo - 1, d + PLANNED_AHEAD_DAYS, 12)
  );

  const calendar = { dmy: false, mdy: false };
  const past = { dmy: false, mdy: false };
  let unclear: { written: string; readings: Record<DateOrder, string> } | null =
    null;
  let numeric = false;
  for (const cell of cells) {
    const written = readWritten(cell);
    if (!written?.numbers) continue;
    numeric = true;
    const { dmy, mdy } = bothReadings(written.year, written.numbers);
    if (dmy && !mdy) calendar.dmy = true;
    if (mdy && !dmy) calendar.mdy = true;
    if (!dmy || !mdy || dmy.date === mdy.date) continue;
    if (dmy.date <= latest && mdy.date > latest) past.dmy = true;
    if (mdy.date <= latest && dmy.date > latest) past.mdy = true;
    unclear ??= {
      written: cell.trim().split(/[\s,T]/)[0],
      readings: { dmy: dmy.date, mdy: mdy.date },
    };
  }

  /* The calendar first: a planned meal can sit in the future, a 13th month
     cannot. A file that says both, or neither, does not decide. */
  const decided = (seen: { dmy: boolean; mdy: boolean }): DateOrder | null =>
    seen.dmy === seen.mdy ? null : seen.dmy ? "dmy" : "mdy";
  const fromFile =
    decided(calendar) ??
    (calendar.dmy || calendar.mdy ? null : decided(past)) ??
    // Every date reads the same either way ("05/05/2026").
    (unclear ? null : "dmy");
  const region = options.region === undefined ? deviceRegion() : options.region;
  const order = options.dateOrder ?? fromFile ?? dateOrderForRegion(region);
  if (!order)
    throw new UnclearDateOrderError(unclear!.written, unclear!.readings);

  return {
    orderFrom: !numeric
      ? null
      : options.dateOrder
        ? "person"
        : fromFile
          ? "file"
          : "region",
    read(raw) {
      const written = readWritten(raw);
      if (!written) return null;
      const { rest } = written;
      if (hasZone(rest) && !isUtcMidnight(rest)) {
        const ms = Date.parse(raw.trim());
        if (Number.isFinite(ms))
          return { date: localDateString(new Date(ms)), ms };
      }
      const time = isUtcMidnight(rest) ? undefined : readTime(rest);
      if (!written.numbers)
        return buildDate(written.year, written.month!, written.day!, time);
      // The other way round only where the calendar has no such day.
      const [first, second] = written.numbers;
      const dmy = buildDate(written.year, second, first, time);
      const mdy = buildDate(written.year, first, second, time);
      return order === "dmy" ? (dmy ?? mdy) : (mdy ?? dmy);
    },
  };
}
