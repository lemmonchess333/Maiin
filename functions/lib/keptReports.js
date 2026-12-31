"use strict";

/**
 * What a moderator takes down as a danger to a child, kept and locked.
 *
 * Anything else a decision hides can go back for 30 days and is then deleted
 * (moderationHold.js). This is reported to the National Crime Agency, and the
 * law asks for it to be kept for a year from the day that report is sent
 * (SI 2026/268, regulation 8). So nothing about it is deleted, whichever
 * button the moderator pressed:
 *
 *   - The report's `reportAuthority` record, which no client reads, says so
 *     as `kept`, and holds the words (moderationHold's `takenDown.doc`, and
 *     `reported`).
 *   - Its files move to `kept-reports/{reportId}/`, which storage.rules gives
 *     to nobody, the person who uploaded them included. The post or profile
 *     stops naming them in the commit that decides, every link to them is
 *     closed first, and no callable reads the folder. A picture is locked
 *     even when the rest is put back.
 *   - `account.json` beside them holds what the person posted and who they
 *     were in touch with in the two weeks before, with the photos on it:
 *     only what other people could see or were sent.
 *
 * It lasts KEEP_DAYS from the decision: the year, and a month to send the
 * report in. hourlyHeldPostSweep then deletes the folder and the record.
 * Deleting the account of the person who wrote it deletes both at once
 * (onReportAuthorityDeleted).
 *
 * The files are moved after the commit (decisionFinish.js), by whoever comes
 * first: the callable that decided, the trigger on the post, or the hourly
 * job. Every step can run again, and beside another run of itself.
 */

const { transactionAccountsLive } = require("./deletionTransactionGuard");
const { postPhotoPrefix } = require("./postPhotos");
const { photoPath } = require("./reportedCopy");
const { CHILD_SAFETY } = require("./reportTargets");
const { routeMapPrefix } = require("./routeMapFiles");
const { millisOf } = require("./socialPush");
const { spacePostPhotoUrls } = require("./spacePostPhoto");

const DAY_MS = 24 * 60 * 60 * 1000;
/** The year the law asks for, at its longest, and a month to report in. */
const KEEP_DAYS = 366 + 30;
/** How far back the account's own posts and contacts are copied. */
const BEFORE_DAYS = 14;

const KEPT_FOLDER = "kept-reports";
const ACCOUNT_FILE = "account.json";
const ACCOUNT_FOLDER = "account/";

/** One read of the account's posts or comments, and the most of them. */
const PAGE = 500;
const PAGES = 20;

const keptUntil = (now) => new Date(now + KEEP_DAYS * DAY_MS);
const keptFolder = (id) => `${KEPT_FOLDER}/${id}/`;

/** The records of child safety reports nobody has dismissed: about one
 *  thing, or about anything of one person's. */
async function childSafetyRecords({
  firestore,
  tx,
  targetType,
  targetId,
  targetUid,
}) {
  const [field, value] = targetId
    ? ["targetId", targetId]
    : ["targetUid", targetUid];
  const found = await tx.get(
    firestore
      .collection("reportAuthority")
      .where(field, "==", value)
      .where("childSafety", "==", true)
  );
  return found.docs
    .map((doc) => ({ id: doc.id, ...doc.data() }))
    .filter((record) => !targetType || record.targetType === targetType);
}

/** Whether what `report` is about has to be kept, whatever this report was
 *  filed as: another person may have reported it as a danger to a child. */
async function mustKeep({ firestore, tx, report, authority }) {
  if (report.subReason === CHILD_SAFETY || authority.childSafety === true)
    return true;
  const { targetType, targetId } = authority;
  const records = await childSafetyRecords({
    firestore,
    tx,
    targetType,
    targetId,
  });
  return records.length > 0;
}

/** Where a target's own files are: a folder ends in a slash. `stored` is the
 *  document as it is now, when there is one. */
function filesOf({ targetType, targetId, targetUid }, { stored, reported }) {
  if (targetType === "activity")
    return [
      postPhotoPrefix(targetUid, targetId),
      routeMapPrefix(targetUid, targetId),
    ].filter(Boolean);
  if (targetType === "user") return [`profile-photos/${targetUid}/`];
  if (targetType !== "space_post") return [];
  const now = spacePostPhotoUrls(stored?.photoUrl, targetUid).map(photoPath);
  const then = Array.isArray(reported?.photos) ? reported.photos : [];
  return [...now, ...then].filter(
    (path) =>
      typeof path === "string" && path.startsWith(`space-photos/${targetUid}/`)
  );
}

/**
 * The fields that keep a decision, for its record, in the transaction that
 * makes it. `files` are the folders and paths to lock. A record already kept
 * keeps what it has and starts its time again.
 */
