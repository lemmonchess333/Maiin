/**
 * Rate limiter — extracted from index.js into an importable module so
 * integration tests can drive it against the Firestore emulator without
 * pulling in the rest of index.js (CORS, cloud-functions exports, etc.).
 *
 * `isRateLimited` takes a `db` (firebase-admin Firestore instance) as its
 * first argument so the caller controls which project / emulator they
 * target. index.js wraps it with the production `admin.firestore()`
 * instance; tests pass an emulator-bound instance.
 *
 * `checkMonthlyQuota` and its `SCAN_LIMITS` table used to live here too.
 * Both were dead — the daily quota in `lib/aiScanQuota.js`
 * (F1b) is what gates the AI endpoints. Deleting them also removed a
 * hazard: that function wrote `scanUsage/{uid}` with a NON-merging
 * `tx.set` in the old `{ count, month }` shape, which is the same
 * document the daily quota keeps its `ai` counter in. Any future call
 * site would have silently wiped a user's daily count.
 */

const { pruneOldTimestamps } = require("./helpers");
const admin = require("./lib/adminSdk");

/**
 * Checks whether a user has exceeded `maxCalls` within `windowMs`.
 * Uses a Firestore transaction so concurrent requests cannot both
 * observe `recent.length === maxCalls - 1` and both succeed (audit
 * P0 #1 race window).
 *
 * Fail-closed: a transaction error returns `true` (rate limited).
 * The rate limiter gates cost-sensitive AI invocations; a transient
 * Firestore error must never silently grant unlimited paid calls.
 * `failOpen` is an opt-in for callers that may proceed without a durable
 * quota decision; the default stays fail-closed.
 *
 * `throwOnError` is for a retried trigger that drops something for good
 * when it is over the limit: a count that could not be read is thrown, so
 * the delivery is tried again and the drop only ever follows a real count.
 *
 * `receiptRef` is for an immutable, server-marked source event: reserving
 * its allowance and setting `_rateLimitAccepted` happen atomically. A
 * redelivery reads that fresh document and never consumes allowance twice,
 * including after the rolling window or limiter TTL has expired. The source
 * is also deleted in that SAME transaction on quota denial, so an older
 * denied delivery cannot delete it after a newer delivery admits it at the
 * window boundary. The caller must not delete a denied source separately.
 * The source must forbid clients from setting/updating the marker. This option throws
 * on transaction errors so a retried trigger preserves the source rather
 * than treating an unavailable count as a reason to delete it.
 *
 * `now` is the clock the window is measured on, in epoch milliseconds. A
 * test that needs a set time passes it here and leaves the global clock
 * alone: the Firestore client times each call on `Date.now()`, so a pinned
 * one puts every deadline in the past and no call ends.
 *
 * @param {FirebaseFirestore.Firestore} db
 * @param {string} uid
 * @param {string} action
 * @param {number} maxCalls
 * @param {number} windowMs
 * @param {{ failOpen?: boolean, throwOnError?: boolean, receiptRef?: FirebaseFirestore.DocumentReference, now?: number }} [options]
 * @returns {Promise<boolean>} true if rate-limited (should block)
 */
async function isRateLimited(
  db,
  uid,
  action,
  maxCalls,
  windowMs,
  { failOpen = false, throwOnError = false, receiptRef, now = Date.now() } = {}
) {
  const rl = db.collection("rateLimits").doc(`${uid}_${action}`);
  try {
    return await db.runTransaction(async (tx) => {
      if (receiptRef) {
        const source = await tx.get(receiptRef);
        // A stale trigger cannot spend quota for, or re-create, a source
        // another writer already removed. Only a fresh server receipt counts.
        if (!source.exists) return true;
        if (source.data()._rateLimitAccepted === true) return false;
      }
      const doc = await tx.get(rl);
      const data = doc.exists ? doc.data() : { timestamps: [] };
      const recent = pruneOldTimestamps(data.timestamps, now, windowMs);
      if (recent.length >= maxCalls) {
        if (receiptRef) tx.delete(receiptRef);
        return true;
      }
      recent.push(now);
      const trimmed = recent.slice(-maxCalls);
      tx.set(rl, {
        timestamps: trimmed,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
        // Nothing in the record counts once its newest call is a window
        // old, so the rateLimits TTL policy (firestore.indexes.json)
        // deletes it then. Before, every record was kept for good,
        // including the password-reset ones keyed by an address.
        expiresAt: new Date(now + windowMs),
      });
      if (receiptRef) tx.update(receiptRef, { _rateLimitAccepted: true });
      return false;
    });
  } catch (err) {
    console.error(`Rate limiter error for ${uid}/${action}:`, err.message);
    if (receiptRef || throwOnError) throw err;
    return !failOpen;
  }
}

/**
 * The same question for calls that arrive a dozen at a time and cost
 * little, such as the photos on a page of the feed.
 *
 * `isRateLimited` reads and writes one document per account and action in a
 * transaction, so calls that arrive together wait for each other: eight at
 * once took seconds on the emulator. Here each call adds one to the
 * account's count for this window and reads the count beside it, with no
 * transaction, so none waits. Calls in flight together can each miss the
 * others, so one burst may pass the limit by its own size. A count that
 * cannot be read or written lets the call through: whoever asks must still
 * decide for itself whether the account may have what it wants, and nothing
 * paid for per call belongs behind this.
 *
 * One document a window, `{uid}_{action}_{window}`, which the rateLimits
 * TTL policy deletes once the window is over, and account deletion with the
 * rest of the account's (accountDeletionSocial.js scans the uid's prefix).
 *
 * @returns {Promise<boolean>} true if over the limit (should block)
 */
async function isOverCount(
  db,
  uid,
  action,
  maxCalls,
  windowMs,
  { now = Date.now() } = {}
) {
  const window = Math.floor(now / windowMs);
  const ref = db.collection("rateLimits").doc(`${uid}_${action}_${window}`);
  try {
    const [before] = await Promise.all([
      ref.get(),
      ref.set(
        {
          count: admin.firestore.FieldValue.increment(1),
          expiresAt: new Date((window + 2) * windowMs),
        },
        { merge: true }
      ),
    ]);
    // The read may have met this call's own increment, or been before it.
    return before.exists && before.data().count > maxCalls;
  } catch (err) {
    console.error(`Rate count error for ${uid}/${action}:`, err.message);
    return false;
  }
}

module.exports = {
  isOverCount,
  isRateLimited,
};
