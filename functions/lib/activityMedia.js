"use strict";

/**
 * A post's photos and its map, handed only to someone who may see the post.
 *
 * A post names each by a Storage address (`photos[].url`, `routeMap.light`
 * and `.dark`). Posts made before uploads went through the server hold a
 * download link there, `?alt=media&token=…`, which opens for anyone, signed
 * in or not, and goes on opening after the post is made private, a follower
 * is removed or somebody is blocked. So an address is read here as the
 * file's name and nothing more, and its bytes come back from the
 * `readActivityMedia` callable, which asks the post each time:
 *   - the post exists, names this very file and is not flagged;
 *   - it is public, or the reader follows its author, or is its author;
 *   - neither has blocked the other;
 *   - neither account is being deleted.
 * It asks twice, before the file is read and before the bytes are sent. No
 * link is ever made or sent. What has already been shown cannot be taken
 * back; the next read can be refused.
 *
 * `readReportedActivityMedia` is the moderator's: a photo of the post a
 * pending report is about, or of one hidden lately that can still be put
 * back, found from the server's own record of it (reportAuthority), whoever
 * the post is shared with.
 */

const { transactionAccountsLive } = require("./deletionTransactionGuard");
const { canBePutBack } = require("./reportedCopy");
const { isSegment } = require("./routeMapFiles");

/** The project's bucket, under either name it answers to. */
const PROJECT_BUCKETS = Object.freeze([
  "adaptive-fitness-af8bb.firebasestorage.app",
  "adaptive-fitness-af8bb.appspot.com",
]);

/** What storage.rules takes of each: a file at its limit is refused. */
const MEDIA_LIMITS = Object.freeze({
  photo: 2 * 1024 * 1024,
  map: 512 * 1024,
});
const PHOTO_ID = /^[A-Za-z0-9_-]{8,64}$/;
const MAP_IDS = Object.freeze(["light", "dark"]);
const ID_MAX = 256;

class MediaError extends Error {
  constructor(code, reason) {
    super(
      code === "permission-denied"
        ? "This photo isn't available."
        : "Couldn't do that with this photo. Try again."
    );
    this.name = "MediaError";
    this.code = code;
    if (reason) this.reason = reason;
  }
}

const isId = (value) => isSegment(value) && value.length <= ID_MAX;

/** Which file of which post: `{ activityId, kind, id }`, or a refusal. */
function normaliseMediaRequest(data) {
  const { activityId, kind, id } =
    data && typeof data === "object" ? data : {};
  const named =
    kind === "photo"
      ? typeof id === "string" && PHOTO_ID.test(id)
      : kind === "map" && MAP_IDS.includes(id);
  if (!isId(activityId) || !named) throw new MediaError("invalid-argument");
  return { activityId, kind, id };
}

/** Where a post's file is kept: the folders its deletion empties. */
function mediaPath(authorId, { activityId, kind, id }) {
  const folder = kind === "photo" ? "post-photos" : "route-maps";
  return `${folder}/${authorId}/${activityId}/${id}.jpg`;
}

/** The address a post stores for a file. It names the file and opens
 *  nothing: Storage answers it only for a request its rules let read. */
function mediaAddress(bucketName, path) {
  if (!PROJECT_BUCKETS.includes(bucketName)) throw new MediaError("unavailable");
  return `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(path)}`;
}

/** Whether a stored address, an older one's token and all, is `path`. */
function namesMedia(url, path) {
  if (typeof url !== "string" || url.length > 2048) return false;
  return PROJECT_BUCKETS.some((bucket) => {
    const address = mediaAddress(bucket, path);
    return (
      url === address ||
      url.startsWith(`${address}?`) ||
      url.startsWith(`${address}#`)
    );
  });
}

function postNames(activity, request, path) {
  if (request.kind === "map")
    return (
      Array.isArray(activity.routePreview) &&
      activity.routePreview.length > 1 &&
      namesMedia(activity.routeMap?.[request.id], path)
    );
  return (
    Array.isArray(activity.photos) &&
    activity.photos
      .slice(0, 4)
      .some((photo) => photo?.id === request.id && namesMedia(photo.url, path))
  );
}

/** Both accounts exist and neither is being deleted. An account's document
 *  goes with it, and stays gone after the deletion's own record lapses. */
async function accountsLive({ firestore, tx, uids }) {
  const [live, ...accounts] = await Promise.all([
    transactionAccountsLive({ firestore, tx, uids }),
    ...[...new Set(uids)].map((uid) => tx.get(firestore.doc(`users/${uid}`))),
  ]);
  return live && accounts.every((snap) => snap.exists);
}

