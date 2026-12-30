"use strict";

/**
 * How the scheduled jobs read one person's sessions and meals.
 *
 * A job works on ten people at once in one process, and running out of
 * memory ends its run for everyone. A person may save any document they
 * like up to Firestore's one megabyte, which takes some twenty in memory, so
 * how many documents a read may return is not enough on its own. Every read
 * here:
 *   - names the fields it uses, which leaves out a run's recorded route;
 *   - takes the newest first and stops at `limit`, and says when it did;
 *   - goes `PAGE_SIZE` documents at a time and keeps only what `take` makes
 *     of each, so one page is let go before the next is read. `take` returns
 *     a few plain values, never a field as it was stored.
 * A caller with several of these for one person makes them one after the
 * other, for the same reason.
 */
const { isCalendarDate } = require("./dateUtils");
const { isVolumeEligibleRun } = require("./runEligibility");

/** Documents of one person in memory at once. An ordinary week of sessions
 *  is one page. */
const PAGE_SIZE = 5;

/**
 * @param {FirebaseFirestore.Query} query the documents to read, with no order
 * @param {{ orderBy: string, fields: string[], limit: number,
 *   take: (data: object) => object | null, onLimit?: () => void }} options
 *   `take` returns null for a document that does not count
 * @returns {Promise<object[]>} what `take` made of each, newest first
 */
async function readNewest(query, { orderBy, fields, limit, take, onLimit }) {
  const newest = query.orderBy(orderBy, "desc").select(...fields);
  const rows = [];
  for (let read = 0, after = null; ; ) {
    const size = Math.min(PAGE_SIZE, limit - read);
    const page = after ? newest.startAfter(after) : newest;
    const { docs } = await page.limit(size).get();
    for (const doc of docs) {
      const row = take(doc.data() || {});
      if (row) rows.push(row);
    }
    read += docs.length;
    if (docs.length < size) return rows;
    if (read >= limit) {
      if (onLimit) onLimit();
      return rows;
    }
    after = docs[docs.length - 1];
  }
}

/** A stored day as a day key, or undefined when it is not one. */
const dayOf = (value) => (isCalendarDate(value) ? value : undefined);

/** What `isVolumeEligibleRun` reads of a run, and the day it was. */
const RUN_FIELDS = Object.freeze([
  "date",
  "completedAt",
  "distance",
  "duration",
  "isInvalid",
  "savedAnyway",
]);

/** A run that counts, as those fields alone; null for one that does not. */
function takeRun(data) {
  if (!isVolumeEligibleRun(data)) return null;
  return {
    date: dayOf(data.date),
    completedAt:
      data.completedAt && data.completedAt.toMillis
        ? data.completedAt
        : undefined,
    distance: Number(data.distance),
    duration: Number(data.duration),
  };
}

/** The most runs of one week or one day a job reads. */
const RUNS_READ = 50;

/** A person's runs that count, dated from one day to another, for the
 *  checks that count a week's runs. */
function readRunsDated(userRef, from, to) {
  return readNewest(
    userRef.collection("runs").where("date", ">=", from).where("date", "<=", to),
    { orderBy: "date", fields: RUN_FIELDS, limit: RUNS_READ, take: takeRun }
  );
}

module.exports = {
  PAGE_SIZE,
  RUNS_READ,
  RUN_FIELDS,
  readNewest,
  dayOf,
  takeRun,
  readRunsDated,
};
