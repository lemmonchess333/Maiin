"use strict";

/**
 * What a moderator or the word filter took out of the app, kept so that the
 * decision can be put back.
 *
 * A comment, a Space post and a segment are deleted to hide them: any
 * signed-in user may read one, and rules cannot filter a list
 * (reportTargets.queueContentHide). A feed post is made private. Either way
 * the decision is recorded on a `reportAuthority` record, which no client
 * reads, as `takenDown`: who decided, when, and the deleted document as it
 * stood. For PUT_BACK_DAYS a moderator can put it back.
 *
 *   - What hung off it stays where it is meanwhile: a Space post's likes and
 *     comments (firestore.rules shows nobody a comment while its post is
 *     gone) and everyone's times on a segment. A Space post's photo is
 *     closed, so its link opens nothing, and opened again with the post. One
 *     reported as an intimate image is deleted at once and does not come
 *     back.
 *   - What was reported as a danger to a child is not deleted at all: it is
 *     locked and kept for longer (keptReports.js). Only the owner can put it
 *     back, and its pictures stay locked when they do.
 *   - `expiresAt` is the end. hourlyHeldPostSweep deletes the record then,
 *     and onReportAuthorityDeleted takes away what had been left in place.
 *     Deleting the account of the person who wrote it deletes the record
 *     too (accountDeletionSocial.js), with the same ending.
 *   - A post the word filter holds has a record of its own, not a report
 *     anyone filed: `reports/filter-…`, status "held", so the queue can
 *     list it and the writer's account deletion finds it.
 *   - Putting something back writes documents and nothing else. The notices
 *     a comment or a like sends come from their callables, not from here.
 *   - What a decision does beyond its own commit, a word to the person who
 *     wrote it included, is owed on the record as `unfinishedSince`
 *     (decisionFinish.js).
 */

const { createHash } = require("node:crypto");
const { accountsLive } = require("./activityMedia");
const { refusedTexts } = require("./activityModeration");
const discoveryHidden = require("./discoveryHidden");
const { isDocumentId } = require("./documentId");
const { carriedName } = require("./identityResync");
const {
  deleteKept,
  filesOf,
  keptFields,
  lockFiles,
} = require("./keptReports");
const { publicPhotoUrl } = require("./publicPhotoUrl");
const { canBePutBack, wordsPreview } = require("./reportedCopy");
const {
  INTIMATE_IMAGE,
  isReportTargetError,
  resolveReportTarget,
} = require("./reportTargets");
const { readShare } = require("./sharedPosts");
const { millisOf } = require("./socialPush");
const { readRoutePrivacy, sessionWithRouteCut } = require("./sharedRoute");
const { ownedPhotoPath } = require("./spacePostPhoto");

/** How long a decision can be put back, and so how long what it was made
 *  about is kept. A month covers someone asking for a review of it. */
const PUT_BACK_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The records one read of the page's list, or one sweep, takes. */
const LIST_PAGE = 200;
const SWEEP_PAGE = 200;

const SHOWN = Object.freeze(["public", "followers"]);

/** Why something cannot be put back. The callable words each. */
class HoldError extends Error {
  constructor(reason) {
    super(reason);
    this.name = "HoldError";
    this.reason = reason;
  }
}

/** The field that says a decision has more to do (decisionFinish.js). */
const unfinished = (now) => ({ unfinishedSince: new Date(now) });

const endsAt = (now) => new Date(now + PUT_BACK_DAYS * DAY_MS);

/** The document a deleted target stood at, from its server-issued ids. */
function targetPath({ targetType, targetId }) {
  const [a, b, c] = targetId.split(":");
  if (targetType === "comment") return `comments/${a}/items/${b}`;
  if (targetType === "space_post") return `spaces/${a}/posts/${b}`;
  if (targetType === "space_post_comment")
    return `spaces/${a}/posts/${b}/comments/${c}`;
  if (targetType === "segment") return `segments/${a}`;
  return `activities/${a}`;
}

/** What a target cannot stand without: the post a comment is on, the record
 *  of who made a segment. */
function neededPath({ targetType, targetId }) {
  const [a, b] = targetId.split(":");
  if (targetType === "comment") return `activities/${a}`;
  if (targetType === "space_post_comment") return `spaces/${a}/posts/${b}`;
  if (targetType === "segment") return `segmentOwners/${a}`;
  return null;
}

