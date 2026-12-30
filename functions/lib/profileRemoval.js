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
const { resyncAuthorIdentity } = require("./identityResync");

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

/**
 * @returns {Promise<{ removed: boolean, finished: boolean, copies?: object }>}
 *   `removed` is false when there is no such profile, or the account is being
 *   deleted, which takes both away with everything else. `finished` is false
 *   when some of what they wrote still has the old name or photo.
 */
async function removeProfileIdentity({
  firestore,
  uid,
  getBucket,
  deleteField,
  now = Date.now(),
  timeLimitMs = TIME_LIMIT_MS,
}) {
  const accountRef = firestore.doc(`users/${uid}`);
  const publicRef = firestore.doc(`users/${uid}/public/profile`);
  const removed = await firestore.runTransaction(async (tx) => {
    const [live, account, profile] = await Promise.all([
      transactionAccountsLive({ firestore, tx, uids: [uid] }),
      tx.get(accountRef),
      tx.get(publicRef),
    ]);
    if (!live || (!account.exists && !profile.exists)) return false;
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
    tx.set(unfinishedRef(firestore, uid), { startedAt: new Date(now) });
    return true;
  });
  if (!removed) return { removed: false, finished: true };
  await getBucket().deleteFiles({ prefix: `profile-photos/${uid}/` });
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
  return { removed: true, finished, copies };
}

module.exports = { removeProfileIdentity, removalUnfinished };
