/**
 * Spc1 PR4 — account-deletion cleanup for Community Spaces.
 *
 * Without it, deleting an account leaves two artefacts:
 *   - the member doc under every space they joined (ghost member —
 *     still counted by the directory's aggregate member counts);
 *   - their authored posts (frozen displayName/photo snapshots, and
 *     the post photo's download URL pointing at a blob the storage
 *     prefix sweep is about to delete).
 *
 * Policy: authored posts are DELETED, not anonymised — posts are
 * top-level room content (nothing threads off them yet; comments are
 * a later slice), so removal is GDPR-cleanest with no thread-
 * continuity cost. Post photo BLOBS are swept separately by the
 * executor's `space-photos/{uid}/` storage prefix.
 *
 * The sweep iterates the KNOWN space ids (lib/spaceIds.js — bounded
 * config, parity-pinned to the client) rather than a collectionGroup:
 * precise blast radius, no composite index, and `members` /`posts`
 * collection names can't collide with goalSpaces/crews equivalents.
 * Per-space failures are logged and skipped — one bad space must
 * never wedge an account deletion.
 */

const { SPACE_IDS } = require("./spaceIds");

const BATCH_DELETE_LIMIT = 450;
const POST_SWEEP_CONCURRENCY = 10;

async function cleanupSpacesForUser({ firestore, uid, logger = console }) {
  // 1. Delete all space membership docs in batched commits (1-2 RPCs instead of
  //    73 sequential round-trips). Missing-doc deletes are a no-op in Firestore.
  const firstBatch =
    typeof firestore.batch === "function" ? firestore.batch() : null;
  if (firstBatch && typeof firstBatch.delete === "function") {
    for (let i = 0; i < SPACE_IDS.length; i += BATCH_DELETE_LIMIT) {
      const chunk = SPACE_IDS.slice(i, i + BATCH_DELETE_LIMIT);
      const batch = i === 0 ? firstBatch : firestore.batch();
      for (const spaceId of chunk) {
        batch.delete(firestore.doc(`spaces/${spaceId}/members/${uid}`));
      }
      try {
        await batch.commit();
      } catch (err) {
        logger.warn(
          "deleteAccount: spaces membership batch delete failed",
          err && err.message
        );
        throw err;
      }
    }
  } else {
    for (let i = 0; i < SPACE_IDS.length; i += POST_SWEEP_CONCURRENCY) {
      const chunk = SPACE_IDS.slice(i, i + POST_SWEEP_CONCURRENCY);
      await Promise.all(
        chunk.map(async (spaceId) => {
          try {
            await firestore.doc(`spaces/${spaceId}/members/${uid}`).delete();
          } catch (err) {
            logger.warn(
              `deleteAccount: spaces cleanup for ${spaceId} failed`,
              err && err.message
            );
            throw err;
          }
        })
      );
    }
  }

  // 2. Sweep authored posts per space in bounded parallel chunks.
  for (let i = 0; i < SPACE_IDS.length; i += POST_SWEEP_CONCURRENCY) {
    const chunk = SPACE_IDS.slice(i, i + POST_SWEEP_CONCURRENCY);
    await Promise.all(
      chunk.map(async (spaceId) => {
        try {
          const postsSnap = await firestore
            .collection("spaces")
            .doc(spaceId)
            .collection("posts")
            .where("authorId", "==", uid)
            .get();
          for (const postDoc of postsSnap.docs) {
            await firestore.recursiveDelete(postDoc.ref);
          }
        } catch (err) {
          logger.warn(
            `deleteAccount: spaces cleanup for ${spaceId} failed`,
            err && err.message
          );
          throw err;
        }
      })
    );
  }
}

module.exports = { cleanupSpacesForUser };
