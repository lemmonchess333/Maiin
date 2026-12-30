"use strict";

/**
 * What a feed post needs before other people see it: its author's own name
 * and photo, and room in their day.
 *
 * - A post carries its author's name and photo (the feed idiom: it draws
 *   without reading its author's profile). They are copied here from the
 *   author's public profile, whatever the app wrote: those are the ones the
 *   server has checked.
 * - One account shares at most SHARED_POSTS_PER_DAY posts in any 24 hours.
 *   A post past that is kept, private to its author, who is told in their
 *   inbox. A post only its author reads is never counted.
 *
 * Everything that gives a post an audience goes through `readShare`, inside
 * its own transaction: heldPosts.settleHeldPost for a new post, before it is
 * published; onActivityCreated for one written with its audience already; and
 * onActivitySpaceRows for one whose author widens it later. The posts let
 * through are remembered by id, so a retry, or a second pass over the same
 * post, counts it once.
 */

const { carriedName } = require("./identityResync");
const { publicPhotoUrl } = require("./publicPhotoUrl");
const { createNotification } = require("./socialFanout");

/** Tropos heuristic: two sessions a day, and a week's backlog shared at
 *  once, both stay well under it. */
const SHARED_POSTS_PER_DAY = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const SHARED_WITH = Object.freeze(["public", "followers"]);

/** Who the notice is from: Tropos, not a person (as circleHandOn.js). */
const POSTS_SENDER = "tropos-posts";
const POST_KEPT_PRIVATE_TYPE = "post_kept_private";
const POST_KEPT_PRIVATE_MESSAGE = `You’ve shared ${SHARED_POSTS_PER_DAY} sessions in 24 hours, the most allowed. The rest stay private to you`;

/** Whether people other than its author may read this post. */
function isShared(post) {
  return !!post && post.flagged !== true && SHARED_WITH.includes(post.visibility);
}

/** The ids counted in the window that ends now, with when each was let out. */
function recentPosts(stored, now) {
  const posts = stored && typeof stored === "object" ? stored : {};
  return Object.fromEntries(
    Object.entries(posts).filter(
      ([, at]) => typeof at === "number" && at > now - DAY_MS
    )
  );
}

/**
 * Reads what a post needs to be shared, inside the caller's transaction and
 * before any of its writes. Returns:
 *   over      the author has shared their day's posts and this is one more
 *   identity  the name and photo fields to write, only those that differ
 *   count()   queues the write that remembers this post; call it when the
 *             post is shared, and not when `over`
 */
async function readShare({
  firestore,
  tx,
  postId,
  post,
  deleteField,
  now = Date.now(),
}) {
  const { authorId } = post;
  const counterRef = firestore
    .collection("rateLimits")
    .doc(`${authorId}_sharedPosts`);
  const [profileSnap, counterSnap] = await Promise.all([
    tx.get(firestore.doc(`users/${authorId}/public/profile`)),
    tx.get(counterRef),
  ]);
  const profile = (profileSnap.exists && profileSnap.data()) || {};
  const name = carriedName(profile.displayName) || "Athlete";
  const photo = publicPhotoUrl(profile.photoURL);
  const identity = {};
  if (post.authorName !== name) identity.authorName = name;
  if (photo && post.authorPhotoURL !== photo) identity.authorPhotoURL = photo;
  if (!photo && "authorPhotoURL" in post)
    identity.authorPhotoURL = deleteField();

  const posts = recentPosts(
    counterSnap.exists ? (counterSnap.data() || {}).posts : null,
    now
  );
  const counted = Object.prototype.hasOwnProperty.call(posts, postId);
  return {
    over: !counted && Object.keys(posts).length >= SHARED_POSTS_PER_DAY,
    identity,
    count() {
      if (counted) return;
      tx.set(counterRef, {
        posts: { ...posts, [postId]: now },
        // The rateLimits TTL policy deletes it once nothing in it counts.
        expiresAt: new Date(now + DAY_MS),
      });
    },
  };
}

/**
 * Checks one post that has an audience, as it is now. Returns the outcome:
 *   "gone"     deleted since
 *   "private"  nobody but its author reads it
 *   "shared"   it keeps its audience, under its author's own name
 *   "over"     past the day's posts: now private to its author
 */
async function checkSharedPost({ firestore, ref, deleteField, now }) {
  return firestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return "gone";
    const post = snap.data() || {};
    // Said again on a retry, so the notice below is not lost with the first
    // attempt's.
    if (!isShared(post))
      return post.keptPrivate === "daily-limit" ? "over" : "private";
    const share = await readShare({
      firestore,
      tx,
      postId: ref.id,
      post,
      deleteField,
      now,
    });
    if (share.over) {
      tx.update(ref, { visibility: "private", keptPrivate: "daily-limit" });
      return "over";
    }
    const changes = {
      ...share.identity,
      ...("keptPrivate" in post ? { keptPrivate: deleteField() } : {}),
    };
    share.count();
    if (Object.keys(changes).length > 0) tx.update(ref, changes);
    return "shared";
  });
}

/** One row a day, which opens the post that stayed private. A post its author
 *  has just given an audience by hand (`asked`) brings the row back, unread:
 *  they would otherwise see it go back to private with nothing said. */
async function tellAuthor({
  firestore,
  uid,
  activityId,
  serverTimestamp,
  asked = false,
  sourceEvent,
}) {
  return createNotification({
    firestore,
    fromUid: POSTS_SENDER,
    toUid: uid,
    anonymous: true,
    notificationId: POST_KEPT_PRIVATE_TYPE,
    quietForMs: asked ? 0 : DAY_MS,
    sourceEvent,
    data: {
      type: POST_KEPT_PRIVATE_TYPE,
      activityId,
      message: POST_KEPT_PRIVATE_MESSAGE,
    },
    serverTimestamp,
  });
}

module.exports = {
  SHARED_POSTS_PER_DAY,
  POST_KEPT_PRIVATE_TYPE,
  POST_KEPT_PRIVATE_MESSAGE,
  isShared,
  readShare,
  checkSharedPost,
  tellAuthor,
};
