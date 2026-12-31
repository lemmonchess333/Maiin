/**
 * A Community Space post: its likes ("props") and its comments, for the
 * callables in index.js (SOC-P2c, SOC-P2g). What happens to them is in
 * postEngagement.js; here is where a Space post keeps them and who may
 * reach it.
 *
 * likeCount and commentCount on the post are SERVER-OWNED (rules deny any
 * client diff touching them: the 2026-05-26 counter-forgery lesson).
 *
 * Layout: spaces/{spaceId}/posts/{postId}/likes/{uid}
 *   — doc id IS the liker uid, so a like is naturally idempotent
 *     per user and a retry can't double-count.
 *
 * Visibility note: space posts are readable by ANY signed-in user
 * (rules), so liking and commenting deliberately do NOT require space
 * membership — membership gates POSTING, not encouragement. The register
 * is support; the cheapest social act should have the fewest gates.
 */

const postEngagement = require("./postEngagement");
const { isBlockedBetweenInTransaction } = require("./blockGuard");
const { assertTransactionAccountsLive } = require("./deletionTransactionGuard");

/** Thrown-code the callable maps to a generic permission error —
 *  never disclose whether a post exists vs was removed. */
const POST_NOT_ACCESSIBLE = "space-post-not-accessible";

/** Author of the weekly coach questions, which Tropos no longer writes.
 *  The posts already written are still in Firestore and an older build
 *  can still like or reply to one, so the callables keep this id out of
 *  notifications: it is not a user. Clients hide those posts. */
const COACH_AUTHOR_ID = "tropos-coach";

function notAccessible() {
  const err = new Error("Post unavailable.");
  err.code = POST_NOT_ACCESSIBLE;
  return err;
}

/** The post's data, or the refusal when it is gone. */
async function readPost({ txn, post }) {
  const snap = await txn.get(post);
  if (!snap.exists) throw notAccessible();
  return snap.data();
}

/** A post in a Space, for postEngagement.js, which says what each part is
 *  for. Its ids are `[spaceId, postId]`. */
const SPACE_POST = {
  where(firestore, spaceId, postId) {
    const post = firestore
      .collection("spaces")
      .doc(spaceId)
      .collection("posts")
      .doc(postId);
    return {
      post,
      props: post.collection("likes"),
      comments: post.collection("comments"),
    };
  },
  propsCount: "likeCount",
  unavailable: notAccessible,

  /* Both accounts live and neither blocking the other. */
  async admit(at, reads) {
    const { txn, firestore, uid } = at;
    const data = await readPost(at);
    const [, blocked, ...rest] = await Promise.all([
      assertTransactionAccountsLive({
        firestore,
        tx: txn,
        uids: [uid, data.authorId],
      }),
      isBlockedBetweenInTransaction(txn, firestore, data.authorId, uid),
      ...reads(),
    ]);
    if (blocked) throw notAccessible();
    return [data, ...rest];
  },

  async admitRemoval(at, check) {
    const { txn, firestore, uid } = at;
    const data = await readPost(at);
    await check(data);
    await assertTransactionAccountsLive({
      firestore,
      tx: txn,
      uids: [uid, data.authorId],
    });
  },
};

/**
 * Gives a Space post a like, or takes it back: `wanted` true or false for
 * the one the person asked for. An app build from before 31 December 2026
 * says neither, and its call turns the like the other way.
 *
 * Returns: { liked, alreadyGiven?, postAuthorId }, which the callable hands
 * to the app.
 */
async function toggleSpacePostLike({
  firestore,
  uid,
  spaceId,
  postId,
  increment,
  serverTimestamp,
  // A restricted account may take a like back but not give one (S4e).
  refuseAdd = false,
  wanted,
}) {
  if (!firestore || !uid || !spaceId || !postId) {
    throw new Error(
      "toggleSpacePostLike: firestore, uid, spaceId, postId required"
    );
  }
  const { given, authorId, ...rest } = await postEngagement.setProps(
    SPACE_POST,
    [spaceId, postId],
    { firestore, uid, wanted, refuseAdd, increment, serverTimestamp }
  );
  return { liked: given, ...rest, postAuthorId: authorId };
}

/**
 * Adds a comment to a Space post.
 *
 * Returns: { commentId, alreadyPosted?, postAuthorId }.
 */
async function addSpacePostComment({ spaceId, postId, ...request }) {
  if (!request.firestore || !request.uid || !spaceId || !postId) {
    throw new Error(
      "addSpacePostComment: firestore, uid, spaceId, postId required"
    );
  }
  const { authorId, ...rest } = await postEngagement.addComment(
    SPACE_POST,
    [spaceId, postId],
    // A comment in a Space answers the post, never another comment.
    { ...request, parentCommentId: undefined }
  );
  return { ...rest, postAuthorId: authorId };
}

/** Takes a comment off a Space post (a moderation takedown goes through the
 *  report path). */
async function deleteSpacePostComment({ spaceId, postId, ...request }) {
  if (
    !request.firestore ||
    !request.uid ||
    !spaceId ||
    !postId ||
    !request.commentId
  ) {
    throw new Error(
      "deleteSpacePostComment: firestore, uid, spaceId, postId, commentId required"
    );
  }
  await postEngagement.deleteComment(SPACE_POST, [spaceId, postId], request);
}

module.exports = {
  toggleSpacePostLike,
  addSpacePostComment,
  deleteSpacePostComment,
  POST_NOT_ACCESSIBLE,
  COACH_AUTHOR_ID,
};
