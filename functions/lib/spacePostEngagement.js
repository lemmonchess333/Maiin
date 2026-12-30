const { createHash } = require("node:crypto");
const { isBlockedBetweenInTransaction } = require("./blockGuard");
const { assertTransactionAccountsLive } = require("./deletionTransactionGuard");
/**
 * Space-post engagement (SOC-P2c) — the server-owned like ("props")
 * toggle for Community Space posts.
 *
 * Mirrors the activity-kudos lockdown (socialCounters.toggleKudos):
 * likeCount on the post is SERVER-OWNED (rules deny any client diff
 * touching it — the 2026-05-26 counter-forgery lesson), so the like
 * sub-doc and the counter flip in ONE transaction here, and the client
 * goes through the callable in index.js.
 *
 * Layout: spaces/{spaceId}/posts/{postId}/likes/{uid}
 *   — doc id IS the liker uid, so the toggle is naturally idempotent
 *     per user and a retry can't double-count.
 *
 * Visibility note: space posts are readable by ANY signed-in user
 * (rules), so liking deliberately does NOT require space membership —
 * membership gates POSTING, not encouragement. The register is
 * support; the cheapest social act should have the fewest gates.
 */

/** Thrown-code the callable maps to a generic permission error —
 *  never disclose whether a post exists vs was removed. */
const POST_NOT_ACCESSIBLE = "space-post-not-accessible";

/** Author of the weekly coach questions, which Tropos no longer writes.
 *  The posts already written are still in Firestore and an older build
 *  can still like or reply to one, so the callables keep this id out of
 *  notifications: it is not a user. Clients hide those posts. */
const COACH_AUTHOR_ID = "tropos-coach";
const { profilePhotoUrl } = require("./publicPhotoUrl");
const { MAX_DISPLAY_NAME_LENGTH } = require("../profileSanitizer");
const { pendingReportsOf } = require("./reportedWords");
const { refusedAddError } = require("./restriction");
const { MAX_COMMENT_LENGTH } = require("./commentLimit");

async function assertNoPostBlock(tx, firestore, authorId, uid) {
  if (await isBlockedBetweenInTransaction(tx, firestore, authorId, uid)) {
    const err = new Error("Post unavailable.");
    err.code = POST_NOT_ACCESSIBLE;
    throw err;
  }
}

async function toggleSpacePostLike({
  firestore,
  uid,
  spaceId,
  postId,
  increment,
  serverTimestamp,
  // A restricted account may take a like back but not give one (S4e).
  refuseAdd = false,
}) {
  if (!firestore || !uid || !spaceId || !postId) {
    throw new Error(
      "toggleSpacePostLike: firestore, uid, spaceId, postId required"
    );
  }
  const postRef = firestore
    .collection("spaces")
    .doc(spaceId)
    .collection("posts")
    .doc(postId);
  const likeRef = postRef.collection("likes").doc(uid);

  return firestore.runTransaction(async (txn) => {
    const postSnap = await txn.get(postRef);
    if (!postSnap.exists) {
      const err = new Error("Post unavailable.");
      err.code = POST_NOT_ACCESSIBLE;
      throw err;
    }
    await assertTransactionAccountsLive({ firestore, tx: txn, uids: [uid, postSnap.data().authorId] });
    await assertNoPostBlock(txn, firestore, postSnap.data().authorId, uid);
    const likeSnap = await txn.get(likeRef);
    if (likeSnap.exists) {
      txn.delete(likeRef);
      txn.update(postRef, { likeCount: increment(-1) });
      return { liked: false, postAuthorId: postSnap.data().authorId };
    }
    if (refuseAdd) throw refusedAddError();
    txn.set(likeRef, { createdAt: serverTimestamp() });
    txn.update(postRef, { likeCount: increment(1) });
    return { liked: true, postAuthorId: postSnap.data().authorId };
  });
}

/**
 * Add a comment to a Space post (SOC-P2g) — the socialCounters.addComment
 * discipline: comment doc + server-owned commentCount in ONE transaction.
 * No visibility gate beyond post-exists — space posts are readable by any
 * signed-in user, so commenting matches the read surface (the same
 * posture as likes: membership gates POSTING, not engagement).
 *
 * The avatar on the comment is the commenter's public profile photo, read
 * in the transaction (profilePhotoUrl), never a URL the request names.
 *
 * `clientId` is the app's id for one press of Post, kept over its retries:
 * a send whose answer was lost finds the comment it already wrote and is
 * answered with it (`alreadyPosted`), as on an activity's comments.
 */
