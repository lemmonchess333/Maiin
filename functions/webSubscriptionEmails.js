// The emails owed for Pro bought by card on troposfit.com, once an hour:
// the reminders before a renewal, the notice after it, the end of a
// subscription, and a confirmation the purchase itself could not send. Which
// one is due, and what each says, are lib/webSubscription.js and
// lib/webSubscriptionEmail.js.
//
// `webSubscription.nextNoticeAt` is the next instant one is owed, so an hour
// with nothing due reads nothing. For each account that has one, RevenueCat
// is read again first (revenueCat.js syncUser), so somebody who cancelled a
// minute ago is not told that they are about to be charged.
//
// The same run tells the owner about an account paying for Pro in two
// places (`billingConflict`), so the website's payment can be refunded.
//
// 1st-gen, like every export here: firebase-functions/v1.
const functions = require("firebase-functions/v1");
const { defineSecret } = require("firebase-functions/params");
const admin = require("./lib/adminSdk");
const { SCHEDULED_CAP } = require("./lib/runtimeCaps");
const accountDeletionLocks = require("./lib/accountDeletionLocks");
const webSubscription = require("./lib/webSubscription");
const { sendWebSubscriptionNotice } = require("./lib/webSubscriptionNotice");
const { buildDoublePaymentAlert } = require("./lib/webSubscriptionEmail");
const { alertRecipient } = require("./lib/reportAlert");
const { authEmail, redact } = require("./lib/authEmail");
const { sendViaResend } = require("./email/accountEmails");
const { syncUser } = require("./revenueCat");
const jobRuns = require("./lib/jobRuns");

// Both are already provisioned and bound elsewhere; defineSecret registers
// by name.
const RESEND_API_KEY = defineSecret("RESEND_API_KEY");
const REVENUECAT_REST_KEY = defineSecret("REVENUECAT_REST_KEY");

/** How long an email waits for RevenueCat to answer. After that it goes on
 *  what the last sync said: the end of a contract has to be confirmed
 *  within 24 hours of cancelling. "lapsed" always waits: a payment that
 *  came in late would make it false. */
const WAIT_FOR_REFRESH_MS = 12 * 3_600_000;
const SWEEP_TIME_LIMIT_MS = 240_000;

/** Send everything one account is owed. Returns what happened, as fixed
 *  codes for the run's log: the notices sent, or why there were none. */
async function sendOwed(uid, deps) {
  const { db, nowMs, logger } = deps;
  const userRef = db.collection("users").doc(uid);
  const read = async () => (await userRef.get()).data() || {};
  const dueIn = (data) =>
    webSubscription.dueNotice(data.webSubscription, {
      nowMs,
      timeZone: data.timezone,
    });

  let data = await read();
  if (!(await deps.shouldProceed(db, uid))) return ["account-deleting"];
  const first = dueIn(data);
  if (first) {
    try {
      await deps.refresh(uid);
      data = await read();
    } catch (err) {
      if (first.key === "lapsed" || nowMs - first.from < WAIT_FOR_REFRESH_MS)
        return ["revenuecat-unavailable"];
      logger.warn("webSubscriptionSweep: sending without a fresh read", {
        uid,
        error: redact(err && (err.code || err.message)),
      });
    }
  }

  const outcomes = [];
  for (let due = dueIn(data); due; due = dueIn(data)) {
    const outcome = await sendWebSubscriptionNotice({
      uid,
      notice: due.key,
      record: data.webSubscription,
      timeZone: data.timezone,
      nowMs,
      getEmail: deps.getEmail,
      sendEmail: deps.sendEmail,
    });
    if (outcome !== "emailed") {
      outcomes.push(outcome);
      break;
    }
    await mark(db, userRef, data.webSubscription, due.key, nowMs);
    outcomes.push(due.key);
    data = await read();
  }
  if (!outcomes.length) {
    // Nothing is due any more: they cancelled, or its time has passed.
    await settle(db, userRef, nowMs);
    outcomes.push("nothing-due");
  }
  return outcomes;
}

/** Mark `key` as sent, only while the record is about the same purchase. */
async function mark(db, userRef, sentFor, key, sentAtMs) {
  await db.runTransaction(async (txn) => {
    const snap = await txn.get(userRef);
    const user = snap.exists ? snap.data() || {} : {};
    const current = user.webSubscription;
    if (!current || current.periodStartedAt !== sentFor.periodStartedAt) return;
    txn.update(userRef, {
      webSubscription: webSubscription.markSent(current, key, {
        sentAtMs,
        timeZone: user.timezone,
      }),
    });
  });
}

