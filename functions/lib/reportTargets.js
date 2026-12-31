"use strict";

/**
 * Moderation report target resolver (packet 14).
 *
 * A report is USER EVIDENCE — it must never itself be the authority to act on
 * a user or document. This module:
 *   - normalizes + validates a client-supplied create payload (rejecting any
 *     forgeable field like reporterId / targetUid / status / metadata), and
 *   - resolves a report target's canonical author/uid + preview by READING the
 *     current target document server-side, so a moderation action is always
 *     taken against a freshly-resolved target, not attacker-controlled stored
 *     fields.
 *
 * Firestore + reader handles are injected so the same code serves creation /
 * queue (plain DocumentReference#get) and resolution (transaction.get(ref) —
 * all reads before the transaction's writes).
 */

const { isDocumentId } = require("./documentId");
const { postPhotoUrls } = require("./postPhotos");
const { publicPhotoUrl } = require("./publicPhotoUrl");
const { spacePostPhotoUrls } = require("./spacePostPhoto");

/* Ids on the wire:
 *   activity            → "<activityId>"
 *   comment             → "<activityId>:<commentId>"
 *   user                → "<uid>"
 *   space_post          → "<spaceId>:<postId>"
 *   space_post_comment  → "<spaceId>:<postId>:<commentId>"
 *   segment             → "<segmentId>"
 * The client builds them in src/lib/reportTargetIds.ts, and
 * src/lib/__tests__/reportTargets.cross.test.ts feeds what it builds
 * through normalizeCreateReportInput, so the two cannot drift apart. */
const TARGET_TYPES = Object.freeze([
  "activity",
  "comment",
  "user",
  "space_post",
  "space_post_comment",
  "segment",
]);

/* What "Hide content" can act on in the moderation queue. A user report's
 * content is the photo and the name, which removeProfileIdentity takes
 * down (lib/profileRemoval.js); its other action is Restrict user. */
const HIDEABLE_TARGET_TYPES = Object.freeze([
  "activity",
  "comment",
  "space_post",
  "space_post_comment",
  "segment",
]);

const REPORT_CATEGORIES = Object.freeze([
  "harassment",
  "spam",
  "inappropriate",
  "impersonation",
  "other",
]);

/* The reasons a moderator acts on first: someone may be being hurt, or be
 * about to be. The alert says so in its subject, it is not held back by the
 * reporter's other reports, and the queue lists it above the rest. As the
 * form words them (src/lib/reportCategories.ts, pinned by
 * reportTargets.cross.test.ts). */
const CHILD_SAFETY = "Child safety";
const INTIMATE_IMAGE = "Intimate image shared without consent";
const URGENT_SUB_REASONS = Object.freeze([
  CHILD_SAFETY,
  "Someone in danger",
  "Suicide or self-harm",
  "Encouraging self-harm",
  INTIMATE_IMAGE,
]);

function isUrgentReport(report) {
  return !!report && URGENT_SUB_REASONS.includes(report.subReason);
}

/** The moderation queue's order, over reports with `createdAt` in
 *  milliseconds: the urgent ones above the rest, and in each part the one
 *  that has waited longest first, since every report is promised a look
 *  within 24 hours. */
function queueOrder(a, b) {
  return (
    Number(isUrgentReport(b)) - Number(isUrgentReport(a)) ||
    (a.createdAt || 0) - (b.createdAt || 0)
  );
}

const ALLOWED_CREATE_KEYS = new Set([
  "targetType",
  "targetId",
  "category",
  "subReason",
  "freeformNote",
  "hideFromFeed",
  "blockAuthor",
]);

class ReportTargetError extends Error {
  constructor(code) {
    super(code);
    this.name = "ReportTargetError";
    this.code = code;
  }
}

function fail(code) {
  throw new ReportTargetError(code);
}

