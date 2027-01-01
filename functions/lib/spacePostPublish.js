"use strict";

/**
 * A Community Space post, read by the word filter before it exists
 * (App Review 1.2).
 *
 * The composer wrote a post straight to `spaces/{spaceId}/posts`, which
 * anyone signed in may read, and onSpacePostWritten removed a refused one
 * afterwards. A Space post has no audience to hold it from meanwhile (rules
 * cannot filter a list), so publishSpacePostCallable reads the text first
 * and writes the post second.
 *
 * firestore.rules refuse a client create, so this is the only way a post
 * is written. The attached session's keys are held to the composer's by
 * spacePostSnapshot.cross.test.ts. The author's name and photo come from
 * their public profile, never from the request. `official` and `pinned`
 * are not taken: the Tropos Team posts from the console.
 *
 * The app names the post (`postId`, a new Firestore id). A request sent
 * again after its answer was lost finds the post there and answers the
 * same, so a retry never posts twice.
 */

const profanityFilter = require("../profanityFilter");
const { isDocumentId } = require("./documentId");
const { publicPhotoUrl } = require("./publicPhotoUrl");
const { transactionAccountsLive } = require("./deletionTransactionGuard");
const { spacePostPhotoUrls } = require("./spacePostPhoto");
const { SPACE_POST_MAX_BYTES } = require("./spacePostModeration");
const { storedSize } = require("./storedSize");
const { readRoutePrivacy, sessionWithRouteCut } = require("./sharedRoute");

const BODY_MAX = 4000;
const TITLE_MAX = 120;

/** What the app says for the same text (src/lib/objectionableMessages.ts),
 *  pinned equal by profanityFilterMirror.cross.test.ts. */
const OBJECTIONABLE_POST =
  "This post contains objectionable language. Reword it and try again.";

/** Every figure an attached session may carry, and the most it may be. */
const SNAPSHOT_NUMBERS = Object.freeze({
  distance: 500000,
  duration: 86400,
  elevationGain: 20000,
  totalVolume: 1000000,
  exerciseCount: 200,
});
const SNAPSHOT_KEYS = Object.freeze([
  "type",
  "distance",
  "avgPace",
  "duration",
  "elevationGain",
  "routePreview",
  "routeEnds",
  "totalVolume",
  "exerciseCount",
  "muscleGroups",
  "leadExerciseId",
  "circuit",
]);

class SpacePostError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SpacePostError";
    this.code = code;
  }
}

function invalid() {
  return new SpacePostError("invalid-argument", "Couldn’t post. Check it and try again.");
}

function isPlainObject(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value);
}

function text(value, max) {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw invalid();
  const trimmed = value.trim();
  if (trimmed.length > max) throw invalid();
  return trimmed;
}

/** One point of a route: a place, and whether a new piece starts there.
 *  Nothing else a phone sends with it is kept: when it was, how sure the
 *  phone was of it. */
function routePoint(point) {
  if (
    !isPlainObject(point) ||
    !isFiniteNumber(point.lat) ||
    !isFiniteNumber(point.lon) ||
    Math.abs(point.lat) > 90 ||
    Math.abs(point.lon) > 180
  )
    throw invalid();
  const { lat, lon } = point;
  return { lat, lon, ...(point.breakBefore === true && { breakBefore: true }) };
}

/** The attached session, or undefined for a post without one. */
function snapshot(value) {
  if (value === undefined || value === null) return undefined;
  if (!isPlainObject(value)) throw invalid();
  const out = {};
  for (const [key, field] of Object.entries(value)) {
    if (!SNAPSHOT_KEYS.includes(key)) throw invalid();
    if (field === undefined || field === null) continue;
    out[key] = field;
  }
  if (out.type !== "run" && out.type !== "workout") throw invalid();
  for (const [key, max] of Object.entries(SNAPSHOT_NUMBERS)) {
    if (!(key in out)) continue;
    if (!isFiniteNumber(out[key]) || out[key] < 0 || out[key] > max)
      throw invalid();
  }
  if ("avgPace" in out && !isFiniteNumber(out.avgPace)) throw invalid();
  if ("routePreview" in out) {
    if (!Array.isArray(out.routePreview) || out.routePreview.length > 100)
      throw invalid();
    out.routePreview = out.routePreview.map(routePoint);
  }
  if (
    "routeEnds" in out &&
    (!["hidden", "shown"].includes(out.routeEnds) || !("routePreview" in out))
  )
    throw invalid();
  if ("muscleGroups" in out) {
    const groups = out.muscleGroups;
    if (
      !Array.isArray(groups) ||
      groups.length > 20 ||
      groups.some((group) => typeof group !== "string") ||
      groups.join("").length > 600
    )
      throw invalid();
  }
  if (
    "leadExerciseId" in out &&
    (typeof out.leadExerciseId !== "string" || out.leadExerciseId.length > 200)
  )
    throw invalid();
  if ("circuit" in out && (out.circuit !== true || out.type !== "workout"))
    throw invalid();
  return out;
}