/**
 * The fields a hide puts on its report's record. `stored` is the document
 * about to be deleted; a feed post stays where it is, so only a kept one,
 * which its author could delete, is copied.
 */
function hiddenByModerator({ target, record, report, adminUid, now, keep }) {
  const copied = keep || target.targetType !== "activity";
  const deletesPhoto =
    !keep &&
    target.targetType === "space_post" &&
    report.subReason === INTIMATE_IMAGE;
  return {
    takenDown: {
      by: "admin",
      uid: adminUid,
      at: new Date(now),
      ...(copied ? { doc: target.stored } : {}),
      ...(deletesPhoto ? { photoDeleted: true } : {}),
    },
    ...(keep
      ? keptByModerator({ target, record, adminUid, now })
      : { expiresAt: endsAt(now) }),
  };
}

/** The fields that keep a decision about something, hidden or gone. */
function keptByModerator({ target, record, adminUid, now }) {
  return keptFields({
    record,
    files: filesOf(target, {
      stored: target.stored,
      reported: record.reported,
    }),
    adminUid,
    now,
    madeAt: millisOf(target.stored?.createdAt),
  });
}

const FILTER_PREFIX = "filter-";

/** One record for each post the filter holds, however often it is told. */
function filterRecordId(targetType, targetId) {
  const of = `${targetType}:${targetId}`;
  return `${FILTER_PREFIX}${createHash("sha256").update(of).digest("hex").slice(0, 40)}`;
}

/**
 * Record, inside the caller's transaction, that the word filter took a post
 * out of sight. `field` is what it refused. Only a Space post needs its
 * document kept.
 */
function recordFilterHold({
  firestore,
  tx,
  targetType,
  targetId,
  targetUid,
  field,
  doc,
  now = Date.now(),
}) {
  if (!isDocumentId(targetUid)) return false;
  const id = filterRecordId(targetType, targetId);
  tx.set(firestore.doc(`reports/${id}`), {
    reporterId: null,
    targetType,
    targetId,
    targetUid,
    reason: "other",
    category: "filter",
    status: "held",
    createdAt: new Date(now),
  });
  tx.set(firestore.doc(`reportAuthority/${id}`), {
    version: 1,
    targetType,
    targetId,
    targetUid,
    issuedAt: new Date(now),
    takenDown: {
      by: "filter",
      at: new Date(now),
      field,
      neverShown: true,
      ...(doc ? { doc } : {}),
    },
    expiresAt: endsAt(now),
  });
  return true;
}

/**
 * What the moderation page lists under the reports: the posts the filter is
 * holding, what a moderator hid in the last PUT_BACK_DAYS, and what is kept
 * and locked. Newest first.
 */
async function listHeld({ firestore, now, logger = console }) {
  // Read apart, so what is kept for a year cannot push out what ends sooner.
  const soon = endsAt(now);
  const all = firestore.collection("reportAuthority");
  const pages = await Promise.all(
    [
      all.where("expiresAt", ">", new Date(now)).where("expiresAt", "<=", soon),
      all.where("expiresAt", ">", soon),
    ].map((page) => page.orderBy("expiresAt", "desc").limit(LIST_PAGE).get())
  );
  const decidedAt = ({ takenDown, kept }) =>
    millisOf(takenDown ? takenDown.at : kept.at);
  const records = pages
    .flatMap((page) => page.docs)
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .filter((record) => record.kept || canBePutBack(record, now))
    .sort((a, b) => decidedAt(b) - decidedAt(a));

  // Two reports of one post are two records and one thing to put back. Each
  // that keeps something says where.
  const seen = new Set();
  const once = records.filter(({ targetType, targetId, kept }) => {
    if (kept) return true;
    const key = `${targetType}:${targetId}`;
    return seen.has(key) ? false : seen.add(key);
  });

  const rows = await Promise.all(
    once.map(async (record) => {
      try {
        return record.kept
          ? keptRow(record)
          : await listedRow({ firestore, record });
      } catch (err) {
        logger.error("listHiddenContent.row_failed", {
          recordId: record.id,
          message: err && err.message,
        });
        return null;
      }
    })
  );
  return rows.filter(Boolean);
}

