"use strict";

/**
 * How the scheduled jobs read one person's sessions and meals.
 *
 * A job works on ten people at once in one process, and running out of
 * memory ends its run for everyone. A person may save any document they
 * like up to Firestore's one megabyte, which takes some twenty in memory, so
 * how many documents a read may return is not enough on its own. Every read
 * here:
 *   - names the fields it uses, the one it is ordered by among them, which
 *     leaves out a run's recorded route;
 *   - takes the newest first and stops at `limit`, and says when it did;
 *   - goes `PAGE_SIZE` documents at a time and keeps only what `take` makes
 *     of each, so one page is let go before the next is read. `take` returns
 *     a few plain values, never a field as it was stored;
 *   - waits its turn: `PAGES_AT_ONCE` pages are read at once, whoever they
 *     belong to, so ten people who all saved large documents fit too.
 * A caller with several of these for one person makes them one after the
 * other, for the same reason.
 */
const { isCalendarDate } = require("./dateUtils");
const { isActiveMealDoc } = require("./mealDocs");
const { isVolumeEligibleRun } = require("./runEligibility");

/** Documents of one person in memory at once. An ordinary week of sessions
 *  is one page. */
const PAGE_SIZE = 5;

/** Pages in memory at once in this process: fifteen documents, some 400 MB
 *  if every one were as large as Firestore takes. */
const PAGES_AT_ONCE = 3;

let reading = 0;
const waiting = [];

/** Runs `read` when fewer than PAGES_AT_ONCE others are running. */
async function inTurn(read) {
  if (reading < PAGES_AT_ONCE) reading += 1;
  // The one before hands its place over, so the count stays as it is.
  else await new Promise((resolve) => waiting.push(resolve));
  try {
    return await read();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else reading -= 1;
  }
}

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
    const query = (after ? newest.startAfter(after) : newest).limit(size);
    const found = await inTurn(async () => {
      const { docs } = await query.get();
      for (const doc of docs) {
        const row = take(doc.data() || {});
        if (row) rows.push(row);
      }
      after = docs[docs.length - 1];
      return docs.length;
    });
    read += found;
    if (found < size) return rows;
    if (read >= limit) {
      if (onLimit) onLimit();
      return rows;
    }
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

const isTimestamp = (value) =>
  !!value && typeof value.toDate === "function";

/** A run that counts, as those fields alone; null for one that does not. */
function takeRun(data) {
  if (!isVolumeEligibleRun(data)) return null;
  return {
    date: dayOf(data.date),
    completedAt: isTimestamp(data.completedAt) ? data.completedAt : undefined,
    distance: Number(data.distance),
    duration: Number(data.duration),
  };
}

/** The most of one person's sessions or meals a job reads from a few days
 *  or one week. Tropos heuristic. */
const WEEK_READ_LIMIT = 100;

/** A person's documents of `name` dated from one day to another, or on. */
function readDated(userRef, name, { from, to, fields, take }) {
  let query = userRef.collection(name).where("date", ">=", from);
  if (to) query = query.where("date", "<=", to);
  return readNewest(query, {
    orderBy: "date",
    limit: WEEK_READ_LIMIT,
    fields,
    take,
  });
}

/** A person's runs that count, dated from one day to another. */
const readRunsDated = (userRef, from, to) =>
  readDated(userRef, "runs", { from, to, fields: RUN_FIELDS, take: takeRun });

/** The days from `from` on that a person logged a workout, a run or food,
 *  as the rows `activeDateKeysFromLogs` reads (lib/activeDates.js). A run is
 *  looked for by when it finished, so one saved before runs had a `date` is
 *  found too. */
async function readLogsSince(userRef, { from, fromTimestamp }) {
  const workouts = await readDated(userRef, "workouts", {
    from,
    fields: ["date"],
    take: (data) => ({ date: dayOf(data.date) }),
  });
  const runs = await readNewest(
    userRef.collection("runs").where("completedAt", ">=", fromTimestamp),
    {
      orderBy: "completedAt",
      limit: WEEK_READ_LIMIT,
      fields: RUN_FIELDS,
      take(data) {
        const run = takeRun(data);
        return run && { ...run, completedAtMs: run.completedAt.toMillis() };
      },
    }
  );
  const meals = await readDated(userRef, "meals", {
    from,
    fields: ["date", "items", "deletedAt"],
    take: (data) =>
      isActiveMealDoc(data) && Array.isArray(data.items) && data.items.length > 0
        ? { date: dayOf(data.date), items: [true] }
        : null,
  });
  return { workouts, runs, meals };
}

module.exports = {
  PAGE_SIZE,
  PAGES_AT_ONCE,
  WEEK_READ_LIMIT,
  RUN_FIELDS,
  readNewest,
  readDated,
  dayOf,
  takeRun,
  readRunsDated,
  readLogsSince,
};
