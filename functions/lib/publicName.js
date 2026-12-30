"use strict";

/**
 * A person's public name, published by the server once the word filter has
 * read it (App Review 1.2).
 *
 * The app wrote the name straight to `users/{uid}/public/profile`, where
 * search and every profile read it, and onPublicProfileWritten took a
 * refused one back afterwards. The name is the account's own private field
 * first (`users/{uid}.displayName`), so onUserNameWritten publishes it from
 * there: sign-up, setup and a rename in Settings all write that field, and a
 * name saved offline is published when the save arrives.
 *
 * A refused name is published to no one. The profile keeps the last good
 * one, or none, and the app has already said why (src/lib/displayName.ts).
 *
 * The private field is read inside the transaction, never taken from the
 * event, so an older delivery cannot put back a name a newer one replaced.
 */

const { displayNameRefusal } = require("./objectionableText");
const { transactionAccountsLive } = require("./deletionTransactionGuard");
const { MAX_DISPLAY_NAME_LENGTH } = require("../profileSanitizer");

/** The name as it is published: trimmed and held to the app's limit, or
 *  null for none. */
function publishableName(value) {
  if (typeof value !== "string") return null;
  return value.trim().slice(0, MAX_DISPLAY_NAME_LENGTH).trim() || null;
}

/**
 * Publish `uid`'s name. Answers "published", "same" (nothing to change),
 * "refused", or "gone" (no profile to publish to, or an account being
 * deleted).
 */
async function publishName({ firestore, uid }) {
  const userRef = firestore.collection("users").doc(uid);
  const publicRef = userRef.collection("public").doc("profile");
  return firestore.runTransaction(async (tx) => {
    const user = await tx.get(userRef);
    const shown = await tx.get(publicRef);
    if (!user.exists || !shown.exists) return "gone";
    const name = publishableName((user.data() || {}).displayName);
    const lower = name && name.toLowerCase();
    const stored = shown.data() || {};
    if (
      (stored.displayName || null) === name &&
      (stored.displayNameLower || null) === lower
    )
      return "same";
    if (displayNameRefusal(name)) return "refused";
    if (!(await transactionAccountsLive({ firestore, tx, uids: [uid] })))
      return "gone";
    tx.update(publicRef, { displayName: name, displayNameLower: lower });
    return "published";
  });
}

module.exports = { publishName, publishableName };
