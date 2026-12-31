"use strict";

/**
 * What a moderator's decision still has to do once it is committed.
 *
 * The commit takes the thing out of the app. What follows reaches further
 * than one transaction can, so the record says it is owed: `unfinishedSince`
 * on `reportAuthority/{reportId}`, set with the decision
 * (moderationHold.unfinished) and taken off when everything has been done:
 * what is kept is locked (keptReports.js), the links to a hidden feed post's
 * pictures are closed (hiddenPostLinks.js), and the person who wrote it and
 * whoever reported it are told (decisionNotices.js). The callable does it
 * straight away; what it did not get to, the hourly job does
 * (hourlyHeldPostSweep). Every step can run again and changes nothing the
 * second time.
 */

const { tellReporter, tellWriter } = require("./decisionNotices");
const { settleLinks } = require("./hiddenPostLinks");
const { finishKept } = require("./keptReports");
const { millisOf } = require("./socialPush");

/** How long the callable is left to finish before the job takes over. */
const LEFT_MS = 5 * 60 * 1000;
const SWEEP_PAGE = 50;

/** Goes round again when the decision changed while it was being finished:
 *  put back a moment after it was hidden, what is done last is the later. */
const ROUNDS = 3;

async function finishDecision({
  firestore,
  getBucket,
  id,
  deleteField,
  serverTimestamp,
}) {
  const ref = firestore.doc(`reportAuthority/${id}`);
  for (let round = 0; round < ROUNDS; round++) {
    const [snap, filed] = await Promise.all([
      ref.get(),
      firestore.doc(`reports/${id}`).get(),
    ]);
    const record = snap.exists ? snap.data() || {} : {};
    const report = filed.exists ? filed.data() || {} : {};
    if (!record.unfinishedSince) return false;

    if (record.kept) await finishKept({ firestore, getBucket, id });
    else await settleLinks({ firestore, getBucket, id, record });
    const decided = { firestore, record, report, serverTimestamp };
    await tellWriter(decided);
    await tellReporter(decided);

    const done = await firestore.runTransaction(async (tx) => {
      const now = await tx.get(ref);
      const since = now.exists ? (now.data() || {}).unfinishedSince : null;
      if (millisOf(since) !== millisOf(record.unfinishedSince)) return false;
      tx.update(ref, { unfinishedSince: deleteField() });
      return true;
    });
    if (done) return true;
  }
  return false;
}

/** Finish what `id` still owes, or leave it to the job: the decision itself
 *  stands, so the moderator is not told it failed. */
async function finishOrLeave({ logger, ...args }) {
  try {
    return await finishDecision(args);
  } catch (err) {
    logger.error("decisionFinish.failed", {
      id: args.id,
      message: err && err.message,
    });
    return false;
  }
}

async function sweepUnfinished({ firestore, now, ...args }) {
  const waiting = await firestore
    .collection("reportAuthority")
    .where("unfinishedSince", "<=", new Date(now - LEFT_MS))
    .limit(SWEEP_PAGE)
    .get();
  let done = 0;
  for (const doc of waiting.docs)
    if (await finishOrLeave({ firestore, id: doc.id, ...args })) done++;
  return done;
}

module.exports = { LEFT_MS, finishOrLeave, sweepUnfinished };
