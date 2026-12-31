"use strict";

/**
 * Props and comments on a post, in the feed or in a Space: given, taken
 * back, written and taken down, each in one transaction with the count it
 * changes. These were two copies until 31 December 2026, and a rule put
 * right in one waited in the other.
 *
 * What holds for both:
 *
 *   - Props are asked for by the state the person wants, so a request made
 *     again because its answer was lost changes nothing. Turning them the
 *     other way took back what had just been given.
 *   - A restricted account may take props back but not give them (S4e).
 *   - A comment is sent under one id for each press of Post, so a send whose
 *     answer was lost finds the comment it already wrote.
 *   - A comment is taken down by whoever wrote it, or whose post it is on. A
 *     report of it has its words already (reportedCopy.js).
 *   - The photo on a comment is the one on the writer's public profile, which
 *     the photo screen checked, never one a request names.
 *
 * What differs is a post's `kind`: FEED_POST in socialCounters.js, SPACE_POST
 * in spacePostEngagement.js. `ids` names the post, in the order `where`
 * takes them, and `at` is `{ txn, firestore, uid, post, props }`:
 *
 *   where(firestore, ...ids)   `{ post, props, comments }`: the post, and
 *                              the collections of who gave it props (a
 *                              document each, named by uid) and its comments
 *   propsCount                 the field on the post that counts its props
 *   unavailable()              the error for a post the person may not reach
 *   admit(at, reads)           the post's data and then each answer `reads()`
 *                              gives, once the person is let through to give
 *                              props or comment. It reads what lets them
 *                              through in the transaction, and asks for the
 *                              rest without waiting for it: a trip to the
 *                              database is about a tenth of a second
 *   admitRemoval(at, check)    the same for a comment taken down, which a
 *                              block does not stop. `check(post)` refuses
 *                              one that is not theirs to take down
 *   recentGivers(at)           where the post names its latest givers: reads
 *                              the person's name and answers with the function
 *                              that works out the fields to write with the
 *                              count, given the post and whether they give
 */

const { createHash } = require("node:crypto");
const { MAX_DISPLAY_NAME_LENGTH } = require("../profileSanitizer");
const { isBlockedBetweenInTransaction } = require("./blockGuard");
const { MAX_COMMENT_LENGTH } = require("./commentLimit");
const { profilePhotoUrl } = require("./publicPhotoUrl");
const { refusedAddError } = require("./restriction");

/**
 * Props on a post as the person wants them: `wanted` true for given, false
 * for taken back, and undefined for the other of what they are, which is
 * what an app build that names no state asks for.
 *
 * @returns {Promise<{given: boolean, alreadyGiven?: true, authorId: string}>}
 *   `alreadyGiven` when they were there before this request, so its author
 *   has been told
 */
async function setProps(
  kind,
  ids,
  { firestore, uid, wanted, refuseAdd, increment, serverTimestamp }
) {
  const { post, props } = kind.where(firestore, ...ids);
  const mine = props.doc(uid);

  return firestore.runTransaction(async (txn) => {
    const at = { txn, firestore, uid, post, props };
    const [data, stored, giversFields] = await kind.admit(at, () => [
      txn.get(mine),
      kind.recentGivers ? kind.recentGivers(at) : null,
    ]);
    const { authorId } = data;
    const give = wanted === undefined ? !stored.exists : wanted;
    if (give === stored.exists) {
      return { given: give, ...(give ? { alreadyGiven: true } : {}), authorId };
    }
    if (give && refuseAdd) throw refusedAddError();
    const fields = giversFields ? await giversFields(data, give) : {};
    if (give) txn.set(mine, { createdAt: serverTimestamp() });
    else txn.delete(mine);
    txn.update(post, {
      [kind.propsCount]: increment(give ? 1 : -1),
      ...fields,
    });
    return { given: give, authorId };
  });
}

/**
 * Adds a comment. `text` is 1 to MAX_COMMENT_LENGTH characters once trimmed,
 * `clientId` the press it came from (an older build sends none) and
 * `parentCommentId` the comment it answers.
 *
 * @returns {Promise<{commentId: string, alreadyPosted?: true, authorId: string}>}
 */
async function addComment(
  kind,
  ids,
  {
    firestore,
    uid,
    text,
    authorName,
    clientId,
    parentCommentId,
    increment,
    serverTimestamp,
  }
) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (trimmed.length < 1 || trimmed.length > MAX_COMMENT_LENGTH) {
    throw new Error(`addComment: text must be 1-${MAX_COMMENT_LENGTH} chars`);
  }
  const name =
    typeof authorName === "string" && authorName.trim().length > 0
      ? authorName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH)
      : "Athlete";
  if (
    clientId !== undefined &&
    (typeof clientId !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(clientId))
  ) {
    throw new Error("Invalid comment request.");
  }
  if (
    parentCommentId !== undefined &&
    (typeof parentCommentId !== "string" ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(parentCommentId))
  ) {
    throw kind.unavailable();
  }

  const { post, props, comments } = kind.where(firestore, ...ids);
  // Hashed with who sent it, so the id cannot claim another person's comment.
  const comment = clientId
    ? comments.doc(
        createHash("sha256")
          .update(JSON.stringify([...ids, uid, clientId]))
          .digest("hex")
      )
    : comments.doc();

  return firestore.runTransaction(async (txn) => {
    const at = { txn, firestore, uid, post, props };
    const [{ authorId }, previous, parent, photo] = await kind.admit(at, () => [
      clientId ? txn.get(comment) : null,
      parentCommentId ? txn.get(comments.doc(parentCommentId)) : null,
      profilePhotoUrl(txn, firestore, uid),
    ]);
    if (previous && previous.exists) {
      const old = previous.data();
      if (
        old.authorId !== uid ||
        old.text !== trimmed ||
        old.parentCommentId !== parentCommentId
      ) {
        throw kind.unavailable();
      }
      return { commentId: comment.id, alreadyPosted: true, authorId };
    }
    if (parent) {
      const writer = parent.exists && parent.data().authorId;
      if (
        !writer ||
        (await isBlockedBetweenInTransaction(txn, firestore, writer, uid))
      ) {
        throw kind.unavailable();
      }
    }
    txn.set(comment, {
      ...(parentCommentId ? { parentCommentId } : {}),
      authorId: uid,
      authorName: name,
      text: trimmed,
      createdAt: serverTimestamp(),
      ...(photo ? { authorPhotoURL: photo } : {}),
    });
    txn.update(post, { commentCount: increment(1) });
    return { commentId: comment.id, authorId };
  });
}

/** Takes a comment down. */
async function deleteComment(
  kind,
  ids,
  { firestore, uid, commentId, increment }
) {
  const { post, props, comments } = kind.where(firestore, ...ids);
  const comment = comments.doc(commentId);

  await firestore.runTransaction(async (txn) => {
    const at = { txn, firestore, uid, post, props };
    await kind.admitRemoval(at, async ({ authorId }) => {
      const stored = await txn.get(comment);
      if (!stored.exists) {
        throw new Error(`deleteComment: comment ${commentId} not found`);
      }
      const data = stored.data();
      if (!data || (data.authorId !== uid && authorId !== uid)) {
        throw new Error("deleteComment: not authorized");
      }
    });
    txn.delete(comment);
    txn.update(post, { commentCount: increment(-1) });
  });
}

module.exports = { setProps, addComment, deleteComment };
