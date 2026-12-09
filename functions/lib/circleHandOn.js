/**
 * Leaving a Circle, and telling whoever it passed to.
 *
 * `leaveGoalSpace` (goalSpaceMembership.js) hands a live Circle on when its
 * owner leaves, in the leave's own transaction. This is the one way the
 * product leaves a Circle: the leave callable, the account-deletion scan
 * (accountDeletionSocial.js) and the journeys cleanup (goalSpaceCleanup.js)
 * all call it, so whichever way an owner goes, the Circle passes on and its
 * new owner hears about it.
 *
 * The notice goes through `createNotification`, the one writer of the tray,
 * so the heir's Circles switch, the block check and the deletion freeze all
 * hold. It comes from the Circle, not a person (`CIRCLE_SENDER`, anonymous,
 * as the league's result and a meet-up's reminder are): the owner who left
 * may be an account being deleted, and the row names nobody. No
 * notification carries a Circle's name, so it does not either; the row
 * opens Together, where the Circle shows its owner. It stays in the tray
 * and does not push: taking a Circle on asks nothing of anyone right away.
 *
 * One row per Circle per heir (a fixed id), so a Circle that comes back to
 * the same person a second time refreshes the one row. The leave is
 * idempotent and a repeated one returns no heir, so a retry tells nobody
 * twice. Best effort: the Circle has passed on whether or not the notice
 * is written, and a failure is logged.
 */

const { FieldValue } = require("firebase-admin/firestore");
const { leaveGoalSpace } = require("./goalSpaceMembership");
const { createNotification } = require("./socialFanout");

/** Who the notice is from: the Circle, not a person. */
const CIRCLE_SENDER = "tropos-circles";

/** The notice's type, under the Circles switch (notificationPreferences). */
const CIRCLE_HANDED_ON_TYPE = "circle_handed_on";

/** What the heir reads: no Circle's name and nobody's words. */
const CIRCLE_HANDED_ON_MESSAGE =
  "Your circle’s owner left, so you look after it now";

async function tellHeir({ firestore, spaceId, heirUid, serverTimestamp }) {
  return createNotification({
    firestore,
    fromUid: CIRCLE_SENDER,
    toUid: heirUid,
    anonymous: true,
    notificationId: `${CIRCLE_HANDED_ON_TYPE}_${spaceId}`,
    data: { type: CIRCLE_HANDED_ON_TYPE, message: CIRCLE_HANDED_ON_MESSAGE },
    serverTimestamp,
  });
}

/**
 * Leave a Circle (`leaveGoalSpace`), then tell the member it passed to, if
 * it passed to anyone. Returns what the leave returned: { heirUid }.
 */
async function leaveCircle({
  firestore,
  uid,
  spaceId,
  serverTimestamp = FieldValue.serverTimestamp,
  logger = console,
}) {
  const result = await leaveGoalSpace({ firestore, uid, spaceId });
  if (result.heirUid) {
    try {
      await tellHeir({
        firestore,
        spaceId,
        heirUid: result.heirUid,
        serverTimestamp,
      });
    } catch (err) {
      logger.warn("circleHandOn.notification_failed", {
        spaceId,
        message: err && err.message,
      });
    }
  }
  return result;
}

module.exports = {
  CIRCLE_SENDER,
  CIRCLE_HANDED_ON_TYPE,
  CIRCLE_HANDED_ON_MESSAGE,
  leaveCircle,
};