/** What is kept and locked: its words, how many pictures, and no picture. */
function keptRow(record) {
  const { targetType, targetId, targetUid, takenDown, kept } = record;
  const doc = takenDown?.doc || kept.doc;
  return {
    id: record.id,
    targetType,
    targetId,
    targetUid,
    target: {
      ...wordsPreview(record, doc || record.reported),
      authorName: typeof doc?.authorName === "string" ? doc.authorName : null,
    },
    by: "admin",
    refused: [],
    hiddenAt: millisOf(kept.at),
    expiresAt: millisOf(record.expiresAt),
    photo: null,
    needsLift: false,
    kept: {
      // Null while they are still being locked.
      pictures: kept.pictures ?? null,
      // Who can put its words back: a profile, and what its writer had
      // already deleted, have nothing to put back.
      putBack: takenDown ? "owner" : null,
      putBackAt: millisOf(record.putBack?.at),
    },
  };
}

async function listedRow({ firestore, record }) {
  const { targetType, targetId, targetUid, takenDown } = record;
  let target = null;
  let held = takenDown.doc;
  if (targetType === "activity") {
    // The post is still there: shown as it is now, and gone from the list
    // once its author has deleted it or it has been put back.
    try {
      const live = await resolveReportTarget({
        firestore,
        targetType,
        targetId,
      });
      if (live.preview.flagged) target = live.preview;
      held = live.stored;
    } catch (err) {
      if (!isReportTargetError(err)) throw err;
    }
    if (!target) return null;
  } else {
    if ((await firestore.doc(targetPath(record)).get()).exists) return null;
    target = {
      ...wordsPreview(record, held),
      authorName: typeof held.authorName === "string" ? held.authorName : null,
    };
  }
  const restricted = await firestore
    .doc(`globalRestrictedUids/${targetUid}`)
    .get();
  return {
    id: record.id,
    targetType,
    targetId,
    targetUid,
    target,
    by: takenDown.by,
    // What the filter refused, when it was the filter.
    refused: takenDown.field ? refusedTexts(held, takenDown.field) : [],
    hiddenAt: millisOf(takenDown.at),
    expiresAt: millisOf(record.expiresAt),
    // A Space post's photo is closed while the post is down, so the page
    // says it has one and shows none.
    photo: !(targetType === "space_post" && held.photoUrl)
      ? null
      : takenDown.photoDeleted
        ? "deleted"
        : "kept",
    // It was never up, and a restricted account publishes nothing new.
    needsLift: takenDown.neverShown === true && restricted.exists,
  };
}

/** A document under its writer's name and photo as they are now: a name or
 *  a photo changed since, or taken down by a moderator, does not return.
 *  The Tropos Team's posts are signed by hand. */
function underOwnName(doc, profile) {
  if (doc.official === true) return { ...doc };
  const { authorName: _name, authorPhotoURL: _photo, ...rest } = doc;
  const photo = publicPhotoUrl(profile.photoURL);
  return {
    ...rest,
    authorName: carriedName(profile.displayName) || "Athlete",
    ...(photo ? { authorPhotoURL: photo } : {}),
  };
}

/** A comment's reactions, without those of an account deleted since. */
async function liveReactions({ firestore, tx, reactions }) {
  const lists = Object.entries(reactions || {}).filter(([, uids]) =>
    Array.isArray(uids)
  );
  const uids = [...new Set(lists.flatMap(([, list]) => list))];
  const gone = new Set();
  await Promise.all(
    uids.map(async (uid) => {
      const live =
        isDocumentId(uid) &&
        (await tx.get(firestore.doc(`users/${uid}`))).exists;
      if (!live) gone.add(uid);
    })
  );
  return Object.fromEntries(
    lists.map(([key, list]) => [key, list.filter((uid) => !gone.has(uid))])
  );
}

/** Reads what a deleted document needs to stand again, and returns the
 *  writes that put it there. */
