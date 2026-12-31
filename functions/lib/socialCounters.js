/**
 * A post in the feed: its props and its comments, for the callables in
 * index.js. What happens to them is in postEngagement.js; here is where a
 * feed post keeps them, who may reach it, and the latest givers it names.
 *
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

const postEngagement = require("./postEngagement");
const {
  assertCanInteractWithActivity, notAccessible,
} = require("./activityAccess");
const { publicPhotoUrl } = require("./publicPhotoUrl");
const { carriedName } = require("./identityResync");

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

/** A post in the feed, for postEngagement.js, which says what each part is
 *  for. Its ids are `[activityId]`. */
const FEED_POST = {
  where: (firestore, activityId) => ({
    post: firestore.collection("activities").doc(activityId),
    props: firestore.collection("kudos").doc(activityId).collection("users"),
    comments: firestore
      .collection("comments")
      .doc(activityId)
      .collection("items"),
  }),
  propsCount: "kudosCount",
  unavailable: notAccessible,

  /* The activity's own visibility (public, the author, or a follower they
     accepted), so a former follower or a stranger cannot give props to a
     post they can no longer see, or tell its author. */
  admit: ({ txn, firestore, uid, post }, reads) =>
    Promise.all([
      assertCanInteractWithActivity({
        tx: txn,
        firestore,
        activityRef: post,
        uid,
      }),
      ...reads(),
    ]),

  /* The same visibility: a former follower may not come back to take a
     comment, and one off the count, from a post they can no longer see. */
  async admitRemoval({ txn, firestore, uid, post }, check) {
    const activity = await assertCanInteractWithActivity({
      tx: txn,
      firestore,
      activityRef: post,
      uid,
      // Taking down your own comment remains possible after blocking.
      allowBlockedRemoval: true,
    });
    await check(activity);
  },

  async recentGivers({ txn, firestore, uid, props }) {
    const giver = await propsGiver(txn, firestore, uid);
    return async (activity, give) => {
      const givers = storedGivers(activity);
      const others = givers.filter((g) => g.uid !== uid);
      if (give) {
        return giversFields([giver, ...others].slice(0, RECENT_PROPS_MAX));
      }
      let kept = others;
      /* Taking props back from a post that named you: the next newest
         giver takes the place, so the names still match the count. */
      const remaining = Math.max(0, (Number(activity.kudosCount) || 0) - 1);
      if (
        kept.length < givers.length &&
        kept.length < Math.min(remaining, RECENT_PROPS_MAX)
      ) {
        const newest = await txn.get(
          props.orderBy("createdAt", "desc").limit(RECENT_PROPS_MAX + 1)
        );
        const named = new Set(kept.map((g) => g.uid));
        for (const doc of newest.docs) {
          if (kept.length >= RECENT_PROPS_MAX) break;
          if (doc.id === uid || named.has(doc.id)) continue;
          kept = [...kept, await propsGiver(txn, firestore, doc.id)];
          named.add(doc.id);
        }
      }
      return kept.map((g) => g.uid).join() !== givers.map((g) => g.uid).join()
        ? giversFields(kept)
        : {};
    };
  },
};

/**
 * Gives an activity props, or takes them back.
 *
 * Args:
 *   - firestore: admin.firestore() handle
 *   - uid:       authenticated caller's uid
 *   - activityId: target activity
 *   - increment(n): factory for Firestore increment sentinel
 *                  (admin.firestore.FieldValue.increment in prod)
 *   - serverTimestamp(): factory for serverTimestamp sentinel
 *                  (admin.firestore.FieldValue.serverTimestamp in prod)
 *   - refuseAdd: a restricted account may take props back but not give them
 *   - giveOnly:  props already there stay. Without it the call turns them
 *                the other way, which no build of the app asks for since
 *                31 December 2026
 *
 * Returns: { kudosed, alreadyGiven?, activityAuthorId }, which the callable
 *   hands to the app.
 */
async function toggleKudos({
  firestore,
  uid,
  activityId,
  increment,
  serverTimestamp,
  refuseAdd = false,
  giveOnly = false,
}) {
  if (!firestore || !uid || !activityId) {
    throw new Error("toggleKudos: firestore, uid, activityId required");
  }
  const { given, authorId, ...rest } = await postEngagement.setProps(
    FEED_POST,
    [activityId],
    {
      firestore,
      uid,
      wanted: giveOnly ? true : undefined,
      refuseAdd,
      increment,
      serverTimestamp,
    }
  );
  return { kudosed: given, ...rest, activityAuthorId: authorId };
}

/**
 * Adds a comment to an activity, or a reply to one (`parentCommentId`).
 *
 * Returns: { commentId, alreadyPosted?, activityAuthorId }. The caller (the
 * CF wrapper in index.js) translates throw → HttpsError.
 */
async function addComment({ activityId, ...request }) {
  if (!request.firestore || !request.uid || !activityId) {
    throw new Error("addComment: firestore, uid, activityId required");
  }
  const { authorId, ...rest } = await postEngagement.addComment(
    FEED_POST,
    [activityId],
    request
  );
  return { ...rest, activityAuthorId: authorId };
}

/** Takes a comment off an activity. */
async function deleteComment({ activityId, ...request }) {
  if (
    !request.firestore ||
    !request.uid ||
    !activityId ||
    !request.commentId
  ) {
    throw new Error(
      "deleteComment: firestore, uid, activityId, commentId required"
    );
  }
  await postEngagement.deleteComment(FEED_POST, [activityId], request);
}

module.exports = {
  RECENT_PROPS_MAX,
  toggleKudos,
  addComment,
  deleteComment,
};