function isReportTargetError(error) {
  return error instanceof ReportTargetError;
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertDocumentId(value) {
  if (!isDocumentId(value)) fail("invalid-report-target");
  return value;
}

/** Splits a colon-joined id into exactly `segments` document ids. */
function parseScopedTargetId(value, segments) {
  if (typeof value !== "string" || value !== value.trim()) {
    fail("invalid-report-target");
  }
  const parts = value.split(":");
  if (parts.length !== segments) fail("invalid-report-target");
  return parts.map(assertDocumentId);
}

function normalizeTarget(targetType, targetId) {
  if (!TARGET_TYPES.includes(targetType)) fail("invalid-report-target");

  if (targetType === "activity") {
    const activityId = assertDocumentId(targetId);
    return { targetType, targetId: activityId, activityId };
  }

  if (targetType === "user") {
    const uid = assertDocumentId(targetId);
    return { targetType, targetId: uid, uid };
  }

  if (targetType === "segment") {
    const segmentId = assertDocumentId(targetId);
    return { targetType, targetId: segmentId, segmentId };
  }

  if (targetType === "comment") {
    const [activityId, commentId] = parseScopedTargetId(targetId, 2);
    return { targetType, targetId, activityId, commentId };
  }

  if (targetType === "space_post_comment") {
    const [spaceId, postId, commentId] = parseScopedTargetId(targetId, 3);
    return { targetType, targetId, spaceId, postId, commentId };
  }

  const [spaceId, postId] = parseScopedTargetId(targetId, 2);
  return { targetType, targetId, spaceId, postId };
}

function optionalText(value, maxLength) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") fail("invalid-report-payload");
  const normalized = value.trim();
  if (!normalized) return undefined;
  if (normalized.length > maxLength) fail("invalid-report-payload");
  return normalized;
}

function optionalBoolean(value) {
  if (value === undefined) return false;
  if (typeof value !== "boolean") fail("invalid-report-payload");
  return value;
}

function normalizeCreateReportInput(data) {
  if (!isPlainObject(data)) fail("invalid-report-payload");
  for (const key of Object.keys(data)) {
    if (!ALLOWED_CREATE_KEYS.has(key)) fail("invalid-report-payload");
  }

  const target = normalizeTarget(data.targetType, data.targetId);
  if (
    typeof data.category !== "string" ||
    !REPORT_CATEGORIES.includes(data.category)
  ) {
    fail("invalid-report-payload");
  }

  const subReason = optionalText(data.subReason, 160);
  const freeformNote = optionalText(data.freeformNote, 500);
  // Preserve the existing category→reason mapping: impersonation is stored as
  // reason "other" for the legacy queue taxonomy.
  const reason = data.category === "impersonation" ? "other" : data.category;

  return {
    targetType: target.targetType,
    targetId: target.targetId,
    category: data.category,
    reason,
    ...(subReason ? { subReason } : {}),
    ...(freeformNote ? { freeformNote } : {}),
    hideFromFeed: optionalBoolean(data.hideFromFeed),
    blockAuthor: optionalBoolean(data.blockAuthor),
  };
}

function targetUid(value) {
  try {
    return assertDocumentId(value);
  } catch (_) {
    fail("report-target-unavailable");
  }
}

function previewString(value) {
  return typeof value === "string" ? value : null;
}

async function readSnapshot(reader, ref) {
  // Admin Firestore reads through DocumentReference#get(); a transaction
  // supplies transaction.get(ref). Keeping the distinction here lets
  // createReport / listPendingReports and resolveReport share one helper.
  if (reader === undefined) return ref.get();
  return reader.get(ref);
}

async function readExisting(reader, ref) {
  const snapshot = await readSnapshot(reader, ref);
  if (!snapshot.exists) fail("report-target-unavailable");
  return snapshot.data() || {};
}

async function assertReporterCanSeeActivity({
  firestore,
  reader,
  activity,
  reporterUid,
}) {
  // Omitted only by the admin queue/action path. A normal report creation
  // must not turn an enumerable activity id into a private-content oracle.
  if (reporterUid === undefined) return;

  const uid = assertDocumentId(reporterUid);
  const authorId = targetUid(activity.authorId);
  if (authorId === uid || activity.visibility === "public") return;
  if (activity.visibility !== "followers") {
    fail("report-target-unavailable");
  }

  const followerRef = firestore.doc(
    "followers/" + authorId + "/users/" + uid
  );
  const followerSnap = await readSnapshot(reader, followerRef);
  if (!followerSnap.exists) fail("report-target-unavailable");
}