/** Move `nextNoticeAt` on, so an account owed nothing is not read again. */
async function settle(db, userRef, nowMs) {
  await db.runTransaction(async (txn) => {
    const snap = await txn.get(userRef);
    const user = snap.exists ? snap.data() || {} : {};
    const current = user.webSubscription;
    if (!current) return;
    const next = webSubscription.nextNoticeAt(current, {
      nowMs,
      timeZone: user.timezone,
    });
    if (next !== current.nextNoticeAt)
      txn.update(userRef, { "webSubscription.nextNoticeAt": next });
  });
}

/** Tell the owner about one account paying twice, once. */
async function alertOwner(uid, conflict, deps) {
  const { db, nowMs } = deps;
  await deps.sendEmail({
    to: deps.ownerEmail,
    ...buildDoublePaymentAlert({ uid, conflict }),
    idempotencyKey: `billingConflict/${uid}/${conflict.key}`,
  });
  const userRef = db.collection("users").doc(uid);
  await db.runTransaction(async (txn) => {
    const snap = await txn.get(userRef);
    const current = snap.exists ? (snap.data() || {}).billingConflict : null;
    if (!current || current.key !== conflict.key) return;
    txn.update(userRef, {
      "billingConflict.alertAt": null,
      "billingConflict.alertedAt": new Date(nowMs).toISOString(),
    });
  });
  return ["owner-told"];
}

/** One run. */
async function runSweep(deps) {
  const {
    db,
    nowMs,
    logger,
    clock = Date.now,
    timeLimitMs = SWEEP_TIME_LIMIT_MS,
  } = deps;
  const started = clock();
  const now = new Date(nowMs).toISOString();
  const users = db.collection("users");
  const [owed, conflicts] = await Promise.all([
    users.where("webSubscription.nextNoticeAt", "<=", now).get(),
    users.where("billingConflict.alertAt", "<=", now).get(),
  ]);
  const jobs = [
    ...owed.docs.map((doc) => [doc.id, () => sendOwed(doc.id, deps)]),
    ...conflicts.docs.map((doc) => [
      doc.id,
      () => alertOwner(doc.id, doc.data().billingConflict, deps),
    ]),
  ];
  const outcomes = {};
  const count = (key) => {
    outcomes[key] = (outcomes[key] || 0) + 1;
  };
  for (const [uid, job] of jobs) {
    if (clock() - started > timeLimitMs) {
      count("stopped-at-time-limit");
      break;
    }
    try {
      (await job()).forEach(count);
    } catch (err) {
      count("failed");
      logger.error("webSubscriptionSweep: failed", {
        uid,
        error: redact(err && err.message),
      });
    }
  }
  return outcomes;
}

function productionDeps(nowMs) {
  const db = admin.firestore();
  return {
    db,
    nowMs,
    logger: functions.logger,
    shouldProceed: (database, uid) =>
      accountDeletionLocks.shouldSystemWriteProceed(
        database,
        uid,
        "webSubscriptionSweep"
      ),
    refresh: (uid) =>
      syncUser({
        db,
        uid,
        apiKey: process.env.REVENUECAT_REST_KEY,
        fetchImpl: fetch,
        logger: functions.logger,
      }),
    getEmail: authEmail,
    sendEmail: sendViaResend,
    ownerEmail: alertRecipient(),
  };
}

// Hourly, on UTC, twenty minutes off the trial reminder's run. Reminders go
// at 10:20 in the person's own zone; the rest within the hour.
exports.webSubscriptionSweep = functions
  .runWith({
    ...SCHEDULED_CAP,
    secrets: [RESEND_API_KEY, REVENUECAT_REST_KEY],
  })
  .pubsub.schedule("20 * * * *")
  .timeZone("Etc/UTC")
  .onRun(() =>
    // Recorded in jobRuns/webSubscriptionSweep with the count of each
    // outcome; a failed run is recorded as failed (lib/jobRuns.js).
    jobRuns.recordJobRun(
      admin.firestore(),
      "webSubscriptionSweep",
      async () => {
        try {
          const outcomes = await runSweep(productionDeps(Date.now()));
          functions.logger.log("webSubscriptionSweep: done", outcomes);
          return outcomes;
        } catch (err) {
          functions.logger.error("webSubscriptionSweep: run failed", {
            error: redact(err && err.message),
          });
          throw err;
        }
      }
    )
  );

exports._internals = { WAIT_FOR_REFRESH_MS, runSweep };