async function addSpacePostComment({
  firestore,
  uid,
  spaceId,
  postId,
  text,
  authorName,
  clientId,
  increment,
  serverTimestamp,
}) {
  if (!firestore || !uid || !spaceId || !postId) {
    throw new Error(
      "addSpacePostComment: firestore, uid, spaceId, postId required"
    );
  }
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (trimmed.length < 1 || trimmed.length > MAX_COMMENT_LENGTH) {
    throw new Error(
      `addSpacePostComment: text must be 1-${MAX_COMMENT_LENGTH} chars`
    );
  }
  const name =
    typeof authorName === "string" && authorName.trim().length > 0
      ? authorName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH)
      : "Athlete";

  const postRef = firestore
    .collection("spaces")
    .doc(spaceId)
    .collection("posts")
    .doc(postId);
  if (
    clientId !== undefined &&
    (typeof clientId !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(clientId))
  ) {
    throw new Error("Invalid comment request.");
  }
  // Hashed with who sent it, so the id cannot claim another person's comment.
  const commentRef = clientId
    ? postRef
        .collection("comments")
        .doc(
          createHash("sha256")
            .update(JSON.stringify([spaceId, postId, uid, clientId]))
            .digest("hex")
        )
    : postRef.collection("comments").doc();

  return firestore.runTransaction(async (txn) => {
    const postSnap = await txn.get(postRef);
    if (!postSnap.exists) {
      const err = new Error("Post unavailable.");
      err.code = POST_NOT_ACCESSIBLE;
      throw err;
    }
    const postAuthorId = postSnap.data().authorId;
    await assertNoPostBlock(txn, firestore, postAuthorId, uid);
    if (clientId) {
      const previous = await txn.get(commentRef);
      if (previous.exists) {
        const old = previous.data() || {};
        if (old.authorId !== uid || old.text !== trimmed) {
          const err = new Error("Post unavailable.");
          err.code = POST_NOT_ACCESSIBLE;
          throw err;
        }
        return { commentId: commentRef.id, postAuthorId, alreadyPosted: true };
      }
    }
    const data = {
      authorId: uid,
      authorName: name,
      text: trimmed,
      createdAt: serverTimestamp(),
    };
    const photo = await profilePhotoUrl(txn, firestore, uid);
    if (photo) data.authorPhotoURL = photo;
    await assertTransactionAccountsLive({ firestore, tx: txn, uids: [uid, postSnap.data().authorId] });
    txn.set(commentRef, data);
    txn.update(postRef, { commentCount: increment(1) });
    return { commentId: commentRef.id, postAuthorId };
  });
}

/**
 * Delete a Space-post comment: its own author, or the author of the post it
 * is on, as on an activity (moderation takedowns go through the report
 * path). Doc delete + commentCount decrement in one transaction; all reads
 * before writes. A comment waiting on a report leaves its words with the
 * report (reportedWords.js).
 */
async function deleteSpacePostComment({
  firestore,
  uid,
  spaceId,
  postId,
  commentId,
  increment,
}) {
  if (!firestore || !uid || !spaceId || !postId || !commentId) {
    throw new Error(
      "deleteSpacePostComment: firestore, uid, spaceId, postId, commentId required"
    );
  }
  const postRef = firestore
    .collection("spaces")
    .doc(spaceId)
    .collection("posts")
    .doc(postId);
  const commentRef = postRef.collection("comments").doc(commentId);

  await firestore.runTransaction(async (txn) => {
    const postSnap = await txn.get(postRef);
    if (!postSnap.exists) {
      const err = new Error("Post unavailable.");
      err.code = POST_NOT_ACCESSIBLE;
      throw err;
    }
    const commentSnap = await txn.get(commentRef);
    if (!commentSnap.exists) {
      throw new Error(`deleteSpacePostComment: comment ${commentId} not found`);
    }
    const data = commentSnap.data();
    const postAuthorId = postSnap.data().authorId;
    if (!data || (data.authorId !== uid && postAuthorId !== uid)) {
      throw new Error("deleteSpacePostComment: not authorized");
    }
    await assertTransactionAccountsLive({
      firestore,
      tx: txn,
      uids: [uid, postAuthorId],
    });
    const reports = await pendingReportsOf({
      firestore,
      tx: txn,
      targetType: "space_post_comment",
      targetId: `${spaceId}:${postId}:${commentId}`,
    });
    reports.keep(data.text);
    txn.delete(commentRef);
    txn.update(postRef, { commentCount: increment(-1) });
  });
}

module.exports = {
  toggleSpacePostLike,
  addSpacePostComment,
  deleteSpacePostComment,
  POST_NOT_ACCESSIBLE,
  COACH_AUTHOR_ID,
};