function keptFields({ record, files, adminUid, now, madeAt }) {
  const before = record.kept || {};
  return {
    childSafety: true,
    kept: {
      by: adminUid,
      at: new Date(now),
      // When it was put up, for the two weeks before it.
      ...(madeAt ? { madeAt: new Date(madeAt) } : {}),
      ...before,
      from: [...new Set([...(before.from || []), ...files])],
    },
    expiresAt: keptUntil(now),
  };
}

/** Runs one Storage step; a file already gone is one with nothing to do. */
async function unlessGone(step) {
  try {
    return await step();
  } catch (err) {
    if (err && Number(err.code) === 404) return null;
    throw err;
  }
}

/** When a file was uploaded, a copy of it included. */
async function uploadedAt(file) {
  const [{ timeCreated, metadata }] = await file.getMetadata();
  return metadata?.uploadedAt || timeCreated || null;
}

/** No link opens the file, and a copy of it still says when it was
 *  uploaded. */
async function closeLinks(file, uploaded) {
  await file.setMetadata({
    metadata: { firebaseStorageDownloadTokens: null, uploadedAt: uploaded },
  });
}

/** The download links a file has, as Storage holds them, or null. */
async function fileLinks(file) {
  const [{ metadata }] = await file.getMetadata();
  return metadata?.firebaseStorageDownloadTokens || null;
}

async function filesIn(bucket, sources) {
  const lists = await Promise.all(
    sources.map(async (source) =>
      source.endsWith("/")
        ? (await bucket.getFiles({ prefix: source }))[0]
        : [bucket.file(source)]
    )
  );
  return lists.flat();
}

/** Close every link to the record's files, then move them to its folder. */
async function lockFiles({ bucket, id, record }) {
  const files = await filesIn(bucket, record.kept?.from || []);
  await Promise.all(
    files.map((file) =>
      unlessGone(async () => closeLinks(file, await uploadedAt(file)))
    )
  );
  await Promise.all(
    files.map((file) =>
      unlessGone(async () => {
        await file.copy(bucket.file(`${keptFolder(id)}${file.name}`));
        await file.delete();
      })
    )
  );
}

/** The pictures a record has locked, without the account's others. */
async function picturesIn(bucket, id) {
  const folder = keptFolder(id);
  const files = await filesIn(bucket, [folder]);
  return files.filter(
    ({ name }) =>
      name !== `${folder}${ACCOUNT_FILE}` &&
      !name.startsWith(`${folder}${ACCOUNT_FOLDER}`)
  );
}

/** A stored value as JSON holds it, with its times written out. */
function plain(value) {
  if (Array.isArray(value)) return value.map(plain);
  if (!value || typeof value !== "object") return value ?? null;
  const at = typeof value.toMillis === "function" || value instanceof Date;
  if (at) return new Date(millisOf(value)).toISOString();
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, plain(inner)])
  );
}

/** The documents of `query` made in the window, a page at a time. */
async function madeBetween(query, field, from, to, keep = () => true) {
  const rows = [];
  for (let page = 0, after = null; page < PAGES; page++) {
    const { docs } = await (after ? query.startAfter(after) : query)
      .limit(PAGE)
      .get();
    for (const doc of docs) {
      const data = doc.data() || {};
      const at = millisOf(data[field]);
      if (at >= from && at <= to && keep(doc.ref.path, data))
        rows.push({ path: doc.ref.path, ...data });
    }
    if (docs.length < PAGE) break;
    after = docs[docs.length - 1];
  }
  return rows;
}

const SHARED = Object.freeze(["public", "followers"]);
const wasShared = (post) =>
  SHARED.includes(post.visibility) || SHARED.includes(post.hiddenFrom);

