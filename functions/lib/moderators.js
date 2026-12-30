"use strict";

/**
 * Who the moderators are, and what nobody may do to the owner.
 *
 * The owner adds and removes moderators on the moderation page, and it works
 * at once: the record is `users/{uid}/_engine/moderator` = `{ role, addedBy,
 * addedAt }`, which adminAuth.js reads on every moderation call. Written here
 * and nowhere else.
 *
 *   - It lives in the account's own server-only records, so deleting the
 *     account takes the role with it.
 *   - Restricting the account ends the role in the same transaction, so only
 *     the owner may restrict a moderator: anyone else doing it would be
 *     changing who the moderators are.
 *   - The owner is asked "Make Priya Shah a moderator?" before anything is
 *     saved, so finding an account and adding it are two steps, and the
 *     second checks everything again.
 *   - An account is shown as its public name and photo and nothing else.
 */

const functions = require("firebase-functions/v1");
const {
  MODERATOR,
  isAdminUid,
  isModeratorRecord,
  moderatorRef,
} = require("../adminAuth");
const { transactionAccountsLive } = require("./deletionTransactionGuard");
const { publicPhotoUrl } = require("./publicPhotoUrl");
const { readWho } = require("./accountLookup");
const { millisOf } = require("./socialPush");

/** What the owner reads when an account cannot be added. */
const REFUSALS = Object.freeze({
  unreadable: ["invalid-argument", "Enter an email address or a profile link."],
  "no-email": ["not-found", "No account uses that email address."],
  "no-profile": ["not-found", "That link doesn’t open anyone’s profile."],
  gone: ["not-found", "That account isn’t here any more."],
  owner: [
    "failed-precondition",
    "That’s the owner’s account, which can already do everything here.",
  ],
  deleting: ["failed-precondition", "That account is being deleted."],
  restricted: [
    "failed-precondition",
    "That account is restricted. Lift the restriction first.",
  ],
  unverified: [
    "failed-precondition",
    "Their email address isn’t verified yet. Ask them to verify it, then try again.",
  ],
  already: ["failed-precondition", "They’re already a moderator."],
});

const refusal = (reason) => new functions.https.HttpsError(...REFUSALS[reason]);

/** The sign-in record of who was meant. `missing` is why there is none. */
async function findUser(auth, who, missing) {
  try {
    return await (who.email
      ? auth.getUserByEmail(who.email)
      : auth.getUser(who.uid));
  } catch (err) {
    const { code } = err || {};
    if (
      code === "auth/user-not-found" ||
      code === "auth/invalid-email" ||
      code === "auth/invalid-uid"
    )
      throw refusal(missing);
    throw err;
  }
}

/** The name and photo other people see. */
function publicIdentity(uid, snap) {
  const { displayName, photoURL } = (snap.exists && snap.data()) || {};
  return {
    uid,
    displayName:
      typeof displayName === "string" && displayName.trim()
        ? displayName
        : null,
    photoURL: publicPhotoUrl(photoURL) || null,
  };
}

const profileRef = (firestore, uid) =>
  firestore.doc(`users/${uid}/public/profile`);

/** Reads whether this account may be a moderator, and refuses when it may
 *  not. Answers who it is, and its record when it is one already. */
async function readCandidate({ firestore, tx, user, missing }) {
  const { uid } = user;
  if (isAdminUid(uid)) throw refusal("owner");
  const [live, account, restriction, record, profile] = await Promise.all([
    transactionAccountsLive({ firestore, tx, uids: [uid] }),
    tx.get(firestore.doc(`users/${uid}`)),
    tx.get(firestore.doc(`globalRestrictedUids/${uid}`)),
    tx.get(moderatorRef(firestore, uid)),
    tx.get(profileRef(firestore, uid)),
  ]);
  if (!live) throw refusal("deleting");
  if (!account.exists) throw refusal(missing);
  if (restriction.exists) throw refusal("restricted");
  if (user.emailVerified !== true) throw refusal("unverified");
  return {
    person: publicIdentity(uid, profile),
    record: isModeratorRecord(record) ? record.data() : null,
  };
}

/** Whose email address or profile link this is, for the owner to confirm.
 *  Saves nothing. */
async function findModerator({ firestore, auth, who: typed }) {
  const who = readWho(typed);
  if (!who) throw refusal("unreadable");
  const missing = who.email ? "no-email" : "no-profile";
  const user = await findUser(auth, who, missing);
  const { person, record } = await firestore.runTransaction(
    (tx) => readCandidate({ firestore, tx, user, missing }),
    { readOnly: true }
  );
  if (record) throw refusal("already");
  return person;
}

/** Makes the account a moderator, and answers its row of the list. Asked
 *  again, it changes nothing: who added them, and when, stay as they were. */
async function addModerator({ firestore, auth, uid, ownerUid, now }) {
  const missing = "gone";
  const user = await findUser(auth, { uid }, missing);
  return firestore.runTransaction(async (tx) => {
    const { person, record } = await readCandidate({
      firestore,
      tx,
      user,
      missing,
    });
    if (record) return { ...person, addedAt: millisOf(record.addedAt) };
    tx.set(moderatorRef(firestore, uid), {
      role: MODERATOR,
      addedBy: ownerUid,
      addedAt: new Date(now),
    });
    return { ...person, addedAt: now };
  });
}

/** Ends the role, whatever has become of the account. */
async function removeModerator({ firestore, uid }) {
  await moderatorRef(firestore, uid).delete();
}

/** Every moderator, the newest first. `role` has a collection-group index
 *  (firestore.indexes.json), so the other records in `_engine` are not
 *  read. */
async function listModerators({ firestore }) {
  const snap = await firestore
    .collectionGroup("_engine")
    .where("role", "==", MODERATOR)
    .get();
  const rows = await Promise.all(
    snap.docs.map(async (doc) => {
      const uid = doc.ref.parent.parent.id;
      return {
        ...publicIdentity(uid, await profileRef(firestore, uid).get()),
        addedAt: millisOf(doc.data().addedAt),
      };
    })
  );
  return rows.sort((a, b) => b.addedAt - a.addedAt);
}

/** The owner answers to nobody here: the account cannot be restricted, and
 *  what it shares comes down only by the owner's own hand, whoever asks. */
function assertNotOwners(uid) {
  if (isAdminUid(uid))
    throw new functions.https.HttpsError(
      "failed-precondition",
      "That’s the owner’s account. It can’t be restricted, and only the owner can take down what’s on it."
    );
}

/**
 * Reads, before a transaction's writes, whether `byUid` may restrict the
 * account, and returns the write that ends its role as a moderator.
 */
async function readRestrictable({ firestore, tx, uid, byUid }) {
  assertNotOwners(uid);
  const ref = moderatorRef(firestore, uid);
  if (!isModeratorRecord(await tx.get(ref))) return () => {};
  if (!isAdminUid(byUid))
    throw new functions.https.HttpsError(
      "permission-denied",
      "Only the owner can restrict this account."
    );
  return () => tx.delete(ref);
}

module.exports = {
  addModerator,
  assertNotOwners,
  findModerator,
  listModerators,
  readRestrictable,
  removeModerator,
};