async function readRestore({
  firestore,
  tx,
  record,
  ref,
  increment,
  photoLocked,
}) {
  const { targetType, targetUid, takenDown } = record;
  const needed = neededPath(record);
  const parent = needed ? await tx.get(firestore.doc(needed)) : null;
  if (parent && !parent.exists)
    throw new HoldError(targetType === "segment" ? "gone" : "parent-gone");
  if (targetType === "segment") return () => tx.set(ref, takenDown.doc);

  const profile = await tx.get(
    firestore.doc(`users/${targetUid}/public/profile`)
  );
  const doc = underOwnName(
    takenDown.doc,
    (profile.exists && profile.data()) || {}
  );
  if (targetType !== "space_post") {
    if (doc.reactions)
      doc.reactions = await liveReactions({
        firestore,
        tx,
        reactions: doc.reactions,
      });
    return () => {
      tx.set(ref, doc);
      tx.update(parent.ref, { commentCount: increment(1) });
    };
  }

  if (takenDown.photoDeleted || photoLocked) delete doc.photoUrl;
  // Nobody could add to these while the post was down, and an account
  // deleted meanwhile took its own away.
  const [likes, comments] = await Promise.all(
    ["likes", "comments"].map((name) => tx.get(ref.collection(name).count()))
  );
  doc.likeCount = likes.data().count;
  doc.commentCount = comments.data().count;
  if (doc.activity && doc.activity.routePreview)
    doc.activity = sessionWithRouteCut(
      doc.activity,
      await readRoutePrivacy({ firestore, tx, uid: targetUid })
    );
  return () => tx.set(ref, doc);
}

/** Reads what a feed post needs to have its audience again, and returns the
 *  writes. Its words, its route and its photos were never moved. */
async function readShow({ firestore, tx, ref, post, deleteField, now }) {
  const asked = SHOWN.includes(post.hiddenFrom) ? post.hiddenFrom : "private";
  const share = await readShare({
    firestore,
    tx,
    postId: ref.id,
    post,
    deleteField,
    now,
  });
  const changes = {
    ...share.identity,
    visibility: asked,
    ...(asked === "public" && discoveryHidden.isDiscoveryHidden(post.authorId)
      ? discoveryHidden.HIDE_UPDATE
      : {}),
  };
  for (const field of [
    "flagged",
    "autoFlagged",
    "flaggedField",
    "flaggedBy",
    "flaggedByAdminUid",
    "flaggedAt",
    "hiddenFrom",
  ])
    changes[field] = deleteField();
  return () => {
    // Counted, never refused: a moderator chose this one post.
    if (asked !== "private") share.count();
    tx.update(ref, changes);
  };
}

/**
 * Put back what the record `id` holds. Answers `{ targetType, ref, again,
 * neverShown }`; `again` when an earlier call already did it. Throws a
 * HoldError saying why it cannot be done.
 */
async function putBack({
  firestore,
  id,
  adminUid,
  mayDecideAbout,
  isOwner,
  deleteField,
  serverTimestamp,
  increment,
  now = Date.now(),
}) {
  const recordRef = firestore.doc(`reportAuthority/${id}`);
  const reportRef = firestore.doc(`reports/${id}`);
  return firestore.runTransaction(async (tx) => {
    const [recordSnap, reportSnap] = await Promise.all([
      tx.get(recordRef),
      tx.get(reportRef),
    ]);
    const record = recordSnap.exists ? recordSnap.data() || {} : null;
    if (record && !mayDecideAbout(adminUid, record.targetUid))
      throw new HoldError("own");
    if (record && record.putBack && !record.takenDown)
      return {
        targetType: record.targetType,
        ref: firestore.doc(targetPath(record)),
        neverShown: record.putBack.neverShown === true,
        again: true,
      };
    if (!record || !record.takenDown) throw new HoldError("gone");
    if (!canBePutBack(record, now)) throw new HoldError("too-late");

    const { targetType, targetId, targetUid, takenDown } = record;
    // Kept through this report or another of the same thing.
    const { kept } = await holdOn({ firestore, tx, targetType, targetId });
    if (kept && !isOwner(adminUid)) throw new HoldError("owner-only");
    const ref = firestore.doc(targetPath(record));
    const neverShown = takenDown.neverShown === true;
    if (!(await accountsLive({ firestore, tx, uids: [targetUid] })))
      throw new HoldError("account-gone");
    // What was up before a restriction stays up under one. What the filter
    // held was never up, and a restricted account publishes nothing.
    if (
      neverShown &&
      (await tx.get(firestore.doc(`globalRestrictedUids/${targetUid}`))).exists
    )
      throw new HoldError("restricted");

    const current = await tx.get(ref);
    let write = null;
    if (targetType === "activity") {
      if (!current.exists) throw new HoldError("gone");
      const post = current.data() || {};
      if (post.flagged === true)
        write = await readShow({ firestore, tx, ref, post, deleteField, now });
    } else if (!current.exists) {
      write = await readRestore({
        firestore,
        tx,
        record,
        ref,
        increment,
        photoLocked: !!kept,
      });
    }

    if (write) write();
    tx.update(recordRef, {
      takenDown: deleteField(),
      putBack: { by: adminUid, at: new Date(now), neverShown },
      ...unfinished(now),
      // What it said stays with its pictures until the end of its time. The
      // owner has judged it, so a later report of it is any other report.
      ...(record.kept
        ? { "kept.doc": takenDown.doc, childSafety: deleteField() }
        : {}),
    });
    if (reportSnap.exists)
      tx.update(reportRef, {
        hideUndoneBy: adminUid,
        hideUndoneAt: serverTimestamp(),
        ...(takenDown.by === "filter"
          ? {
              status: "resolved",
              resolvedBy: adminUid,
              resolvedAt: serverTimestamp(),
            }
          : {}),
      });
    return { targetType, ref, neverShown, again: false };
  });
}

