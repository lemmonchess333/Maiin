/**
 * Whether Progress's Food page should hold a place for the two target rows
 * of "How the days went" while the days' targets are read, from what this
 * phone saw the last time they landed.
 *
 * A finished food day is judged against the target saved that day, and a
 * day with none saved is judged against nothing (`foodDays`). Most
 * accounts have one for every food day, so the page holds the rows'
 * places while the targets are read and they fill in without moving the
 * cards under them. An account whose food days have no saved target (days
 * logged before targets were saved, or on a phone that never wrote them)
 * gets no rows: for it the held section opened and then closed, and the
 * cards under it jumped up by its height on every visit.
 *
 * So the phone keeps the one fact that tells the two apart: that the last
 * read of a range found nothing to judge. Per account and per range, since
 * a week can have none where a month has some. Nothing kept means the rows
 * are expected, which is the common case and a first visit's only guess.
 */
import { readString, remove, writeString } from "./localStore";

function memoryKey(uid: string, range: string): string {
  return `${uid}:tropos.progress.foodDayTargets.${range}`;
}

/** Whether to hold the target rows' places for this account and range. */
export function foodDayTargetRowsExpected(
  uid: string | null | undefined,
  range: string
): boolean {
  if (!uid) return true;
  return readString(memoryKey(uid, range)) !== "none";
}

/** Keeps what a finished read found: days judged, or none. */
export function keepFoodDayTargetRows(
  uid: string,
  range: string,
  judged: boolean
): void {
  if (judged) remove(memoryKey(uid, range));
  else writeString(memoryKey(uid, range), "none");
}
