/**
 * 2026-05-26 audit PR 2 — counter mutations via Cloud Functions.
 *
 * Closes findings #2 (activity counters forgeable) + #5 (legacy crew
 * memberCount forgeable). Pre-PR-2, Firestore rules used
 * `affectedKeys().hasOnly([...])` which restricts WHICH fields
 * change but NOT the values. Any authed user could write
 * `{ kudosCount: 999999 }` directly.
 *
 * Post-PR-2:
 *   - `kudosCount` / `commentCount` / `memberCount` are denied
 *     from direct client writes at the rules layer.
 *   - These helpers run server-side (via the callable CFs in
 *     `index.js`) and mutate counters atomically via Firestore
 *     transactions tied to the underlying kudos / comment / member
 *     doc existence.
 *
 * Atomicity invariant pinned by tests: counter delta + member doc
 * existence are flipped in the SAME transaction. A double-tap
 * race can't double-count (the txn re-runs on contention).
 *
 * Logger + admin handles are injected so unit tests can drive the
 * helpers with stubs (mirrors the `checkoutTrial.js` /
 * `subscriptionReconciliation.js` pattern from prior PRs).
 */

const { createHash } = require("node:crypto");
const { isBlockedBetweenInTransaction } = require("./blockGuard");
const {
  assertCanInteractWithActivity, notAccessible,
} = require("./activityAccess");
const { pendingReportsOf } = require("./reportedWords");
const { refusedAddError } = require("./restriction");
const { publicPhotoUrl, profilePhotoUrl } = require("./publicPhotoUrl");
const { carriedName } = require("./identityResync");
const { MAX_DISPLAY_NAME_LENGTH } = require("../profileSanitizer");
const { MAX_COMMENT_LENGTH } = require("./commentLimit");

/** The givers a post names under its props (Mob2: "Ann and 4 others"),
 *  newest first. Pinned to the app's `RECENT_PROPS_MAX` by
 *  src/lib/__tests__/propsGivers.cross.test.ts. */
const RECENT_PROPS_MAX = 3;

/**
 * One giver as a post names them: their public name and photo, copied as
 * every social write copies its author's (identityResync carries a new
 * one to these, as it does to comments), and never a name the word filter
 * refuses. Read inside the toggle's transaction.
 */
async function propsGiver(txn, firestore, uid) {
  const profile = await txn.get(
    firestore.collection("users").doc(uid).collection("public").doc("profile")
  );
  const data = (profile.exists && profile.data()) || {};
  const name = carriedName(data.displayName) || "Athlete";
  const photo = publicPhotoUrl(data.photoURL);
  return { uid, name, ...(photo ? { photoURL: photo } : {}) };
}

/** The givers a post already names, as stored; nothing malformed. */
function storedGivers(activity) {
  const list = Array.isArray(activity && activity.recentPropsBy)
    ? activity.recentPropsBy
    : [];
  return list.filter(
    (g) => g && typeof g.uid === "string" && typeof g.name === "string"
  );
}

/** The fields that name a post's givers: the list the card draws and its
 *  uids, which identityResync finds a giver's copies by. */
function giversFields(givers) {
  return {
    recentPropsBy: givers,
    recentPropsByUids: givers.map((g) => g.uid),
  };
}

/**
 * Toggle kudos: if the kudos sub-doc exists for {uid} on
 * {activityId}, delete it + decrement the activity's kudosCount.
 * Otherwise create it + increment. Returns the new state.
 *
 * Args:
 *   - firestore: admin.firestore() handle
 *   - uid:       authenticated caller's uid
 *   - activityId: target activity
 *   - increment(n): factory for Firestore increment sentinel
 *                  (admin.firestore.FieldValue.increment in prod)
 *   - serverTimestamp(): factory for serverTimestamp sentinel
 *                  (admin.firestore.FieldValue.serverTimestamp in prod)
 *
 * Returns: { kudosed: boolean } — true if the call just added kudos,
 *   false if it removed them. Idempotent under re-tap (the next call
 *   will flip back).
 */
