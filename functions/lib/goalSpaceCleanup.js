/**
 * GOALS-CORE-01 — account-deletion cleanup for Goal Spaces.
 *
 * The membership module's own header defers this ("goalSpaces
 * membership/event cleanup is a separate server concern") — without it,
 * deleting an account leaves three artefacts behind:
 *   - the member doc under every circle they were in (ghost member row,
 *     and the seat stays consumed because memberCount never decrements);
 *   - their authored events (frozen displayName snapshots);
 *   - an active circle whose owner no longer exists, which passes on to
 *     the member who joined earliest (or ends with nobody to take it).
 *
 * `cleanupGoalSpacesForUser` runs inside the deletion executor BEFORE
 * the users/{uid}/* subcollection sweep (the sweep deletes journeys —
 * the membership index this cleanup enumerates from), and after the
 * cross-user scan (accountDeletionSocial.js), which leaves each Circle by
 * the same path, so a Circle the scan already left is a no-op here:
 *   1. per membership (journey doc id == spaceId):
 *      a. delete the user's authored events in that space
 *      b. leaveCircle — the SAME leave the live product uses: member
 *         doc + journey deleted, memberCount decremented, and when the
 *         departing user is the owner the Circle passes to the member
 *         who joined earliest and can take it on, who is told
 *         (circleHandOn.js); with nobody to take it, it ends.
 *      c. the meet-ups they planned, their uid on every other's
 *         `going`, and every meet-up of a Circle their leaving ended.
 *   2. per-space failures are logged and skipped — one bad space must
 *      never wedge an account deletion; leftover journey docs are
 *      caught by the executor's normal subcollection sweep right after.
 *
 * No invite cleanup needed in this model: the invite code lives ON the
 * space doc (rotated by recreating), there is no separate invites
 * collection.
 */

const { GoalSpaceError } = require("./goalSpaceMembership");
const { leaveCircle } = require("./circleHandOn");
const { afterMemberLeft } = require("./circleMeetups");

async function cleanupGoalSpacesForUser({ firestore, uid, logger = console }) {
  const journeysSnap = await firestore
    .collection("users")
    .doc(uid)
    .collection("journeys")
    .get();

  for (const journeyDoc of journeysSnap.docs) {
    const spaceId = journeyDoc.id;
    try {
      // 1a. Authored events — subcollection where-query (no
      // collection-group index needed; event docs carry `uid`).
      const eventsSnap = await firestore
        .collection("goalSpaces")
        .doc(spaceId)
        .collection("events")
        .where("uid", "==", uid)
        .get();
      for (const eventDoc of eventsSnap.docs) {
        await eventDoc.ref.delete();
      }
      // 1a-ii. Backs the user gave OTHERS (SOCIAL-FOCUS-01): their uid
      // sits in other members' check-in supporterIds arrays — the one
      // cross-user uid embedding in goalSpace event docs. Sweep it so
      // a deleted account leaves no uid readable by remaining members.
      const backedSnap = await firestore
        .collection("goalSpaces")
        .doc(spaceId)
        .collection("events")
        .where("supporterIds", "array-contains", uid)
        .get();
      for (const backedDoc of backedSnap.docs) {
        await firestore.runTransaction(async (tx) => {
          const fresh = await tx.get(backedDoc.ref);
          if (!fresh.exists) return;
          const current = Array.isArray(fresh.data().supporterIds)
            ? fresh.data().supporterIds
            : [];
          if (!current.includes(uid)) return;
          tx.update(backedDoc.ref, {
            supporterIds: current.filter((s) => s !== uid),
          });
        });
      }
      // 1b. Leave — deletes member + journey, decrements memberCount,
      // and hands an owned Circle on (or ends it with nobody to take
      // it). Idempotent for a missing member doc.
      await leaveCircle({ firestore, uid, spaceId, logger });
      // 1c. Meet-ups (Run26 call 4): the ones they planned go, their uid
      // comes off every other's `going`, and if their leaving ended the
      // Circle, every meet-up in it goes.
      await afterMemberLeft({ firestore, spaceId, uid });
    } catch (err) {
      if (err instanceof GoalSpaceError && err.code === "not-found") {
        // The space itself is gone — just drop the stale journey
        // pointer so the index doesn't dangle.
        await journeyDoc.ref.delete();
      } else {
        logger.warn(
          `cleanupGoalSpacesForUser: space ${spaceId} cleanup failed`,
          err && err.message
        );
        throw err;
      }
    }
  }
}

module.exports = { cleanupGoalSpacesForUser };