/**
 * A moderator agrees with the filter: the post stays out of sight, and the
 * record is theirs, to be put back within PUT_BACK_DAYS of now like any
 * other decision. Asked again, or of something a moderator already hid, it
 * changes nothing.
 */
async function keepHidden({
  firestore,
  id,
  adminUid,
  mayDecideAbout,
  serverTimestamp,
  now = Date.now(),
}) {
  const recordRef = firestore.doc(`reportAuthority/${id}`);
  const reportRef = firestore.doc(`reports/${id}`);
  return firestore.runTransaction(async (tx) => {
    const [recordSnap, reportSnap] = await Promise.all([
      tx.get(recordRef),
      tx.get(reportRef),
    ]);
    const record = recordSnap.exists ? recordSnap.data() || {} : null;
    if (record && !mayDecideAbout(adminUid, record.targetUid))
      throw new HoldError("own");
    if (record && record.putBack && !record.takenDown)
      throw new HoldError("put-back");
    if (!record || !record.takenDown) throw new HoldError("gone");
    if (record.takenDown.by !== "filter") return;
    tx.update(recordRef, {
      takenDown: {
        ...record.takenDown,
        by: "admin",
        uid: adminUid,
        at: new Date(now),
      },
      expiresAt: endsAt(now),
      ...unfinished(now),
    });
    if (reportSnap.exists)
      tx.update(reportRef, {
        status: "resolved",
        resolvedBy: adminUid,
        resolvedAt: serverTimestamp(),
      });
  });
}

/** What the records say of one target: `held` is the record holding it,
 *  `kept` the one whose files are locked, `putBack` that a moderator
 *  returned it. */
async function holdOn({ firestore, tx, targetType, targetId }) {
  const records = await tx.get(
    firestore.collection("reportAuthority").where("targetId", "==", targetId)
  );
  const mine = records.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .filter((record) => record.targetType === targetType);
  return {
    held: mine.find((record) => record.takenDown) || null,
    kept:
      mine.find((record) => record.kept && record.takenDown) ||
      mine.find((record) => record.kept && !record.putBack) ||
      null,
    putBack: mine.some((record) => record.putBack && !record.takenDown),
  };
}

/** `holdOn` a Space post, with the post itself, read together. */
async function spacePostState({ firestore, tx, ref }) {
  const [, spaceId, , postId] = ref.path.split("/");
  const [post, hold] = await Promise.all([
    tx.get(ref),
    holdOn({
      firestore,
      tx,
      targetType: "space_post",
      targetId: `${spaceId}:${postId}`,
    }),
  ]);
  return { post, ...hold };
}

const readSpacePostState = ({ firestore, ref }) =>
  firestore.runTransaction((tx) => spacePostState({ firestore, tx, ref }), {
    readOnly: true,
  });

/** The Storage file a Space post names, when it is its writer's own. */
function photoFile(bucket, post) {
  const path = ownedPhotoPath(post.photoUrl, post.authorId, bucket.name);
  return path ? bucket.file(path) : null;
}

