"use strict";
/**
 * Unfollowing someone takes their sessions out of your Following feed.
 *
 * The feed is stored rows (feedIndex.js), kept 180 days, and an unfollow
 * deleted only the two follow records: nothing new arrived, but everything
 * already routed stayed, and refreshing did not help. This is
 * followBackfill.js the other way round, run when the follow is removed by
 * either of the two people.
 *
 * Each page is one transaction that reads the follow first, so following
 * again part way through stops it, and a late or repeated delivery of an
 * old unfollow removes nothing from someone who follows now. The rows only
 * route: the sessions themselves are untouched.
 */

const PAGE_SIZE = 200;

/**
 * Deletes `authorUid`'s rows from `followerUid`'s feed. Returns
 * `{ removed }`.
 */
async function removeUnfollowedPosts({ firestore, followerUid, authorUid }) {
  if (!firestore || !followerUid || !authorUid) return { removed: 0 };
  const follow = firestore.doc(`following/${followerUid}/users/${authorUid}`);
  const rows = firestore
    .collection(`feeds/${followerUid}/items`)
    .where("authorId", "==", authorUid)
    .limit(PAGE_SIZE);
  let removed = 0;
  for (;;) {
    const page = await firestore.runTransaction(async (tx) => {
      if ((await tx.get(follow)).exists) return 0;
      const found = await tx.get(rows);
      found.docs.forEach((row) => tx.delete(row.ref));
      return found.docs.length;
    });
    removed += page;
    if (page < PAGE_SIZE) return { removed };
  }
}

module.exports = { PAGE_SIZE, removeUnfollowedPosts };