async function resolveReportTarget({
  firestore,
  reader,
  reporterUid,
  targetType,
  targetId,
}) {
  if (!firestore || typeof firestore.doc !== "function") {
    throw new TypeError("firestore is required");
  }
  if (reader !== undefined && (!reader || typeof reader.get !== "function")) {
    throw new TypeError("reader.get is required");
  }

  const target = normalizeTarget(targetType, targetId);

  if (target.targetType === "activity") {
    const ref = firestore.doc("activities/" + target.activityId);
    const data = await readExisting(reader, ref);
    await assertReporterCanSeeActivity({
      firestore,
      reader,
      activity: data,
      reporterUid,
    });
    const uid = targetUid(data.authorId);
    return {
      targetType: target.targetType,
      targetId: target.targetId,
      targetUid: uid,
      targetRef: ref,
      stored: data,
      preview: {
        authorId: uid,
        authorName: previewString(data.authorName),
        type: previewString(data.type),
        caption: previewString(data.caption),
        workoutName: previewString(data.workoutName),
        runName: previewString(data.runName),
        visibility: previewString(data.visibility),
        flagged: data.flagged === true,
        // A post's photos are part of what was reported (Soc15 call 2):
        // the queue shows them, so a moderator sees the post as its
        // readers did. Only this post's own uploads, at most four.
        photos: postPhotoUrls(data.photos, uid, target.activityId),
      },
    };
  }

  if (target.targetType === "comment") {
    const ref = firestore.doc(
      "comments/" + target.activityId + "/items/" + target.commentId
    );
    const data = await readExisting(reader, ref);
    const activityRef = firestore.doc("activities/" + target.activityId);
    const activity = await readExisting(reader, activityRef);
    await assertReporterCanSeeActivity({
      firestore,
      reader,
      activity,
      reporterUid,
    });
    const uid = targetUid(data.authorId);
    return {
      targetType: target.targetType,
      targetId: target.targetId,
      targetUid: uid,
      targetRef: ref,
      stored: data,
      // The document holding the comment's server-owned commentCount.
      parentRef: activityRef,
      preview: {
        authorId: uid,
        authorName: previewString(data.authorName),
        text: previewString(data.text),
        activityId: target.activityId,
      },
    };
  }

  if (target.targetType === "space_post_comment") {
    // Space posts and their comments are readable by any signed-in user
    // (firestore.rules), so there is no reporter visibility gate here, as
    // for space_post. The post must still exist: a comment under a deleted
    // post is not shown anywhere, and its commentCount has nowhere to live.
    const postRef = firestore.doc(
      "spaces/" + target.spaceId + "/posts/" + target.postId
    );
    const ref = firestore.doc(
      "spaces/" +
        target.spaceId +
        "/posts/" +
        target.postId +
        "/comments/" +
        target.commentId
    );
    const data = await readExisting(reader, ref);
    await readExisting(reader, postRef);
    const uid = targetUid(data.authorId);
    return {
      targetType: target.targetType,
      targetId: target.targetId,
      targetUid: uid,
      targetRef: ref,
      stored: data,
      parentRef: postRef,
      preview: {
        authorId: uid,
        authorName: previewString(data.authorName),
        text: previewString(data.text),
        spaceId: target.spaceId,
        postId: target.postId,
      },
    };
  }

  if (target.targetType === "segment") {
    // Anyone signed in reads a segment by its id (firestore.rules), so
    // there is no reporter visibility gate, as for a space post. Its maker
    // is the owner record, which only the maker and the server read: the
    // moderator sees who made it, the reporter is never told. A segment
    // with no readable maker is unavailable, as a post with no author is.
    const ref = firestore.doc("segments/" + target.segmentId);
    const data = await readExisting(reader, ref);
    const owner = await readExisting(
      reader,
      firestore.doc("segmentOwners/" + target.segmentId)
    );
    const uid = targetUid(owner.uid);
    const profile = await readSnapshot(
      reader,
      firestore.doc("users/" + uid + "/public/profile")
    );
    const maker = profile.exists ? profile.data() || {} : {};
    return {
      targetType: target.targetType,
      targetId: target.targetId,
      targetUid: uid,
      targetRef: ref,
      stored: data,
      preview: {
        authorId: uid,
        authorName: previewString(maker.displayName),
        name: previewString(data.name),
        segmentId: target.segmentId,
      },
    };
  }

  if (target.targetType === "user") {
    const ref = firestore.doc("users/" + target.uid + "/public/profile");
    const data = await readExisting(reader, ref);
    // The photo is what a profile is most often reported for, so the queue
    // shows it, held to where a photo other people see may come from.
    const photo = publicPhotoUrl(data.photoURL);
    return {
      targetType: target.targetType,
      targetId: target.targetId,
      targetUid: target.uid,
      targetRef: ref,
      preview: {
        uid: target.uid,
        displayName: previewString(data.displayName),
        photos: photo ? [photo] : [],
      },
    };
  }

  const ref = firestore.doc(
    "spaces/" + target.spaceId + "/posts/" + target.postId
  );
  const data = await readExisting(reader, ref);
  const uid = targetUid(data.authorId);
  return {
    targetType: target.targetType,
    targetId: target.targetId,
    targetUid: uid,
    targetRef: ref,
    stored: data,
    preview: {
      authorId: uid,
      authorName: previewString(data.authorName),
      title: previewString(data.title),
      body: previewString(data.body),
      spaceId: target.spaceId,
      // The photo is what auto-moderation cannot read, so the queue shows
      // it, as it shows an activity's: only the author's own upload.
      photos: spacePostPhotoUrls(data.photoUrl, uid),
    },
  };
}

