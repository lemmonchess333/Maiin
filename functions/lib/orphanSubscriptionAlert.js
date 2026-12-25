"use strict";

/**
 * Telling the owner that somebody's card is still being charged on
 * troposfit.com for a Tropos account that has gone, so that they cancel it
 * in RevenueCat.
 *
 * Deleting an account can't cancel the subscription until the server holds
 * RevenueCat's v2 key (docs/qa/pre-launch-backlog.md), and the reminders
 * before a renewal go with the account. So the owner is told twice over:
 *   deleted  when an account goes whose subscription can still charge,
 *            queued by the deletion before it erases the record that says so
 *   charged  when RevenueCat reports a website payment and no account of
 *            Tropos's is there for it. The record of a deletion is kept for
 *            90 days and the renewal can be a year later, so an account
 *            nothing remembers counts as well.
 *
 * What is owed waits in `accountDeletionBilling`, beside the Stripe
 * cancellations, and the five-minute job (accountDeletionRetry.js
 * retryBilling) emails it and deletes it. A write that fails stops the
 * deletion, or has RevenueCat send its event again.
 */

const ledger = require("./accountDeletionLedger");
const { WEB_STORES, storedCanCharge } = require("./webSubscription");
const { buildOrphanSubscriptionAlert } = require("./webSubscriptionEmail");
const { alertRecipient } = require("./reportAlert");

const COLLECTION = "accountDeletionBilling";
/** RevenueCat's events for a payment it has taken. */
const PAYMENT_EVENTS = new Set(["INITIAL_PURCHASE", "RENEWAL"]);

function task({ alert, uid, sandbox, now }) {
  return {
    alert,
    uid,
    sandbox: sandbox === true,
    createdAt: new Date(now),
    nextAttemptAt: new Date(now),
  };
}

/** Queue the alert for an account being deleted. A deletion that fails
 *  runs again with the account's record still there, so the request
 *  remembers that the owner has been told. */
async function queueDeletedAccount({ firestore, uid, user, now }) {
  if (!storedCanCharge(user, now)) return;
  const request = await ledger.getDeletionStatus({ firestore, uid });
  if (request && request.webSubscriptionAlertedAt) return;
  await firestore.doc(`${COLLECTION}/web_${uid}`).set(
    task({
      alert: "deleted",
      uid,
      sandbox: (user.webSubscription || user.revenueCat).sandbox,
      now,
    })
  );
}

/** Queue the alert for a website payment with no account to turn Pro on
 *  for. Any other event is nothing to act on. */
async function queueOrphanCharge({
  firestore,
  uid,
  event,
  eventId,
  now = Date.now(),
}) {
  if (!PAYMENT_EVENTS.has(event.type)) return;
  if (!WEB_STORES.has(String(event.store || "").toLowerCase())) return;
  await firestore.doc(`${COLLECTION}/charge_${eventId || uid}`).set(
    task({
      alert: "charged",
      uid,
      sandbox: event.environment === "SANDBOX",
      now,
    })
  );
}

/** Email one queued alert. Throws when it could not be sent. The key makes
 *  Resend send it once if the job stops before it deletes the task. */
async function sendQueued({ firestore, id, data, sendEmail, now }) {
  await sendEmail({
    to: alertRecipient(),
    ...buildOrphanSubscriptionAlert(data),
    idempotencyKey: `orphanSubscription/${id}`,
  });
  if (data.alert === "deleted")
    await ledger.markWebSubscriptionAlerted({ firestore, uid: data.uid, now });
}

module.exports = { queueDeletedAccount, queueOrphanCharge, sendQueued };
