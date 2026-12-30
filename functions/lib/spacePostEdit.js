"use strict";

/**
 * An author changes the words of their own Community Space post (owner,
 * 29 December 2026).
 *
 * editSpacePostCallable is the only way in: firestore.rules let no author
 * update a post, so an edit cannot reach the Space unread. The word filter
 * reads the new words before the write. A refused edit, or a filter that
 * could not answer, writes nothing, so the last words it passed stay up.
 *
 * Only `body` changes, with `editedAt` beside it for the card's "Edited".
 * The author, the Space, `createdAt`, the counts, `official` and `pinned`
 * are not taken from the request; naming any of them is refused.
 *
 * The app sends the words its editor opened with (`previousBody`). If the
 * post says something else by then, another device got there first, and the
 * edit is refused rather than written over it. An edit sent again after its
 * answer was lost finds its own words there and answers the same.
 *
 * A report names a post and keeps none of its words, so a reported author
 * could have changed them before anyone looked. The words a pending report
 * was made about are kept on its reportAuthority record, which no client
 * reads, and go when the report is settled (resolveReport) or the author's
 * account is deleted.
 */

const profanityFilter = require("../profanityFilter");
const { isDocumentId } = require("./documentId");
const { transactionAccountsLive } = require("./deletionTransactionGuard");
const { removalField } = require("./spacePostModeration");
const {
  BODY_MAX,
  OBJECTIONABLE_POST,
  SpacePostError,
} = require("./spacePostPublish");

const EDIT_KEYS = Object.freeze(["spaceId", "postId", "body", "previousBody"]);

/** The most pending reports of one post that keep its words: a write each,
 *  within one transaction. */
const REPORTS_KEPT = 200;

function invalid() {
  return new SpacePostError(
    "invalid-argument",
    "Couldn’t save your changes. Check the post and try again."
  );
}

/** The edit a request asks for, or a SpacePostError. Reads nothing. */
function normaliseSpacePostEdit(data, { spaceIds }) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw invalid();
  if (Object.keys(data).some((key) => !EDIT_KEYS.includes(key)))
    throw invalid();
  const { spaceId, postId, previousBody } = data;
  if (typeof spaceId !== "string" || !spaceIds.includes(spaceId))
    throw invalid();
  if (!isDocumentId(postId) || postId.length > 128) throw invalid();
  if (typeof data.body !== "string" || typeof previousBody !== "string")
    throw invalid();
  const body = data.body.trim();
  if (!body || body.length > BODY_MAX || previousBody.length > BODY_MAX)
    throw invalid();
  if (profanityFilter.containsProfanity(body))
    throw new SpacePostError("failed-precondition", OBJECTIONABLE_POST);
  return { spaceId, postId, body, previousBody };
}

/**
 * Change the post's words. Answers `{ body, edited }`: the words now up,
 * and whether the post reads as edited.
 */
async function editSpacePost({
  firestore,
  uid,
  spaceId,
  postId,
  body,
  previousBody,
  serverTimestamp,
}) {
  const ref = firestore.doc(`spaces/${spaceId}/posts/${postId}`);
  const pending = firestore
    .collection("reports")
    .where("targetId", "==", `${spaceId}:${postId}`)
    .where("status", "==", "pending")
    .limit(REPORTS_KEPT);
  return firestore.runTransaction(async (tx) => {
    const [snap, member, restricted] = await Promise.all([
      tx.get(ref),
      tx.get(firestore.doc(`spaces/${spaceId}/members/${uid}`)),
      tx.get(firestore.doc(`globalRestrictedUids/${uid}`)),
    ]);
    if (!snap.exists)
      throw new SpacePostError("not-found", "This post has been deleted.");
    const post = snap.data() || {};
    if (post.authorId !== uid)
      throw new SpacePostError(
        "permission-denied",
        "Only the person who wrote a post can edit it."
      );
    if (!(await transactionAccountsLive({ firestore, tx, uids: [uid] })))
      throw new SpacePostError(
        "failed-precondition",
        "Account deletion is in progress."
      );
    if (restricted.exists)
      throw new SpacePostError("restricted", "Account restricted.");
    // New words in front of the Space, so what a new post needs.
    if (!member.exists)
      throw new SpacePostError(
        "failed-precondition",
        "Join the space to edit your post in it."
      );
    if (post.body === body) return { body, edited: !!post.editedAt };
    if (post.body !== previousBody)
      throw new SpacePostError(
        "aborted",
        "This post has changed since you opened it. Open it again to edit the latest version."
      );
    // The whole post as it would stand, by the check onSpacePostWritten
    // makes of it afterwards: that one deletes the post, so nothing it would
    // refuse may be written.
    if (removalField({ ...post, body }))
      throw new SpacePostError("failed-precondition", OBJECTIONABLE_POST);

    const reports = await tx.get(pending);
    const authorities = await Promise.all(
      reports.docs
        .filter((report) => (report.data() || {}).targetType === "space_post")
        .map((report) => tx.get(firestore.doc(`reportAuthority/${report.id}`)))
    );
    for (const authority of authorities) {
      if (!authority.exists) continue;
      // The first edit after the report holds what was reported; a later
      // one replaces words nobody reported.
      if (typeof (authority.data() || {}).reportedBody === "string") continue;
      tx.update(authority.ref, { reportedBody: post.body });
    }
    tx.update(ref, { body, editedAt: serverTimestamp() });
    return { body, edited: true };
  });
}

module.exports = {
  EDIT_KEYS,
  REPORTS_KEPT,
  editSpacePost,
  normaliseSpacePostEdit,
};