async function toggleKudos({
  firestore,
  uid,
  activityId,
  increment,
  serverTimestamp,
  // A restricted account may take props back but not give them (S4e).
  refuseAdd = false,
  giveOnly = false,
}) {
  if (!firestore || !uid || !activityId) {
    throw new Error("toggleKudos: firestore, uid, activityId required");
  }
  const activityRef = firestore.collection("activities").doc(activityId);
  const kudosRef = firestore
    .collection("kudos")
    .doc(activityId)
    .collection("users")
    .doc(uid);

  return firestore.runTransaction(async (txn) => {
    // Enforce the parent activity's visibility (public / owner / accepted
    // follower) INSIDE the txn — a former follower or stranger must not kudos
    // content they can no longer view. Also covers the non-existent-activity
    // integrity case (throws activity-not-accessible).
    const activity = await assertCanInteractWithActivity({
      tx: txn,
      firestore,
      activityRef,
      uid,
    });

    const kudosSnap = await txn.get(kudosRef);
    const givers = storedGivers(activity);
    if (kudosSnap.exists) {
      // A retry after a lost acknowledgement must never undo the original
      // props or increment the count again. Keep legacy toggle callers intact.
      if (giveOnly) {
        return { kudosed: true, alreadyGiven: true, activityAuthorId: activity.authorId };
      }
      let kept = givers.filter((g) => g.uid !== uid);
      /* Taking props back from a post that named you: the next newest
         giver takes the place, so the names still match the count. */
      const remaining = Math.max(0, (Number(activity.kudosCount) || 0) - 1);
      if (kept.length < givers.length && kept.length < Math.min(remaining, RECENT_PROPS_MAX)) {
        const newest = await txn.get(
          firestore
            .collection("kudos")
            .doc(activityId)
            .collection("users")
            .orderBy("createdAt", "desc")
            .limit(RECENT_PROPS_MAX + 1)
        );
        const named = new Set(kept.map((g) => g.uid));
        for (const doc of newest.docs) {
          if (kept.length >= RECENT_PROPS_MAX) break;
          if (doc.id === uid || named.has(doc.id)) continue;
          kept = [...kept, await propsGiver(txn, firestore, doc.id)];
          named.add(doc.id);
        }
      }
      txn.delete(kudosRef);
      txn.update(activityRef, {
        kudosCount: increment(-1),
        ...(kept.map((g) => g.uid).join() !== givers.map((g) => g.uid).join()
          ? giversFields(kept)
          : {}),
      });
      return { kudosed: false, activityAuthorId: activity.authorId };
    }
    if (refuseAdd) throw refusedAddError();
    const giver = await propsGiver(txn, firestore, uid);
    txn.set(kudosRef, { createdAt: serverTimestamp() });
    txn.update(activityRef, {
      kudosCount: increment(1),
      ...giversFields(
        [giver, ...givers.filter((g) => g.uid !== uid)].slice(
          0,
          RECENT_PROPS_MAX
        )
      ),
    });
    return { kudosed: true, activityAuthorId: activity.authorId };
  });
}

/**
 * Add a comment to an activity. Creates the comment sub-doc and
 * increments commentCount atomically.
 *
 * Args:
 *   - firestore, uid, activityId — as above
 *   - text:        comment body (1 to MAX_COMMENT_LENGTH chars, validated)
 *   - authorName:  denormalised display name on the comment doc
 *   - increment, serverTimestamp — sentinel factories
 *
 * The avatar on the comment is the commenter's public profile photo, read
 * in the transaction (profilePhotoUrl), never a URL the request names: the
 * profile's photo is one the photo screen checked.
 *
 * Returns: { commentId } — the generated comment doc id.
 *
 * Validation:
 *   - text trimmed length 1..MAX_COMMENT_LENGTH (lib/commentLimit.js)
 *   - authorName length 1..MAX_DISPLAY_NAME_LENGTH
 *
 * Caller (the CF wrapper in index.js) translates throw → HttpsError.
 */
