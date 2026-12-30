"use strict";
const { isBlockedBetweenInTransaction } = require("./blockGuard");
const { assertTransactionAccountsLive } = require("./deletionTransactionGuard");

/**
 * Server-side activity-visibility gate for child interactions (packet 13).
 *
 * Kudos, comments, and comment reactions must obey the SAME access boundary
 * as the parent activity. Firestore Rules enforce this for parent reads, but
 * the counter/comment/reaction callables bypass rules and previously checked
 * only that the parent EXISTS — so a former follower or a stranger holding an
 * activity ID could still interact with (and generate notifications for)
 * content they can no longer view.
 *
 * The parent MUST be read inside the caller's transaction: a pre-transaction
 * read opens a follow/unfollow race between the visibility check and the
 * mutation. What follows from it (both accounts, both blocks, the follow)
 * is asked for at once: a trip to the database is about a tenth of a second.
 */

function notAccessible() {
  const error = new Error("activity-not-accessible");
  error.code = "activity-not-accessible";
  return error;
}

/**
 * Read the parent activity inside `tx` and require the same visibility
 * relation Firestore Rules use (public, owner, or accepted follower).
 * Returns the activity data on success; throws `activity-not-accessible`
 * (stable code) otherwise — the callers map that to a generic
 * permission-denied so the response never discloses existence/visibility.
 *
 * @param {object} args
 * @param {FirebaseFirestore.Transaction} args.tx
 * @param {FirebaseFirestore.Firestore} args.firestore
 * @param {FirebaseFirestore.DocumentReference} args.activityRef
 * @param {string} args.uid
 */
async function assertCanInteractWithActivity({
  tx, firestore, activityRef, uid, allowBlockedRemoval = false,
}) {
  const activitySnap = await tx.get(activityRef);
  if (!activitySnap.exists) throw notAccessible();

  const activity = activitySnap.data() || {};
  const { authorId, visibility } = activity;
  const open = authorId === uid || visibility === "public";
  const byFollowing =
    !open &&
    visibility === "followers" &&
    typeof authorId === "string" &&
    authorId.length > 0;

  const [, blocked, follower] = await Promise.all([
    assertTransactionAccountsLive({ firestore, tx, uids: [uid, authorId] }),
    allowBlockedRemoval
      ? false
      : isBlockedBetweenInTransaction(tx, firestore, authorId, uid),
    byFollowing
      ? tx.get(
          firestore
            .collection("followers")
            .doc(authorId)
            .collection("users")
            .doc(uid)
        )
      : null,
  ]);
  if (blocked) throw notAccessible();
  if (!open && !(follower && follower.exists)) throw notAccessible();
  return activity;
}

module.exports = { assertCanInteractWithActivity, notAccessible };
