"use strict";

/**
 * A feed post held from everyone but its author until the server has read
 * it (App Review 1.2).
 *
 * The app writes a post straight to `activities/{id}`. Written public, it
 * can be read the moment it lands, and the word filter (onActivityCreated)
 * reads it after: seconds later on a good day, as late as the end of an
 * outage on a bad one. So a post that asks for an audience is written
 * private with the audience it wants in `requestedVisibility`, and this
 * module gives it that audience once the filter has passed it.
 *
 * Private is what the rules already keep from everyone else, so a post the
 * server has not reached, a filter that fails and a trigger that never runs
 * all end the same way: nobody but the author sees it.
 *
 * The decision is made in one transaction against the post as it is now:
 *   - a post taken back meanwhile is left alone;
 *   - one the filter refuses, or one past the size limit, is flagged as a
 *     direct post is, and loses its request;
 *   - an account restricted or being deleted since publishes nothing;
 *   - an account kept out of discovery shares with its followers only;
 *   - a run's route is cut again by its author's privacy settings as they
 *     are now (lib/sharedRoute.js): the post may have waited in the phone's
 *     queue since before a zone was added.
 * It can run any number of times: the request is taken off with the answer,
 * so a second run finds nothing to decide.
 *
 * onActivityCreated settles each post as it lands. `sweepHeldPosts` finds
 * the ones it did not reach (its retries end after a day) and settles them,
 * so a post waits out an outage rather than staying private for good.
 */

const { flaggedActivityField } = require("./activityModeration");
const { transactionAccountsLive } = require("./deletionTransactionGuard");
const discoveryHidden = require("./discoveryHidden");
const {
  activityRouteChanges,
  readRoutePrivacy,
  sharesRoute,
} = require("./sharedRoute");

/** The audiences a post may ask for. firestore.rules takes the same two. */
const AUDIENCES = Object.freeze(["public", "followers"]);

/** Posts one sweep reads. The next one takes the rest. */
const SWEEP_PAGE = 300;

/** Tries at copying a swept post to its followers' feeds. The trigger is
 *  retried by the platform; a sweep finds each post once, so it tries again
 *  itself. */
const DELIVERY_TRIES = 3;

/** How long the trigger is left to settle a post before a sweep takes it. */
const SWEEP_AFTER_MS = 10 * 60 * 1000;

/** The audience a post is waiting for, or null when it waits for none. */
function heldAudience(data) {
  if (!data || data.visibility !== "private") return null;
  return AUDIENCES.includes(data.requestedVisibility)
    ? data.requestedVisibility
    : null;
}

/** Whether other people may read this post, so whether it fans out. */
function isShown(data) {
  return !!data && data.flagged !== true && AUDIENCES.includes(data.visibility);
}

/**
 * Settle the post at `ref`. Answers with what it did and the post as it
 * stands after, or null for a post that is gone:
 *   "none"       it was waiting for no audience
 *   "published"  it has the audience it asked for
 *   "flagged"    `field` tripped the filter; it stays private
 *   "withheld"   its author may not publish; it stays private
 */
async function settleHeldPost({ firestore, ref, deleteField, serverTimestamp }) {
  return firestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { outcome: "gone", data: null };
    const data = snap.data() || {};
    const audience = heldAudience(data);
    if (!audience) return { outcome: "none", data };

    const { authorId } = data;
    const authored = typeof authorId === "string" && authorId !== "";
    // Whatever else is decided: a post kept private now can be given its
    // audience back by a moderator later.
    const route =
      authored && sharesRoute(data)
        ? activityRouteChanges(
            data,
            await readRoutePrivacy({ firestore, tx, uid: authorId }),
            deleteField
          )
        : null;

    const settle = (outcome, changes, extra = {}) => {
      tx.update(ref, {
        ...route,
        ...changes,
        requestedVisibility: deleteField(),
      });
      const after = { ...data, ...route, ...changes };
      delete after.requestedVisibility;
      if (after.routeMapOff === true) delete after.routeMap;
      return { outcome, data: after, ...extra };
    };

    const field = flaggedActivityField(data);
    if (field)
      return settle(
        "flagged",
        {
          flagged: true,
          autoFlagged: true,
          flaggedField: field,
          flaggedAt: serverTimestamp(),
        },
        { field }
      );

    if (!authored) return settle("withheld", {});
    const restricted = await tx.get(
      firestore.collection("globalRestrictedUids").doc(authorId)
    );
    const live = await transactionAccountsLive({
      firestore,
      tx,
      uids: [authorId],
    });
    if (restricted.exists || !live) return settle("withheld", {});

    return settle(
      "published",
      audience === "public" && discoveryHidden.isDiscoveryHidden(authorId)
        ? { ...discoveryHidden.HIDE_UPDATE }
        : { visibility: audience }
    );
  });
}

async function deliverWithRetry(deliver, ref, data) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await deliver(ref, data);
    } catch (err) {
      if (attempt >= DELIVERY_TRIES) throw err;
    }
  }
}

/**
 * Settle the posts still waiting `SWEEP_AFTER_MS` after they were made, a
 * page of them, and hand each published one to `deliver`, which copies it
 * to followers' feeds. One post that fails is logged and left for the next
 * sweep; it stays private, and the rest go on.
 */
async function sweepHeldPosts({
  firestore,
  now,
  deliver,
  deleteField,
  serverTimestamp,
  logger = console,
}) {
  const summary = { published: 0, flagged: 0, withheld: 0, failed: 0 };
  const waiting = await firestore
    .collection("activities")
    .where("requestedVisibility", "in", [...AUDIENCES])
    .limit(SWEEP_PAGE)
    .get();
  for (const doc of waiting.docs) {
    const { createdAt } = doc.data() || {};
    const at = createdAt && createdAt.toMillis ? createdAt.toMillis() : 0;
    if (now - at < SWEEP_AFTER_MS) continue;
    try {
      const { outcome, data } = await settleHeldPost({
        firestore,
        ref: doc.ref,
        deleteField,
        serverTimestamp,
      });
      if (outcome in summary) summary[outcome] += 1;
      if (outcome === "published")
        await deliverWithRetry(deliver, doc.ref, data);
    } catch (err) {
      summary.failed += 1;
      logger.error("sweepHeldPosts.post_failed", {
        activityId: doc.id,
        message: err && err.message,
      });
    }
  }
  return summary;
}

module.exports = {
  AUDIENCES,
  DELIVERY_TRIES,
  SWEEP_AFTER_MS,
  SWEEP_PAGE,
  heldAudience,
  isShown,
  settleHeldPost,
  sweepHeldPosts,
};
