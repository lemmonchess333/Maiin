"use strict";
/**
 * A moderator takes a person's photo and name down.
 *
 * A reported profile has nothing "Hide content" can act on: its content is
 * the photo and the name. This clears both, as the person's own Remove
 * photo does and as a refused name is cleared, on the two documents that
 * hold them: `users/{uid}`, which the app copies the public ones from, and
 * `users/{uid}/public/profile`, which everyone reads. Then the files go
 * (the whole folder: only profile photos live in it, so an earlier one that
 * was reported goes too), and the copies on their posts, comments and
 * memberships are rewritten (identityResync.js), so the name does not live
 * on beside everything they wrote.
 *
 * A person reported as a danger to a child loses their photo and name the
 * same way, but the files are locked and kept (keptReports.js), with the
 * report's record. Anyone else is told, once for each removal
 * (decisionNotices.js).
 *
 * Every step can run again. From before the first one until after the last,
 * `users/{uid}/_engine/identityRemoval` says a removal is part way: the
 * profile is empty by then, so nothing else would show that a file or an old
 * post still has what was removed. The moderation page keeps its button up
 * while the record is there (`removalUnfinished`), and pressing it goes on
 * from where the last one stopped, whether that failed or ran out of time
 * on someone with a great deal written.
 *
 * The person may choose another name and photo afterwards. Whether a
 * restricted account may is the owner's rule to change, not this file's.
 */
const { transactionAccountsLive } = require("./deletionTransactionGuard");
const { tellIdentityRemoved } = require("./decisionNotices");
const { resyncAuthorIdentity } = require("./identityResync");
const {
  childSafetyRecords,
  filesOf,
  keptFields,
  lockFiles,
} = require("./keptReports");
const { unfinished } = require("./moderationHold");
const { millisOf } = require("./socialPush");

/** How long one removal goes on before it stops and says it is not
 *  finished: the app waits 70 seconds for a callable's answer. */
const TIME_LIMIT_MS = 45_000;

/** In the account's own server-only records, which go with the account. */
const unfinishedRef = (firestore, uid) =>
  firestore.doc(`users/${uid}/_engine/identityRemoval`);

/** Whether a removal of this person's photo and name stopped part way. */
async function removalUnfinished({ firestore, uid }) {
  return (await unfinishedRef(firestore, uid).get()).exists;
}

/** The record of a child safety report about this person to keep their photo
 *  with: the one the moderator came from, or one about the profile, or the
 *  newest about anything of theirs. Null when there is none. */
async function recordToKeepWith({ firestore, tx, uid, reportId }) {
  const records = (
    await childSafetyRecords({ firestore, tx, targetUid: uid })
  ).sort((a, b) => millisOf(b.issuedAt) - millisOf(a.issuedAt));
  return (
    records.find((record) => record.id === reportId) ||
    records.find((record) => record.targetType === "user") ||
    records[0] ||
    null
  );
}

/** Reads what taking the photo alone off a profile needs, and returns the
 *  writes. The copies beside what they wrote follow the profile
 *  (onPublicProfileIdentityChanged). */
async function readPhotoRemoval({ firestore, tx, uid }) {
  const accountRef = firestore.doc(`users/${uid}`);
  const publicRef = firestore.doc(`users/${uid}/public/profile`);
  const [account, profile] = await Promise.all([
    tx.get(accountRef),
    tx.get(publicRef),
  ]);
  return () => {
    if (account.exists) tx.update(accountRef, { photoURL: "" });
    if (profile.exists)
      tx.update(publicRef, { photoURL: "", photoStoragePath: null });
  };
}

/**
 * @returns {Promise<{ removed: boolean, finished: boolean, keptWith: string|null, copies?: object }>}
 *   `removed` is false when there is no such profile, or the account is being
 *   deleted, which takes both away with everything else. `finished` is false
 *   when some of what they wrote still has the old name or photo. `keptWith`
 *   is the report whose record the files are kept with, if they are.
 */
async function removeProfileIdentity({
  firestore,
  uid,
  adminUid,
  reportId,
  getBucket,
  deleteField,
  serverTimestamp,
  now = Date.now(),
  timeLimitMs = TIME_LIMIT_MS,
}) {
  const accountRef = firestore.doc(`users/${uid}`);
  const publicRef = firestore.doc(`users/${uid}/public/profile`);
  const done = await firestore.runTransaction(async (tx) => {
    const [live, account, profile, record, started] = await Promise.all([
      transactionAccountsLive({ firestore, tx, uids: [uid] }),
      tx.get(accountRef),
      tx.get(publicRef),
      recordToKeepWith({ firestore, tx, uid, reportId }),
      tx.get(unfinishedRef(firestore, uid)),
    ]);
    if (!live || (!account.exists && !profile.exists)) return null;
    // One that stopped part way emptied the profile, so what there was to
    // take down is kept with it, for the word they are sent.
    const before = started.exists ? started.data() || {} : {};
    const shown = [account, profile].map((snap) =>
      snap.exists ? snap.data() || {} : {}
    );
    const removal = {
      startedAt: before.startedAt || new Date(now),
      had: {
        name: before.had?.name || shown.some((data) => !!data.displayName),
        photo: before.had?.photo || shown.some((data) => !!data.photoURL),
      },
    };
    // Empty, not absent: with no name stored, the app shows the owner the
    // one their sign-in gave.
    if (account.exists) tx.update(accountRef, { displayName: "", photoURL: "" });
    if (profile.exists)
      tx.update(publicRef, {
        displayName: null,
        displayNameLower: null,
        photoURL: "",
        photoStoragePath: null,
      });
    tx.set(unfinishedRef(firestore, uid), removal);
    if (!record) return { record: null, removal };
    const files = filesOf({ targetType: "user", targetUid: uid }, {});
    const fields = keptFields({ record, files, adminUid, now });
    tx.update(firestore.doc(`reportAuthority/${record.id}`), {
      ...fields,
      ...unfinished(now),
    });
    return { record: { id: record.id, ...fields } };
  });
  if (!done) return { removed: false, finished: true, keptWith: null };
  const { record } = done;
  if (record) await lockFiles({ bucket: getBucket(), id: record.id, record });
  else {
    await getBucket().deleteFiles({ prefix: `profile-photos/${uid}/` });
    await tellIdentityRemoved({
      firestore,
      uid,
      reportId,
      ...done.removal,
      serverTimestamp,
    });
  }
  const copies = await resyncAuthorIdentity({
    firestore,
    uid,
    fields: { name: true, photo: true },
    removed: true,
    now,
    deadline: now + timeLimitMs,
    deleteField,
  });
  const finished = copies.truncated.length === 0;
  if (finished) await unfinishedRef(firestore, uid).delete();
  return { removed: true, finished, keptWith: record && record.id, copies };
}

module.exports = {
  readPhotoRemoval,
  removeProfileIdentity,
  removalUnfinished,
};