/** Runs one Storage step; a file already gone is one with nothing to do. */
async function onFile(step) {
  try {
    await step();
  } catch (err) {
    if (!(err && Number(err.code) === 404)) throw err;
  }
}

/** The link in `photoUrl` opens the file (`open`), or opens nothing. */
async function setPhotoOpen(bucket, post, open) {
  const file = photoFile(bucket, post);
  if (!file) return;
  const token = open ? new URL(post.photoUrl).searchParams.get("token") : null;
  await onFile(() =>
    file.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } })
  );
}

/**
 * After a Space post's document went (`before`) or came back (`after`).
 * Answers whether what hung off a deleted post must stay: `true` while it is
 * held or already back, `false` when it is deleted for good.
 */
async function settleSpacePost({ firestore, ref, before, after, getBucket }) {
  if (after) {
    // A new post with a photo: only one put back can have it closed.
    if (before || !after.photoUrl) return true;
    const { putBack: returned } = await readSpacePostState({ firestore, ref });
    if (returned) await setPhotoOpen(getBucket(), after, true);
    return true;
  }
  if (!before) return false;
  const { post, held, kept } = await readSpacePostState({ firestore, ref });
  if (post.exists) return true;
  if (!held) return false;
  if (!before.photoUrl) return true;
  const bucket = getBucket();
  if (kept) {
    await lockFiles({ bucket, id: kept.id, record: kept });
    return true;
  }
  if (held.takenDown.photoDeleted) {
    const file = photoFile(bucket, before);
    if (file) await onFile(() => file.delete());
    return true;
  }
  await setPhotoOpen(bucket, before, false);
  // Put back while the photo was being closed: open it again.
  if ((await ref.get()).exists) await setPhotoOpen(bucket, before, true);
  return true;
}

/** The records whose time is up. onReportAuthorityDeleted does the rest. A
 *  kept one goes only once its folder has: nothing else would find it. */
async function sweepExpired({ firestore, now, getBucket, logger = console }) {
  const over = await firestore
    .collection("reportAuthority")
    .where("expiresAt", "<=", new Date(now))
    .limit(SWEEP_PAGE)
    .get();
  const ended = [];
  for (const doc of over.docs) {
    try {
      if (doc.data().kept) await deleteKept({ getBucket, id: doc.id });
      ended.push(doc);
    } catch (err) {
      logger.error("sweepExpired.kept_failed", {
        id: doc.id,
        message: err && err.message,
      });
    }
  }
  if (ended.length === 0) return 0;
  const batch = firestore.batch();
  for (const doc of ended) {
    batch.delete(doc.ref);
    // The filter's own entry, which nobody filed. A person's report stays.
    if (doc.id.startsWith(FILTER_PREFIX))
      batch.delete(firestore.doc(`reports/${doc.id}`));
  }
  await batch.commit();
  return ended.length;
}

/**
 * A record has gone, at its end or with its writer's account: what had been
 * left in place for a put back goes too, and what was locked. A post put
 * back meanwhile keeps everything it went back with.
 */
async function finishRemoval({
  firestore,
  id,
  record,
  getBucket,
  removeSegment,
}) {
  const { targetType, takenDown, kept } = record || {};
  if (kept) await deleteKept({ getBucket, id });
  if (!takenDown || !takenDown.doc) return false;
  if (targetType !== "space_post" && targetType !== "segment") return false;
  const ref = firestore.doc(targetPath(record));
  if ((await ref.get()).exists) return false;
  if (targetType === "segment") {
    await removeSegment(firestore, ref.id);
    return true;
  }
  await firestore.recursiveDelete(ref);
  if (takenDown.doc.photoUrl) {
    const file = photoFile(getBucket(), takenDown.doc);
    if (file) await onFile(() => file.delete());
  }
  return true;
}

module.exports = {
  HoldError,
  LIST_PAGE,
  PUT_BACK_DAYS,
  SWEEP_PAGE,
  endsAt,
  filterRecordId,
  finishRemoval,
  hiddenByModerator,
  holdOn,
  keepHidden,
  keptByModerator,
  listHeld,
  putBack,
  recordFilterHold,
  settleSpacePost,
  spacePostState,
  sweepExpired,
  targetPath,
  unfinished,
};
