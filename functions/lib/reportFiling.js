"use strict";

/**
 * Files a report, with the hide and the block the reporter ticked beside it,
 * as one commit that is safe to send again.
 *
 * The app used to do the three one after another: block, then report, then
 * hide. A block removes the reporter's follow, and a followers-only post can
 * be reported only by someone who follows its author, so "report and block"
 * on one blocked the author and then lost the report, for good. An answer
 * lost on the way back filed the same report twice.
 *
 * Now the three commit together or not at all, and the server knows a
 * repeat by what is asked: the same person's report of the same thing for
 * the same reason with the same note, while the first still waits for a
 * moderator, is the first. It answers with that report, files nothing and
 * sends no second email, after a lost answer or a restarted phone alike.
 * Nothing is stored to know it by: the report itself is the record, and it
 * goes with the reporter's account as reports already do. A report that has
 * been settled is no repeat, so the same thing can be reported again.
 */

const { CHILD_SAFETY, resolveReportTarget } = require("./reportTargets");
const { reportedCopy } = require("./reportedCopy");
const { transactionAccountsLive } = require("./deletionTransactionGuard");

/** What makes two reports the same one. */
const SAME = Object.freeze([
  "targetType",
  "category",
  "subReason",
  "freeformNote",
]);

/** The person's own report of this, still waiting for a moderator, or null.
 *  `tx` reads it inside a transaction. */
async function findPendingReport({ firestore, tx, uid, input }) {
  const query = firestore
    .collection("reports")
    .where("reporterId", "==", uid)
    .where("targetId", "==", input.targetId)
    .where("status", "==", "pending");
  const found = await (tx ? tx.get(query) : query.get());
  return (
    found.docs.find((doc) => {
      const stored = doc.data() || {};
      return SAME.every((key) => (stored[key] ?? null) === (input[key] ?? null));
    }) || null
  );
}

/** Both sides of a follow, and any request, between two people: what a
 *  block ends (blockUser in src/lib/socialApi.ts deletes the same six). */
function followEdges(firestore, uid, other) {
  return ["following", "followers", "followRequests"].flatMap((edge) => [
    firestore.doc(`${edge}/${uid}/users/${other}`),
    firestore.doc(`${edge}/${other}/users/${uid}`),
  ]);
}

/**
 * File `input` (normalizeCreateReportInput's) for `uid`.
 *
 * Answers `{ created, reportId, target, hidden, blocked }`. `target` is set
 * only on a report made now. `hidden` and `blocked` say what is now so, and
 * are false for what was not asked, or could not be done here:
 *   - a segment's maker is never blocked from its report, because the
 *     reporter is never told who made it and a block would tell them;
 *   - an account being deleted takes no new block (the rules refuse one).
 *
 * Throws reportTargets' error when the thing cannot be reported by them.
 */
async function fileReport({ firestore, uid, input, serverTimestamp }) {
  return firestore.runTransaction(async (tx) => {
    const pending = await findPendingReport({ firestore, tx, uid, input });
    const target = pending
      ? null
      : await resolveReportTarget({
          firestore,
          reader: tx,
          reporterUid: uid,
          targetType: input.targetType,
          targetId: input.targetId,
        });
    // Whom it is about, from the server's own record of it.
    const authorUid = target
      ? target.targetUid
      : ((await tx.get(firestore.doc(`reportAuthority/${pending.id}`))).data() ||
          {}).targetUid;

    const hides = input.hideFromFeed && input.targetType === "activity";
    const blocks =
      input.blockAuthor &&
      input.targetType !== "segment" &&
      !!authorUid &&
      authorUid !== uid &&
      (await transactionAccountsLive({
        firestore,
        tx,
        uids: [uid, authorUid],
      }));
    const hideRef = firestore.doc(`users/${uid}/hiddenPosts/${input.targetId}`);
    const blockRef = firestore.doc(`blocks/${uid}/users/${authorUid}`);
    const [hide, block] = await Promise.all([
      hides ? tx.get(hideRef) : null,
      blocks ? tx.get(blockRef) : null,
    ]);

    let reportRef = pending && pending.ref;
    if (target) {
      reportRef = firestore.collection("reports").doc();
      // The report is user evidence; the separate, Rules-denied authority
      // record is the server-issued proof its target was resolved when it
      // was made. They commit together: an unmarked report is intentionally
      // dismiss-only.
      tx.create(reportRef, {
        reporterId: uid,
        targetType: target.targetType,
        targetId: target.targetId,
        targetUid: target.targetUid,
        reason: input.reason,
        category: input.category,
        ...(input.subReason ? { subReason: input.subReason } : {}),
        ...(input.freeformNote ? { freeformNote: input.freeformNote } : {}),
        hideFromFeed: input.hideFromFeed,
        blockAuthor: input.blockAuthor,
        status: "pending",
        createdAt: serverTimestamp(),
      });
      tx.create(firestore.doc(`reportAuthority/${reportRef.id}`), {
        version: 1,
        targetType: target.targetType,
        targetId: target.targetId,
        targetUid: target.targetUid,
        issuedAt: serverTimestamp(),
        // What it said when it was reported, whatever becomes of it.
        reported: reportedCopy(target),
        // Kept apart from the report, whose reason goes with the account of
        // the person who made it (lib/keptReports.js).
        ...(input.subReason === CHILD_SAFETY ? { childSafety: true } : {}),
      });
    }
    if (hide && !hide.exists)
      tx.set(hideRef, {
        hiddenAt: serverTimestamp(),
        ...(authorUid ? { authorId: authorUid } : {}),
      });
    if (block) {
      if (!block.exists) tx.set(blockRef, { blockedAt: serverTimestamp() });
      for (const edge of followEdges(firestore, uid, authorUid))
        tx.delete(edge);
    }
    return {
      created: !!target,
      reportId: reportRef.id,
      target,
      hidden: !!hide,
      blocked: !!block,
    };
  });
}

module.exports = { fileReport, findPendingReport };