/**
 * Queue the writes that take a resolved target out of the app, inside the
 * resolveReport transaction (after all of its reads). Returns what was done.
 *
 *   activity            → flagged and made private: the author keeps it,
 *                         nobody else can read it (firestore.rules). The
 *                         audience it had stays on it as `hiddenFrom`.
 *   comment,
 *   space_post_comment  → deleted, and the parent's server-owned
 *                         commentCount decremented in the same commit.
 *   space_post          → deleted. Any signed-in user can read a space
 *                         post, so there is no visibility to turn off.
 *   segment             → deleted, which is what its maker's Delete does
 *                         first: no page opens it and no run is timed on
 *                         it again.
 *
 * The caller keeps the deleted document (`target.stored`), so the decision
 * can be put back; lib/moderationHold.js says for how long, and what
 * becomes of a post's likes and comments and a segment's times. With `keep`
 * a feed post stops naming its photos and its map, which are locked
 * (lib/keptReports.js); the other kinds are gone from here anyway.
 *
 * Comments and posts are deleted rather than flagged because a flag would
 * hide nothing: the rules let every signed-in user read them, and rules
 * cannot filter a list query.
 */
function queueContentHide({
  transaction,
  target,
  adminUid,
  serverTimestamp,
  increment,
  deleteField,
  keep = false,
}) {
  if (!HIDEABLE_TARGET_TYPES.includes(target.targetType)) {
    throw new TypeError("not a hideable target: " + target.targetType);
  }
  if (target.targetType === "activity") {
    // Hidden already, by the filter or by another report: the audience it
    // was hidden from is the one recorded then.
    const audience = target.stored.flagged === true
      ? {}
      : { hiddenFrom: target.stored.visibility || "private" };
    transaction.update(target.targetRef, {
      ...audience,
      autoFlagged: deleteField(),
      flagged: true,
      flaggedBy: "admin",
      flaggedByAdminUid: adminUid,
      flaggedAt: serverTimestamp(),
      visibility: "private",
      ...(keep ? { photos: deleteField(), routeMap: deleteField() } : {}),
    });
    return "flagged-private";
  }
  transaction.delete(target.targetRef);
  if (target.parentRef) {
    transaction.update(target.parentRef, { commentCount: increment(-1) });
  }
  return "deleted";
}

module.exports = {
  TARGET_TYPES,
  HIDEABLE_TARGET_TYPES,
  REPORT_CATEGORIES,
  CHILD_SAFETY,
  INTIMATE_IMAGE,
  URGENT_SUB_REASONS,
  isUrgentReport,
  queueOrder,
  ReportTargetError,
  isReportTargetError,
  normalizeCreateReportInput,
  resolveReportTarget,
  queueContentHide,
};