/** What an account shared, and who it was in touch with, in a window. */
async function accountBetween({ firestore, uid, from, to }) {
  const since = new Date(from);
  const made = (group, path, order) => {
    const theirs = firestore
      .collectionGroup(group)
      .where("authorId", "==", uid);
    return madeBetween(
      order ? theirs.orderBy(order) : theirs,
      "createdAt",
      from,
      to,
      (at) => path.test(at)
    );
  };
  const edges = async (path) =>
    (
      await madeBetween(
        firestore.collection(path).where("followedAt", ">=", since),
        "followedAt",
        from,
        to
      )
    ).map((edge) => ({
      uid: edge.path.split("/").at(-1),
      at: edge.followedAt,
    }));
  const [posts, comments, spacePosts, spaceComments, following, followers] =
    await Promise.all([
      madeBetween(
        firestore
          .collection("activities")
          .where("authorId", "==", uid)
          .where("visibility", "in", ["public", "followers", "private"])
          .where("createdAt", ">=", since)
          .orderBy("createdAt", "desc"),
        "createdAt",
        from,
        to,
        (_path, post) => wasShared(post)
      ),
      // The order the index has, which leaves out copies in feeds.
      made("items", /^comments\//, "text"),
      made("posts", /^spaces\//),
      made("comments", /^spaces\//),
      edges(`following/${uid}/users`),
      edges(`followers/${uid}/users`),
    ]);
  // The notices they caused say who they reached: a follow asked for and
  // not accepted, a like, an invitation.
  const contacts = (
    await madeBetween(
      firestore
        .collectionGroup("items")
        .where("fromUserId", "==", uid)
        .where("createdAt", ">=", since)
        .orderBy("createdAt", "desc"),
      "createdAt",
      from,
      to,
      (path) => path.startsWith("notifications/")
    )
  ).map(({ path, type, createdAt }) => ({
    uid: path.split("/")[1],
    type,
    at: createdAt,
  }));
  return {
    posts,
    comments,
    spacePosts,
    spaceComments,
    following,
    followers,
    contacts,
  };
}

/** Copy the two weeks before into the record's folder, once. */
async function keepAccount({ firestore, bucket, id, record }) {
  const folder = keptFolder(id);
  const file = bucket.file(`${folder}${ACCOUNT_FILE}`);
  if (await unlessGone(() => file.getMetadata())) return;
  const uid = record.targetUid;
  const uploads = (
    await Promise.all((await picturesIn(bucket, id)).map(uploadedAt))
  )
    .map(Date.parse)
    .filter(Number.isFinite);
  // A profile photo says when it was uploaded; a post, when it was made.
  const to =
    millisOf(record.kept.madeAt) ??
    (uploads.length > 0 ? Math.max(...uploads) : null) ??
    millisOf(record.issuedAt) ??
    millisOf(record.kept.at);
  const from = to - BEFORE_DAYS * DAY_MS;
  const account = await accountBetween({ firestore, uid, from, to });

  const inWindow = ({ metadata }) => {
    const at = Date.parse(metadata.timeCreated);
    return at >= from && at <= to;
  };
  const profilePhotos = await filesIn(bucket, [`profile-photos/${uid}/`]);
  const postPhotos = await filesIn(bucket, [
    ...account.posts.map((post) =>
      postPhotoPrefix(uid, post.path.split("/")[1])
    ),
    ...account.spacePosts.flatMap((post) =>
      spacePostPhotoUrls(post.photoUrl, uid).map(photoPath)
    ),
  ]);
  await Promise.all(
    [...postPhotos, ...profilePhotos.filter(inWindow)].map((photo) =>
      unlessGone(async () => {
        const uploaded = await uploadedAt(photo);
        const copy = bucket.file(`${folder}${ACCOUNT_FOLDER}${photo.name}`);
        await photo.copy(copy);
        await closeLinks(copy, uploaded);
      })
    )
  );
  await file.save(
    JSON.stringify(plain({ uid, from: new Date(from), to: new Date(to), ...account })),
    { resumable: false, metadata: { contentType: "application/json" } }
  );
}

/**
 * Everything a kept record still needs doing. Nothing is written about an
 * account that is being deleted, and a record that went meanwhile takes its
 * folder with it.
 */
async function finishKept({ firestore, getBucket, id }) {
  const ref = firestore.doc(`reportAuthority/${id}`);
  const snap = await ref.get();
  const record = snap.exists ? snap.data() || {} : null;
  if (!record || !record.kept) return;
  const bucket = getBucket();
  await lockFiles({ bucket, id, record });
  const live = await firestore.runTransaction((tx) =>
    transactionAccountsLive({ firestore, tx, uids: [record.targetUid] })
  );
  if (live) await keepAccount({ firestore, bucket, id, record });

  const pictures = (await picturesIn(bucket, id)).length;
  if ((await ref.get()).exists)
    await ref.update({ "kept.pictures": pictures });
  else await deleteKept({ getBucket, id });
}

/** A record's folder, at its end. */
async function deleteKept({ getBucket, id }) {
  await getBucket().deleteFiles({ prefix: keptFolder(id) });
}

/** A post is being deleted by its author: what a decision has kept of it is
 *  locked before its folders are emptied. */
async function lockBeforeDeletion({ firestore, getBucket, targetType, targetId }) {
  const records = await firestore.runTransaction(
    (tx) => childSafetyRecords({ firestore, tx, targetType, targetId }),
    { readOnly: true }
  );
  for (const record of records)
    if (record.kept)
      await lockFiles({ bucket: getBucket(), id: record.id, record });
}

module.exports = {
  BEFORE_DAYS,
  KEEP_DAYS,
  childSafetyRecords,
  deleteKept,
  fileLinks,
  filesIn,
  filesOf,
  finishKept,
  keptFields,
  keptFolder,
  keptUntil,
  lockBeforeDeletion,
  lockFiles,
  mustKeep,
  unlessGone,
};
