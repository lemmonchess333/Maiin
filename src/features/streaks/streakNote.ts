import { readString, scopedKey, writeString } from "@/lib/localStore";
import { parseLocalDate } from "@/lib/dateHelpers";

/**
 * The last day this account's streak is kept through (`keptThroughAfter`),
 * as this phone last worked it out.
 *
 * The streak is read after Home has drawn, so on the morning after a day
 * off its row would arrive late and push the week down. Home asks this
 * first whether there may be one, and only then waits. The streak itself
 * still decides what is said: a log made on another phone, or a covered day
 * already spent, ends with no row.
 */
const keyFor = (uid: string) => scopedKey("tropos.streak-kept", uid);

export function keepStreakNote(uid: string, keptThrough: string): void {
  if (readString(keyFor(uid)) !== keptThrough)
    writeString(keyFor(uid), keptThrough);
}

/** The day after the last kept one is still inside the streak. One more is
 *  the missed day it may cover, and a rest day or two can follow that. */
const FIRST_DAY = 2;
const LAST_DAY = 4;

/** Whether a day may have been missed that today can still make up. */
export function streakMayNeedToday(uid: string, todayKey: string): boolean {
  const kept = readString(keyFor(uid));
  if (!kept || !/^\d{4}-\d{2}-\d{2}$/.test(kept)) return false;
  const since = Math.round(
    (parseLocalDate(todayKey).getTime() - parseLocalDate(kept).getTime()) /
      86_400_000
  );
  return since >= FIRST_DAY && since <= LAST_DAY;
}