async function addComment({
  firestore,
  uid,
  activityId,
  text,
  authorName,
  clientId,
  parentCommentId,
  increment,
  serverTimestamp,
}) {
  if (!firestore || !uid || !activityId) {
    throw new Error("addComment: firestore, uid, activityId required");
  }
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (trimmed.length < 1 || trimmed.length > MAX_COMMENT_LENGTH) {
    throw new Error(`addComment: text must be 1-${MAX_COMMENT_LENGTH} chars`);
  }
  const name =
    typeof authorName === "string" && authorName.trim().length > 0
      ? authorName.trim().slice(0, MAX_DISPLAY_NAME_LENGTH)
      : "Athlete";

  const activityRef = firestore.collection("activities").doc(activityId);
  const commentsRef = firestore
    .collection("comments")
    .doc(activityId)
    .collection("items");

  if (clientId !== undefined && (typeof clientId !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(clientId))) throw new Error("Invalid comment request.");
  if (parentCommentId !== undefined && (typeof parentCommentId !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(parentCommentId))) throw notAccessible();
  // An opaque retry key cannot claim another author's id. Older clients
  // continue to get server-generated ids. Only the first write counts.
  const commentRef = clientId
    ? commentsRef.doc(createHash("sha256").update(JSON.stringify([activityId, uid, clientId])).digest("hex"))
    : commentsRef.doc();

  return firestore.runTransaction(async (txn) => {
    // Same visibility gate as kudos — a stranger/former-follower must not be
    // able to comment on (and notify the author of) content they can't view.
    const activity = await assertCanInteractWithActivity({
      tx: txn,
      firestore,
      activityRef,
      uid,
    });
    const activityAuthorId = activity.authorId;
    if (clientId) {
      const previous = await txn.get(commentRef);
      if (previous.exists) {
        const old = previous.data();
        if (old.authorId !== uid || old.text !== trimmed || old.parentCommentId !== parentCommentId) throw notAccessible();
        return { commentId: commentRef.id, activityAuthorId, alreadyPosted: true };
      }
    }
    if (parentCommentId) {
      const parent = await txn.get(commentsRef.doc(parentCommentId));
      const writer = parent.exists && parent.data().authorId;
      if (!writer || await isBlockedBetweenInTransaction(txn, firestore, writer, uid)) throw notAccessible();
    }
    const data = {
      ...(parentCommentId ? { parentCommentId } : {}),
      authorId: uid,
      authorName: name,
      text: trimmed,
      createdAt: serverTimestamp(),
    };
    const photo = await profilePhotoUrl(txn, firestore, uid);
    if (photo) data.authorPhotoURL = photo;
    txn.set(commentRef, data);
    txn.update(activityRef, { commentCount: increment(1) });
    return { commentId: commentRef.id, activityAuthorId };
  });
}

/**
 * Delete a comment: its own author may, and so may the author of the post it
 * is on, who has to be able to take a comment off their own post. Atomically
 * removes the doc and decrements commentCount. A comment waiting on a report
 * leaves its words with the report (reportedWords.js).
 */
async function deleteComment({
  firestore,
  uid,
  activityId,
  commentId,
  increment,
}) {
  if (!firestore || !uid || !activityId || !commentId) {
    throw new Error(
      "deleteComment: firestore, uid, activityId, commentId required",
    );
  }
  const activityRef = firestore.collection("activities").doc(activityId);
  const commentRef = firestore
    .collection("comments")
    .doc(activityId)
    .collection("items")
    .doc(commentId);

  await firestore.runTransaction(async (txn) => {
    // deleteComment is also an interaction with the parent. A former follower
    // otherwise keeps a callable path to delete their old comment (and
    // decrement the counter) on an activity they can no longer see. Gate on
    // parent access FIRST — all reads before any write.
    const activity = await assertCanInteractWithActivity({
      tx: txn,
      firestore,
      activityRef,
      uid,
      // Taking down your own comment remains possible after blocking.
      allowBlockedRemoval: true,
    });

    const commentSnap = await txn.get(commentRef);
    if (!commentSnap.exists) {
      throw new Error(`deleteComment: comment ${commentId} not found`);
    }
    const data = commentSnap.data();
    if (!data || (data.authorId !== uid && activity.authorId !== uid)) {
      throw new Error("deleteComment: not authorized");
    }
    const reports = await pendingReportsOf({
      firestore,
      tx: txn,
      targetType: "comment",
      targetId: `${activityId}:${commentId}`,
    });
    reports.keep(data.text);
    txn.delete(commentRef);
    txn.update(activityRef, { commentCount: increment(-1) });
  });
}

module.exports = {
  RECENT_PROPS_MAX,
  toggleKudos,
  addComment,
  deleteComment,
};