async function maySee({ firestore, tx, activity, uid }) {
  const { authorId } = activity;
  if (authorId === uid) return true;
  if (activity.flagged === true) return false;
  if (!["public", "followers"].includes(activity.visibility)) return false;
  const [blocked, blocking, follows] = await Promise.all([
    tx.get(firestore.doc(`blocks/${authorId}/users/${uid}`)),
    tx.get(firestore.doc(`blocks/${uid}/users/${authorId}`)),
    activity.visibility === "followers"
      ? tx.get(firestore.doc(`followers/${authorId}/users/${uid}`))
      : null,
  ]);
  if (blocked.exists || blocking.exists) return false;
  return follows === null || follows.exists;
}

/** The post a pending report is about, or one a decision hid that can still
 *  be put back, from the server's own record of it. A report's own fields
 *  are the reporter's words and name nothing here. */
async function reportedActivityId({ firestore, tx, reportId }) {
  const [report, authority] = await Promise.all([
    tx.get(firestore.doc(`reports/${reportId}`)),
    tx.get(firestore.doc(`reportAuthority/${reportId}`)),
  ]);
  const target = authority.exists ? authority.data() : null;
  if (
    !report.exists ||
    (report.data().status !== "pending" && !canBePutBack(target, Date.now())) ||
    target?.version !== 1 ||
    target.targetType !== "activity" ||
    !isId(target.targetId)
  )
    throw new MediaError("permission-denied");
  return target.targetId;
}

/** The file's path, when `uid` may be shown it now; otherwise a refusal,
 *  the same one whether the post is missing, private or names no such file.
 *  Read-only, so the photos of one post, asked for together, take no lock
 *  on the post or the accounts and none waits for another. */
async function authoriseRead({ firestore, uid, request, reportId, assertModerator }) {
  const ask = async (tx) => {
    if (reportId) {
      await assertModerator(firestore, uid, tx);
      request = {
        ...request,
        activityId: await reportedActivityId({ firestore, tx, reportId }),
      };
    }
    const snap = await tx.get(firestore.doc(`activities/${request.activityId}`));
    const activity = snap.exists ? snap.data() : null;
    if (!activity || !isId(activity.authorId))
      throw new MediaError("permission-denied");
    const path = mediaPath(activity.authorId, request);
    if (!postNames(activity, request, path))
      throw new MediaError("permission-denied");
    // Asked together: this runs twice for every photo someone opens.
    const [live, seen] = await Promise.all([
      accountsLive({ firestore, tx, uids: [uid, activity.authorId] }),
      reportId ? true : maySee({ firestore, tx, activity, uid }),
    ]);
    if (!live || !seen) throw new MediaError("permission-denied");
    return path;
  };
  return firestore.runTransaction(ask, { readOnly: true });
}

/** The file's bytes, held to one generation and to its kind's limit. */
async function readBytes(bucket, path, limit) {
  const [metadata] = await bucket.file(path).getMetadata();
  const size = Number(metadata.size);
  if (
    !metadata.generation ||
    metadata.contentType !== "image/jpeg" ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size >= limit
  )
    throw new MediaError("permission-denied");
  const [bytes] = await bucket
    .file(path, { generation: metadata.generation })
    .download();
  if (bytes.length !== size) throw new MediaError("permission-denied");
  return bytes;
}

async function read({ firestore, bucket, uid, request, reportId, assertModerator }) {
  const who = { firestore, uid, request, reportId, assertModerator };
  const path = await authoriseRead(who);
  let bytes;
  try {
    bytes = await readBytes(bucket, path, MEDIA_LIMITS[request.kind]);
  } catch (err) {
    if (err instanceof MediaError) throw err;
    // A file that is gone reads as one that cannot be seen.
    throw new MediaError(
      err && Number(err.code) === 404 ? "permission-denied" : "unavailable"
    );
  }
  if ((await authoriseRead(who)) !== path)
    throw new MediaError("permission-denied");
  return { base64: bytes.toString("base64"), contentType: "image/jpeg" };
}

/** One of a post's files, for someone who may see the post. */
async function readActivityMedia({ firestore, bucket, uid, data }) {
  return read({ firestore, bucket, uid, request: normaliseMediaRequest(data) });
}

/** One photo of the post a pending report is about, for a moderator. */
async function readReportedMedia({ firestore, bucket, uid, data, assertModerator }) {
  const { reportId, id } = data && typeof data === "object" ? data : {};
  if (!isId(reportId)) throw new MediaError("invalid-argument");
  return read({
    firestore,
    bucket,
    uid,
    reportId,
    assertModerator,
    request: normaliseMediaRequest({
      activityId: "reported",
      kind: "photo",
      id,
    }),
  });
}

module.exports = {
  MEDIA_LIMITS,
  MediaError,
  accountsLive,
  mediaAddress,
  mediaPath,
  namesMedia,
  normaliseMediaRequest,
  readActivityMedia,
  readReportedMedia,
};
