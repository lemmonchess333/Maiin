"use strict";

/**
 * Who the hourly reminder job writes to: anyone who has logged something in
 * the last fourteen days, food included.
 *
 * `lastActiveAt` alone does not say so. Only a saved workout or run stamps
 * it, because the leagues and the after-a-break emails read it as "trained",
 * so someone who keeps a streak on food has none, and the phone schedules
 * nothing itself once push carries a reminder. The job therefore pages
 * through every account and asks here, instead of asking the database for
 * the ones with a recent `lastActiveAt`.
 *
 * Someone who has logged nothing for a fortnight is left alone: the Monday
 * review counts anything ever logged as something to review, and without
 * this would push to them every week from then on.
 */
const { localDateKeyInTz } = require("./streakNudge");

const REMINDER_REACH_DAYS = 14;
const DAY_MS = 86400000;

/**
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} uid
 * @param {object} profile the account's own document, already read
 * @param {Date} now
 */
async function loggedLately(db, uid, profile, now) {
  const from = now.getTime() - REMINDER_REACH_DAYS * DAY_MS;
  const trained = profile.lastActiveAt;
  if (trained && trained.toMillis && trained.toMillis() >= from) return true;
  const fromKey = localDateKeyInTz(new Date(from), profile.timezone);
  if (!fromKey) return false;
  const meals = await db
    .collection(`users/${uid}/meals`)
    .where("date", ">=", fromKey)
    .limit(1)
    .select("date")
    .get();
  return !meals.empty;
}

module.exports = { REMINDER_REACH_DAYS, loggedLately };
