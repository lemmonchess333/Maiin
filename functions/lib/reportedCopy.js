"use strict";

/**
 * What a report was made about, copied when it is filed.
 *
 * A report names a thing and the thing can change before a moderator looks:
 * a comment, a post or a segment is deleted, a Space post is reworded, a
 * profile takes another name. So the words, and the Storage paths of the
 * photos, go onto the report's `reportAuthority` record in the transaction
 * that files it (reportFiling.js), as `reported`. No client reads that
 * record (firestore.rules), the person who reported included: only the
 * moderation callables do.
 *
 * The copy is only words and paths. A photo's file goes with its post, so
 * once the post is gone the moderator is told how many it had.
 *
 * How long it lasts: a dismissed report's copy goes as the report is
 * settled; one a moderator acted on keeps it for as long as the decision
 * can be put back (moderationHold.js); and the whole record goes with the
 * account of the person who wrote the words (accountDeletionSocial.js).
 */

const { millisOf } = require("./socialPush");

/** The words each kind of target shows, by the name both its document and
 *  its preview (reportTargets.resolveReportTarget) use. */
const WORDS = Object.freeze({
  activity: ["type", "caption", "workoutName", "runName"],
  comment: ["text"],
  space_post_comment: ["text"],
  space_post: ["title", "body"],
  segment: ["name"],
  user: ["displayName"],
});

/** The ids a scoped target's id holds, as its preview names them. */
const ID_PARTS = Object.freeze({
  comment: ["activityId"],
  space_post_comment: ["spaceId", "postId"],
  space_post: ["spaceId"],
  segment: ["segmentId"],
});

/** The words of one kind of target, from its document or its preview. */
function wordsOf(targetType, data) {
  return Object.fromEntries(
    (WORDS[targetType] || [])
      .map((field) => [field, data && data[field]])
      .filter(([, value]) => typeof value === "string" && value !== "")
  );
}

/** The object a Storage address names, without the token that opens it. */
function photoPath(url) {
  const match =
    /^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/([^/?#]+)/.exec(
      url
    );
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

/** The copy to store for a target resolved now. */
function reportedCopy({ targetType, preview }) {
  return {
    ...wordsOf(targetType, preview),
    photos: (preview.photos || []).map(photoPath).filter(Boolean),
  };
}

/** A kind's words as the queue shows them, from anything that holds them. */
function wordsPreview({ targetType, targetId, targetUid }, data) {
  const ids = targetId.split(":");
  const blank = Object.fromEntries(
    (WORDS[targetType] || []).map((field) => [field, null])
  );
  return {
    ...(targetType === "user"
      ? { uid: targetUid }
      : { authorId: targetUid, authorName: null }),
    ...blank,
    ...wordsOf(targetType, data),
    ...Object.fromEntries(
      (ID_PARTS[targetType] || []).map((key, i) => [key, ids[i]])
    ),
  };
}

function hasCopy(authority) {
  return (
    !!authority &&
    !!authority.reported &&
    typeof authority.targetId === "string" &&
    typeof authority.targetUid === "string"
  );
}

/**
 * The target a report's own record still describes once the thing itself is
 * gone, in the shape resolveReportTarget returns, or null when no copy was
 * kept. `removed` says there is nothing left to hide; the person who wrote
 * it can still be restricted.
 */
function removedTarget(authority) {
  if (!hasCopy(authority) || !WORDS[authority.targetType]) return null;
  return {
    targetType: authority.targetType,
    targetId: authority.targetId,
    targetUid: authority.targetUid,
    targetRef: null,
    removed: true,
    preview: wordsPreview(authority, authority.reported),
  };
}

/** The words as they were reported, when what is up now says something
 *  else; null when it still says the same. */
function changedSince(authority, target) {
  if (!hasCopy(authority)) return null;
  const then = wordsOf(target.targetType, authority.reported);
  const now = wordsOf(target.targetType, target.preview);
  const same = (WORDS[target.targetType] || []).every(
    (field) => then[field] === now[field]
  );
  return same ? null : then;
}

/** How many photos it had when it was reported. */
function photosThen(authority) {
  const photos = hasCopy(authority) ? authority.reported.photos : null;
  return Array.isArray(photos) ? photos.length : 0;
}

/** Whether a record holds a decision that can still be put back
 *  (moderationHold.js). */
function canBePutBack(record, now) {
  return (
    !!record &&
    !!record.takenDown &&
    millisOf(record.expiresAt) > now &&
    typeof record.targetId === "string" &&
    typeof record.targetUid === "string"
  );
}

module.exports = {
  canBePutBack,
  changedSince,
  photoPath,
  photosThen,
  removedTarget,
  reportedCopy,
  wordsPreview,
};
