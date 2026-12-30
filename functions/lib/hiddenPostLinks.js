"use strict";

/**
 * The links to a hidden feed post's photos and maps.
 *
 * Hiding a feed post makes it private and leaves its files where they are,
 * since it can be put back. The app shows them through `readActivityMedia`,
 * which asks the post each time (activityMedia.js), but a file can also have
 * a download link, which opens for anyone holding it. So once a moderator
 * has hidden the post, for any reason, every link to a file in its two
 * folders is closed. Its author still sees it in the app, and a moderator on
 * the moderation page: neither goes by a link.
 *
 * Which links there were is on the decision's record as `closedLinks`, which
 * no client reads, noted before they are closed. Put back, those open again
 * and no others. What is kept for child safety is locked instead
 * (keptReports.js) and its pictures do not come back.
 */

const { fileLinks, filesIn, filesOf, unlessGone } = require("./keptReports");

const setLinks = (file, tokens) =>
  unlessGone(() =>
    file.setMetadata({ metadata: { firebaseStorageDownloadTokens: tokens } })
  );

async function closeLinks({ firestore, bucket, id, record }) {
  const files = await filesIn(bucket, filesOf(record, {}));
  const links = (
    await Promise.all(
      files.map(async (file) => ({
        file,
        path: file.name,
        tokens: await unlessGone(() => fileLinks(file)),
      }))
    )
  ).filter(({ tokens }) => !!tokens);
  if (links.length === 0) return;

  const ref = firestore.doc(`reportAuthority/${id}`);
  const noted = await firestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const { takenDown, closedLinks = [] } = (snap.exists && snap.data()) || {};
    if (!takenDown) return false;
    const now = new Set(links.map(({ path }) => path));
    tx.update(ref, {
      closedLinks: [
        ...closedLinks.filter(({ path }) => !now.has(path)),
        ...links.map(({ path, tokens }) => ({ path, tokens })),
      ],
    });
    return true;
  });
  if (noted) await Promise.all(links.map(({ file }) => setLinks(file, null)));
}

/** Two reports of one post can each have hidden it, and the links are noted
 *  with the first. */
async function openLinks({ firestore, bucket, targetId }) {
  const records = await firestore
    .collection("reportAuthority")
    .where("targetId", "==", targetId)
    .get();
  const closed = records.docs
    .map((doc) => doc.data() || {})
    .filter((record) => record.targetType === "activity")
    .flatMap((record) => record.closedLinks || []);
  await Promise.all(
    closed.map(async ({ path, tokens }) => {
      const file = bucket.file(path);
      // One uploaded again since has a link of its own.
      if (await unlessGone(() => fileLinks(file))) return;
      await setLinks(file, tokens);
    })
  );
}

/** Close or open the links to a feed post's files, as the decision on this
 *  record stands. */
async function settleLinks({ firestore, getBucket, id, record }) {
  const { targetType, targetId, takenDown, putBack } = record;
  if (targetType !== "activity" || (takenDown?.by !== "admin" && !putBack))
    return;
  const bucket = getBucket();
  if (takenDown) await closeLinks({ firestore, bucket, id, record });
  // Read after: put back while they were being closed, they open again.
  const post = await firestore.doc(`activities/${targetId}`).get();
  if (post.exists && (post.data() || {}).flagged !== true)
    await openLinks({ firestore, bucket, targetId });
}

module.exports = { settleLinks };