/** The post a request asks for, or a SpacePostError. Reads nothing. */
function normaliseSpacePost(data, { uid, spaceIds }) {
  if (!isPlainObject(data)) throw invalid();
  const { spaceId, postId } = data;
  if (typeof spaceId !== "string" || !spaceIds.includes(spaceId))
    throw invalid();
  if (!isDocumentId(postId) || postId.length > 128) throw invalid();
  const body = text(data.body, BODY_MAX);
  const title = text(data.title, TITLE_MAX);
  if (!body) throw invalid();
  const activity = snapshot(data.activity);
  const words = [title, body, ...((activity && activity.muscleGroups) || [])];
  if (words.some((word) => profanityFilter.containsProfanity(word)))
    throw new SpacePostError("failed-precondition", OBJECTIONABLE_POST);
  let photoUrl;
  if (data.photoUrl !== undefined && data.photoUrl !== null) {
    [photoUrl] = spacePostPhotoUrls(data.photoUrl, uid);
    if (!photoUrl) throw invalid();
  }
  const post = {
    ...(title ? { title } : {}),
    body,
    ...(activity ? { activity } : {}),
    ...(photoUrl ? { photoUrl } : {}),
  };
  if (storedSize(post) > SPACE_POST_MAX_BYTES) throw invalid();
  return { spaceId, postId, post };
}

/**
 * Write the post, once. Answers `{ postId, repeated }`: `repeated` when an
 * earlier request already made it.
 */
async function publishSpacePost({
  firestore,
  uid,
  spaceId,
  postId,
  post,
  serverTimestamp,
}) {
  const ref = firestore.doc(`spaces/${spaceId}/posts/${postId}`);
  return firestore.runTransaction(async (tx) => {
    const [existing, member, profile, restricted] = await Promise.all([
      tx.get(ref),
      tx.get(firestore.doc(`spaces/${spaceId}/members/${uid}`)),
      tx.get(firestore.doc(`users/${uid}/public/profile`)),
      tx.get(firestore.doc(`globalRestrictedUids/${uid}`)),
    ]);
    if (existing.exists) {
      if ((existing.data() || {}).authorId !== uid) throw invalid();
      return { postId, repeated: true };
    }
    if (!(await transactionAccountsLive({ firestore, tx, uids: [uid] })))
      throw new SpacePostError(
        "failed-precondition",
        "Account deletion is in progress."
      );
    // Read here as well as before the call: a restriction set in between
    // is held to.
    if (restricted.exists)
      throw new SpacePostError("restricted", "Account restricted.");
    if (!member.exists)
      throw new SpacePostError(
        "failed-precondition",
        "Join the space to post in it."
      );
    const shown = (profile.exists && profile.data()) || {};
    // Read again, not trusted: a name published before the filter learned
    // a word posts as nobody.
    const name =
      typeof shown.displayName === "string" &&
      shown.displayName &&
      !profanityFilter.containsProfanity(shown.displayName)
        ? shown.displayName
        : "Athlete";
    const photo = publicPhotoUrl(shown.photoURL);
    // The composer cut the route with the zones it knew when it was opened,
    // and then waited for the photo.
    const activity =
      post.activity && post.activity.routePreview
        ? sessionWithRouteCut(
            post.activity,
            await readRoutePrivacy({ firestore, tx, uid })
          )
        : post.activity;
    tx.create(ref, {
      authorId: uid,
      authorName: name,
      ...(photo ? { authorPhotoURL: photo } : {}),
      ...post,
      ...(activity ? { activity } : {}),
      likeCount: 0,
      commentCount: 0,
      createdAt: serverTimestamp(),
    });
    return { postId, repeated: false };
  });
}

module.exports = {
  BODY_MAX,
  OBJECTIONABLE_POST,
  SNAPSHOT_KEYS,
  SNAPSHOT_NUMBERS,
  SpacePostError,
  TITLE_MAX,
  normaliseSpacePost,
  publishSpacePost,
};
