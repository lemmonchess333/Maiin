"use strict";

/**
 * The words of a reported comment, kept while its report waits.
 *
 * A report names a comment and copies none of it, so deleting the comment
 * left a moderator with nothing to read. Whoever deletes it, the person who
 * wrote it or the author of the post it is on, its words go onto the
 * reportAuthority record of each pending report of it, in the transaction
 * that deletes the comment. No client reads that record (firestore.rules),
 * and the words are removed when the report is settled (resolveReport); the
 * record goes when the account they came from is deleted
 * (accountDeletionSocial.js).
 */

/** The most pending reports of one comment that keep its words: a write
 *  each, within one transaction. */
const REPORTS_KEPT = 200;

/** The comments a kept record can stand in for, and what its id holds. */
const ID_PARTS = Object.freeze({
  comment: ["activityId"],
  space_post_comment: ["spaceId", "postId"],
});

/**
 * Reads the pending reports of one comment. Returns `keep(text)`, which
 * queues the writes: a transaction's reads all come before its writes.
 */
async function pendingReportsOf({ firestore, tx, targetType, targetId }) {
  const reports = await tx.get(
    firestore
      .collection("reports")
      .where("targetId", "==", targetId)
      .where("status", "==", "pending")
      .limit(REPORTS_KEPT)
  );
  const authorities = await Promise.all(
    reports.docs.map((report) =>
      tx.get(firestore.collection("reportAuthority").doc(report.id))
    )
  );
  // The record the server wrote decides what was reported, never the
  // report itself.
  const mine = authorities.filter((snap) => {
    const authority = snap.exists ? snap.data() || {} : null;
    return (
      authority !== null &&
      authority.targetType === targetType &&
      authority.targetId === targetId &&
      typeof authority.reportedBody !== "string"
    );
  });
  return {
    keep(text) {
      if (typeof text !== "string" || !text) return;
      for (const authority of mine) {
        tx.update(authority.ref, { reportedBody: text });
      }
    },
  };
}

/**
 * The target a report's own record still describes once its comment is gone,
 * in the shape reportTargets.resolveReportTarget returns, or null when no
 * words were kept. `removed` says there is nothing left to hide; the person
 * who wrote it can still be restricted.
 */
function removedTarget(authority) {
  const parts = authority && ID_PARTS[authority.targetType];
  if (
    !parts ||
    typeof authority.reportedBody !== "string" ||
    typeof authority.targetId !== "string" ||
    typeof authority.targetUid !== "string"
  ) {
    return null;
  }
  const ids = authority.targetId.split(":");
  return {
    targetType: authority.targetType,
    targetId: authority.targetId,
    targetUid: authority.targetUid,
    targetRef: null,
    removed: true,
    preview: {
      authorId: authority.targetUid,
      authorName: null,
      text: authority.reportedBody,
      ...Object.fromEntries(parts.map((key, i) => [key, ids[i]])),
    },
  };
}

module.exports = { REPORTS_KEPT, pendingReportsOf, removedTarget };
