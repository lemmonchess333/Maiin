"use strict";

const ledger = require("./accountDeletionLedger");
const { STUCK_AFTER_ATTEMPTS } = require("./deletionAlert");
const orphanSubscriptionAlert = require("./orphanSubscriptionAlert");

async function cancelStripeSubscription({ stripeSubscriptionId }) {
  if (!process.env.STRIPE_SECRET_KEY)
    throw new Error("Stripe cancellation is unavailable");
  const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY, {
    timeout: 10000,
    maxNetworkRetries: 1,
  });
  try {
    await stripe.subscriptions.cancel(stripeSubscriptionId);
  } catch (error) {
    if (error.code !== "resource_missing") throw error;
  }
}

/** Try one task of `accountDeletionBilling`: `settle` does it, and the task
 *  is deleted once it has, or waits longer after each failure. */
async function attemptTask({ ref, settle, logger, now }) {
  const snap = await ref.get();
  if (!snap.exists) return false;
  const data = snap.data();
  try {
    await settle(data);
    await ref.delete();
    return false;
  } catch (error) {
    // Never log provider/customer identifiers or copy them into the user-readable ledger.
    logger.warn(
      data.alert
        ? "deleteAccount.web_subscription_alert_failed"
        : "deleteAccount.subscription_cancel_failed",
      {
        uid: data.uid || ref.id,
        code: error.code || error.status || "unavailable",
      }
    );
    const attempts = (data.attempts || 0) + 1;
    await ref.update({
      attempts,
      nextAttemptAt: new Date(
        now + Math.min(3600000, 60000 * 2 ** Math.min(attempts, 6))
      ),
    });
    return true;
  }
}

function attemptCancellation({ ref, cancel, logger, now }) {
  return attemptTask({
    ref,
    settle: ({ stripeSubscriptionId }) =>
      cancel({ stripeSubscriptionId, logger }),
    logger,
    now,
  });
}

/** The billing step of a deletion, before anything is erased: a legacy
 *  Stripe subscription is cancelled, and one bought on the website, which
 *  the server can't cancel yet, is queued for the owner. */
async function queueAndCancelSubscription({
  firestore,
  uid,
  cancelStripeSubscription: cancel,
  logger,
  now,
}) {
  const user = await firestore.collection("users").doc(uid).get();
  // As below, a failed write here stops the deletion.
  await orphanSubscriptionAlert.queueDeletedAccount({
    firestore,
    uid,
    user: user.data(),
    now,
  });
  const ref = firestore.doc(`accountDeletionBilling/${uid}`);
  if (user.data()?.stripeSubscriptionId) {
    // A failed write here MUST stop deletion: this is the only durable copy
    // from which cancellation can recover after the user profile is erased.
    await ref.set(
      {
        stripeSubscriptionId: user.data().stripeSubscriptionId,
        createdAt: new Date(now),
        nextAttemptAt: new Date(now),
      },
      { merge: true }
    );
  }
  return attemptCancellation({
    ref,
    cancel: cancel || cancelStripeSubscription,
    logger,
    now,
  });
}

/**
 * Tell the owner, once, about a request that keeps failing. Without this it
 * was retried every five minutes with nobody told; the executor now backs off,
 * and after STUCK_AFTER_ATTEMPTS attempts `sendAlert` gets the request.
 * A failure here is logged and never stops the retries.
 */
async function alertIfStuck({ firestore, uid, sendAlert, logger }) {
  if (!sendAlert) return;
  try {
    const snap = await firestore
      .collection("accountDeletionRequests")
      .doc(uid)
      .get();
    const request = snap.exists ? snap.data() : null;
    if (
      !request ||
      request.status !== "failed_cleanup" ||
      request.stuckAlertedAt ||
      (Number(request.attemptCount) || 0) < STUCK_AFTER_ATTEMPTS
    )
      return;
    const { sent } = await sendAlert(request);
    if (sent) await ledger.markStuckAlerted({ firestore, uid });
  } catch (error) {
    logger.warn("deleteAccount.stuck_check_failed", {
      uid,
      code: error.code || "unavailable",
    });
  }
}

async function resumeDeletions({
  firestore,
  deleteAccount,
  auth,
  storageBucket,
  logger,
  sendAlert,
  now = Date.now(),
  deadline = Date.now() + 450000,
}) {
  // Version gate: this worker may resume only requests authorised through the
  // new executor. It never initiates deletion for historical/abandoned records.
  const pending = await firestore
    .collection("accountDeletionRequests")
    .where("resumeVersion", "==", 2)
    .where("status", "in", ["running", "failed_cleanup", "pending_cleanup"])
    .where("nextAttemptAt", "<=", new Date(now))
    .orderBy("nextAttemptAt")
    .limit(10)
    .get();
  for (const doc of pending.docs) {
    if (Date.now() >= deadline) break;
    const data = doc.data();
    if (!["running", "failed_cleanup", "pending_cleanup"].includes(data.status))
      continue;
    try {
      await deleteAccount({
        firestore,
        auth,
        storageBucket,
        logger,
        uid: doc.id,
        cancelStripeSubscription,
        deadline,
        now: Date.now(),
      });
    } catch (error) {
      logger.warn("deleteAccount.retry_pending", {
        uid: doc.id,
        code: error.code || "unavailable",
      });
      await alertIfStuck({ firestore, uid: doc.id, sendAlert, logger });
    }
  }
}

/** The tasks still owed: Stripe cancellations that failed, and the alerts
 *  about website subscriptions (orphanSubscriptionAlert.js), which only this
 *  job sends, as the one of the two with the email key. */
async function retryBilling({
  firestore,
  logger,
  now = Date.now(),
  cancel = cancelStripeSubscription,
  sendEmail,
  deadline = Date.now() + 60000,
}) {
  const pending = await firestore
    .collection("accountDeletionBilling")
    .where("nextAttemptAt", "<=", new Date(now))
    .limit(20)
    .get();
  for (const doc of pending.docs) {
    if (Date.now() >= deadline) break;
    if (doc.data().alert)
      await attemptTask({
        ref: doc.ref,
        settle: (data) =>
          orphanSubscriptionAlert.sendQueued({
            firestore,
            id: doc.id,
            data,
            sendEmail,
            now,
          }),
        logger,
        now,
      });
    else await attemptCancellation({ ref: doc.ref, cancel, logger, now });
  }
}

module.exports = {
  queueAndCancelSubscription,
  cancelStripeSubscription,
  resumeDeletions,
  retryBilling,
  alertIfStuck,
};
