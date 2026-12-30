/**
 * What an import did, in words: how many records it added, how many the
 * file held, and what it left out and why. Every file import counts itself
 * into one `ImportCounts`, so none of them can leave rows out in silence.
 */
import { parseLocalDate } from "@/lib/dateHelpers";
import { formatDayMonthYear } from "@/utils/formatters";

/** An import that did not go through for a reason the person can do
 *  something about. Its message is written to be shown. */
export class ImportError extends Error {}

/** Which number of "03/04/2026" is the day: the first, or the second. */
export type DateOrder = "dmy" | "mdy";

/** Neither the file nor the phone says which number is the day. Carries one
 *  date from the file with both of its readings, to ask about. */
export class UnclearDateOrderError extends Error {
  readonly written: string;
  /** The same date read day first and month first, each YYYY-MM-DD. */
  readonly readings: Record<DateOrder, string>;
  constructor(written: string, readings: Record<DateOrder, string>) {
    super(`Couldn’t tell which way round ${written} is written.`);
    this.name = "UnclearDateOrderError";
    this.written = written;
    this.readings = readings;
  }
}

export interface ImportCounts {
  importedCount: number;
  /** The records in the file that are not in the account yet: more than were
   *  imported where the file holds more than one import takes. */
  newCount: number;
  /** The records left out because the account holds them. */
  alreadyHere: number;
  /** What the account holds with other figures that day, left as it was: a
   *  day's weigh-in, or a lift's sets. Never part of `alreadyHere`: the
   *  file's own figures were not kept. */
  different?: number;
  /** Rows dated after today. */
  futureRows?: number;
  /** Rows whose date could not be read. */
  unreadRows?: number;
  /** The days the dates came out as, said where the phone's region settled
   *  which number is the day, so a wrong guess can be seen. */
  readAs?: { from: string; to: string };
}

export interface ImportKind {
  one: string;
  many: string;
  /** Said of `ImportCounts.different`. */
  different?: (n: number) => string;
}

export const WORKOUTS: ImportKind = {
  one: "workout",
  many: "workouts",
  different: (n) =>
    n === 1
      ? "1 exercise already had different sets that day, so it stayed as it was."
      : `${n.toLocaleString()} exercises already had different sets that day, so they stayed as they were.`,
};
export const MEALS: ImportKind = { one: "meal", many: "meals" };
export const WEIGH_INS: ImportKind = {
  one: "weigh-in",
  many: "weigh-ins",
  different: (n) =>
    n === 1
      ? "1 day already had a different weigh-in, so it stayed as it was."
      : `${n.toLocaleString()} days already had a different weigh-in, so they stayed as they were.`,
};

const wereHere = (n: number) =>
  n === 1 ? "1 was already here." : `${n.toLocaleString()} were already here.`;

const leftOut = (rows: number, why: string) =>
  rows === 1
    ? `1 row had ${why}, so it was left out.`
    : `${rows.toLocaleString()} rows had ${why}, so they were left out.`;

/** The rows a file held that were not taken for their dates, a sentence a
 *  reason. */
function datesLeftOut(
  counts: Pick<ImportCounts, "futureRows" | "unreadRows">
): string[] {
  return [
    ...(counts.futureRows
      ? [leftOut(counts.futureRows, "a date in the future")]
      : []),
    ...(counts.unreadRows
      ? [leftOut(counts.unreadRows, "a date we couldn’t read")]
      : []),
  ];
}

/** Why a file gave nothing to import, with the dates where they are why. */
export function nothingFound(
  sentence: string,
  counts: Pick<ImportCounts, "futureRows" | "unreadRows">
): string {
  return [sentence, ...datesLeftOut(counts)].join(" ");
}

const day = (key: string) => formatDayMonthYear(parseLocalDate(key));

/** The toast an import ends with: what it added, and a line for the rest. */
export function importMessage(
  { one, many, different }: ImportKind,
  counts: ImportCounts
): { title: string; description?: string } {
  const { importedCount, newCount, alreadyHere } = counts;
  const lines: string[] = [];
  let title: string;
  if (importedCount === 0 && counts.different) {
    // Something in the file was not kept, so not all of it is here.
    title = `No new ${many} to add`;
    if (alreadyHere > 0) lines.push(wereHere(alreadyHere));
  } else if (importedCount === 0) {
    title =
      alreadyHere === 1
        ? `That ${one} is already here`
        : `All ${alreadyHere.toLocaleString()} ${many} are already here`;
  } else {
    title =
      importedCount < newCount
        ? `Imported the latest ${importedCount.toLocaleString()} of ${newCount.toLocaleString()} ${many}`
        : `Imported ${importedCount.toLocaleString()} ${importedCount === 1 ? one : many}`;
    if (importedCount < newCount)
      lines.push("Import the file again for the rest.");
    if (alreadyHere > 0) lines.push(wereHere(alreadyHere));
  }
  if (counts.different && different) lines.push(different(counts.different));
  lines.push(...datesLeftOut(counts));
  if (counts.readAs && importedCount > 0) {
    const { from, to } = counts.readAs;
    lines.push(
      from === to
        ? `The date was read as ${day(from)}.`
        : `The dates were read as ${day(from)} to ${day(to)}.`
    );
  }
  return lines.length > 0 ? { title, description: lines.join(" ") } : { title };
}

/** What a restore did: the records it put back, the ones it left because
 *  the account holds them, and the ones it could not read. */
export interface RestoreCounts {
  restored: number;
  alreadyHere: number;
  unread: number;
  /** Days of tape measurements in the file that the person did not agree to
   *  save. */
  notAgreed?: number;
}

/** The toast a restore ends with. */
export function restoreMessage({
  restored,
  alreadyHere,
  unread,
  notAgreed = 0,
}: RestoreCounts): { title: string; description?: string } {
  const lines: string[] = [];
  const allHere = restored === 0 && unread === 0 && notAgreed === 0;
  if (alreadyHere > 0 && !allHere) lines.push(wereHere(alreadyHere));
  if (unread > 0)
    lines.push(
      unread === 1
        ? "1 record couldn’t be read, so it was left out."
        : `${unread.toLocaleString()} records couldn’t be read, so they were left out.`
    );
  if (notAgreed > 0) lines.push("Your tape measurements were left out.");
  return {
    title: allHere
      ? "Everything in that backup is already here"
      : restored === 0
        ? notAgreed > 0
          ? "Nothing was added"
          : "Nothing new in that backup"
        : `Restored ${restored.toLocaleString()} ${restored === 1 ? "record" : "records"} from your backup`,
    ...(lines.length > 0 ? { description: lines.join(" ") } : {}),
  };
}
