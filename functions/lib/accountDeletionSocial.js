"use strict";

const crypto = require("crypto");
const { FieldPath } = require("firebase-admin/firestore");
const { REACTION_KEYS } = require("./commentReactions");
const { GoalSpaceError } = require("./goalSpaceMembership");
const { leaveCircle } = require("./circleHandOn");

const PAGE_SIZE = 150;
const YEAR_MS = 365 * 86400000;

// A deleted comment keeps its place in a conversation. The original text is
// held separately for the agreed moderation retention period: Firestore rules
// cannot hide selected fields on an otherwise readable comment document.
async function anonymiseComment({ firestore, ref, uid, now }) {
  const evidenceId = crypto.createHash("sha256").update(ref.path).digest("hex");
  await firestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data().authorId !== uid) return;
    tx.set(firestore.doc(`deletedCommentEvidence/${evidenceId}`), {
      originalText: snap.data().text || "",
      createdAt: new Date(now),
      expiresAt: new Date(now + YEAR_MS),
    });
    // Replace, rather than merge, so denormalised identity fields cannot linger.
    tx.set(ref, {
      authorId: null,
      authorName: "Deleted user",
      authorPhotoURL: null,
      text: "Comment deleted",
      createdAt: snap.data().createdAt || now,
      deleted: true,
      reactions: {},
    });
  });
}

async function removeReaction({ firestore, ref, uid, field }) {
  await firestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const parts = field.split(".");
    const data = snap.data();
    const values = parts.reduce((value, key) => value?.[key], data);
    if (Array.isArray(values) && values.includes(uid)) {
      tx.update(ref, { [field]: values.filter((value) => value !== uid) });
    }
  });
}

async function removeCountedEdge({ firestore, ref, parent, counter }) {
  await firestore.runTransaction(async (tx) => {
    const [edge, owner] = await Promise.all([tx.get(ref), tx.get(parent)]);
    if (!edge.exists) return;
    tx.delete(ref);
    if (owner.exists) {
      tx.update(parent, { [counter]: Math.max(0, (Number(owner.data()[counter]) || 0) - 1) });
    }
  });
}

/** Takes a deleted account's name and photo off a post that named them
 *  among the givers of its props (socialCounters.toggleKudos). Their
 *  kudos edge goes with the legacy scan below, which moves the count. */
async function removePropsGiver({ firestore, ref, uid }) {
  await firestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const data = snap.data();
    const givers = Array.isArray(data.recentPropsBy) ? data.recentPropsBy : [];
    const uids = Array.isArray(data.recentPropsByUids) ? data.recentPropsByUids : [];
    if (!uids.includes(uid) && !givers.some((g) => g && g.uid === uid)) return;
    tx.update(ref, {
      recentPropsBy: givers.filter((g) => !g || g.uid !== uid),
      recentPropsByUids: uids.filter((value) => value !== uid),
    });
  });
}

/**
 * Cross-user erasure, including old records that predate membership indexes.
 * All scans are paged and checkpointed. In particular, a collection-group
 * documentId == uid query is INVALID: those comparisons require a full path.
 * The two legacy ID-only groups therefore use a resumable reference scan.
 * No user content is stored in the public deletion-status document.
 */
async function cleanupSocial({ firestore, uid, now, checkpoint }) {
  const workRef = firestore.doc(`accountDeletionWork/${uid}`);
  const work = (await workRef.get()).data() || {};

  async function scan(name, query, visit) {
    const saved = work[name];
    if (saved?.done) return;
    let cursor = saved?.cursor;
    for (;;) {
      await checkpoint();
      let page = query.orderBy(FieldPath.documentId()).limit(PAGE_SIZE);
      if (cursor) page = page.startAfter(firestore.doc(cursor));
      const snap = await page.get();
      let lastCommittedCursor = cursor;
      for (const doc of snap.docs) {
        const result = await visit(doc);
        cursor = doc.ref.path;
        if (result !== false) {
          // Mutated a matching record: verify lease and advance cursor right
          // after the effect commits so replays remain idempotent without
          // hammering the single work doc on every skipped document.
          await checkpoint();
          await workRef.set({ [name]: { cursor, done: false } }, { merge: true });
          lastCommittedCursor = cursor;
        } else {
          // Skipped record: run the in-memory timeout/lease check with zero
          // Firestore writes, flushing the cursor once only if yielding mid-page.
          try {
            await checkpoint();
          } catch (err) {
            if (cursor && cursor !== lastCommittedCursor) {
              await workRef.set(
                { [name]: { cursor, done: false } },
                { merge: true }
              );
            }
            throw err;
          }
        }
      }
      if (snap.size < PAGE_SIZE) {
        await workRef.set({ [name]: { done: true } }, { merge: true });
        return;
      }
      if (cursor && cursor !== lastCommittedCursor) {
        await workRef.set({ [name]: { cursor, done: false } }, { merge: true });
      }
    }
  }

  const group = (name, field, op = "==") =>
    firestore.collectionGroup(name).where(field, op, uid);
  const is = (doc, pattern) => pattern.test(doc.ref.path);
  // A Circle is left as its owner leaving one in the app is: a live one
  // they own passes to the member who joined earliest and can take it on,
  // who is told (circleHandOn.js). Only a Circle nobody could take is still
  // theirs for the closing below. A member row whose Circle is gone just
  // goes.
  async function leaveGoalSpaceRow(doc) {
    try {
      await leaveCircle({ firestore, uid, spaceId: doc.ref.parent.parent.id });
    } catch (err) {
      if (!(err instanceof GoalSpaceError && err.code === "not-found")) throw err;
      await doc.ref.delete();
    }
  }
  for (const field of ["authorId", "fromUserId"]) {
    await scan(`items_${field}`, group("items", field), async (doc) => {
      if (is(doc, /^(feeds|notifications)\/[^/]+\/items\/[^/]+$/)) {
        await doc.ref.delete();
      } else if (is(doc, /^comments\/[^/]+\/items\/[^/]+$/) && field === "authorId") {
        await anonymiseComment({ firestore, ref: doc.ref, uid, now });
      }
    });
  }
  await scan("authored_posts", group("posts", "authorId"), async (doc) => {
    if (is(doc, /^spaces\/[^/]+\/posts\/[^/]+$/)) await firestore.recursiveDelete(doc.ref);
  });
  await scan("post_comments", group("comments", "authorId"), async (doc) => {
    if (is(doc, /^spaces\/[^/]+\/posts\/[^/]+\/comments\/[^/]+$/)) {
      await anonymiseComment({ firestore, ref: doc.ref, uid, now });
    }
  });
  for (const reaction of REACTION_KEYS) {
    const field = `reactions.${reaction}`;
    for (const collection of ["items", "comments"]) {
      await scan(`${collection}_${reaction}`, group(collection, field, "array-contains"), async (doc) => {
        if (is(doc, /^comments\/[^/]+\/items\/[^/]+$/) ||
            is(doc, /^spaces\/[^/]+\/posts\/[^/]+\/comments\/[^/]+$/)) {
          await removeReaction({ firestore, ref: doc.ref, uid, field });
        }
      });
    }
  }
  await scan("props_givers", firestore.collection("activities")
    .where("recentPropsByUids", "array-contains", uid), (doc) =>
    removePropsGiver({ firestore, ref: doc.ref, uid }));
  // These old edges have the UID only in the document ID. Scan references,
  // not profile/content fields, and resume after the last committed edge.
  await scan("legacy_users", firestore.collectionGroup("users").select(), async (doc) => {
    const path = doc.ref.path.split("/");
    if (path.length !== 4 || doc.id !== uid) return false;
    if (path[0] === "kudos") {
      await removeCountedEdge({ firestore, ref: doc.ref, parent: firestore.doc(`activities/${path[1]}`), counter: "kudosCount" });
    } else if (["following", "followers", "blocks", "blockedBy", "followRequests"].includes(path[0])) {
      await doc.ref.delete();
    } else {
      return false;
    }
  });
  await scan("legacy_likes", firestore.collectionGroup("likes").select(), async (doc) => {
    if (doc.id === uid && is(doc, /^spaces\/[^/]+\/posts\/[^/]+\/likes\/[^/]+$/)) {
      await removeCountedEdge({ firestore, ref: doc.ref, parent: doc.ref.parent.parent, counter: "likeCount" });
    } else {
      return false;
    }
  });
  // Legacy crew, circle and challenge documents can outlive their parents.
  for (const collection of ["members", "participants"]) {
    await scan(`legacy_${collection}`, firestore.collectionGroup(collection).select(), async (doc) => {
      const parts = doc.ref.path.split("/");
      if (parts.length !== 4 || doc.id !== uid) return false;
      if (collection === "members" && parts[0] === "goalSpaces") {
        await leaveGoalSpaceRow(doc);
      } else if (collection === "members" && parts[0] === "groups") {
        await removeCountedEdge({ firestore, ref: doc.ref, parent: doc.ref.parent.parent, counter: "memberCount" });
      } else if (collection === "members" && parts[0] === "spaces") {
        await doc.ref.delete();
      } else if (collection === "participants" && parts[0] === "challenges") {
        // With its progress markers (challengeParticipationCleanup.js).
        await firestore.recursiveDelete(doc.ref);
      } else {
        return false;
      }
    });
  }
  // Run27 call 11: the rows that put their public posts in a Space's
  // list (lib/spaceFeed.js), in any Space, including ones they left. Each
  // also goes when its post is deleted.
  await scan("space_session_rows", group("sessions", "authorId"), async (doc) => {
    if (is(doc, /^spaces\/[^/]+\/sessions\/[^/]+$/)) await doc.ref.delete();
  });
  await scan("goal_events", group("events", "uid"), async (doc) => {
    if (is(doc, /^goalSpaces\/[^/]+\/events\/[^/]+$/)) await doc.ref.delete();
  });
  await scan("goal_support", group("events", "supporterIds", "array-contains"), async (doc) => {
    if (is(doc, /^goalSpaces\/[^/]+\/events\/[^/]+$/)) {
      await removeReaction({ firestore, ref: doc.ref, uid, field: "supporterIds" });
    }
  });
  // Run26 call 4: meet-ups they planned go, and their uid comes off every
  // other's `going`, in any Circle, including ones they left.
  await scan("goal_meetups", group("meetups", "organiserUid"), async (doc) => {
    if (is(doc, /^goalSpaces\/[^/]+\/meetups\/[^/]+$/)) await doc.ref.delete();
  });
  await scan("goal_meetups_going", group("meetups", "going", "array-contains"), async (doc) => {
    if (is(doc, /^goalSpaces\/[^/]+\/meetups\/[^/]+$/)) {
      await removeReaction({ firestore, ref: doc.ref, uid, field: "going" });
    }
  });
  await scan("goal_members", group("members", "uid"), async (doc) => {
    if (is(doc, /^goalSpaces\/[^/]+\/members\/[^/]+$/)) await leaveGoalSpaceRow(doc);
  });
  // The Circles still theirs: ended ones, and live ones nobody could take.
  await scan("owned_goals", firestore.collection("goalSpaces").where("ownerId", "==", uid), async (doc) => {
    const data = doc.data();
    if (data.inviteCode) await firestore.doc(`goalSpaceInvites/${data.inviteCode}`).delete();
    await doc.ref.update({ ownerId: null, title: "Closed circle", active: false, inviteCode: null });
    // A closed Circle's meet-ups go with it (Run26 call 4).
    const meetups = await doc.ref.collection("meetups").get();
    for (const meetup of meetups.docs) await meetup.ref.delete();
  });
  // Reports have a separate bounded moderation purpose. Drop free-form text,
  // author snapshots, target IDs and authority records, retaining only the
  // approved non-identifying audit fields. No HMAC secret: omit targetUid.
  for (const field of ["reporterId", "targetUid"]) {
    await scan(`reports_${field}`, firestore.collection("reports").where(field, "==", uid), async (doc) => {
      const data = doc.data();
      const batch = firestore.batch();
      const common = {
        reportId: doc.id,
        category: data.category || "other",
        targetType: data.targetType || "unknown",
        createdAt: data.createdAt || now,
        expiresAt: new Date(now + YEAR_MS),
      };
      if (field === "reporterId") {
        // Preserve the case against another user, including its authority.
        batch.set(doc.ref, { ...common, reporterId: null,
          targetId: data.targetId || null, targetUid: data.targetUid || null,
          reason: data.reason || data.category || "other", status: data.status || "pending" });
      } else {
        batch.set(doc.ref, { ...common, status: "deleted-account" });
        batch.delete(firestore.doc(`reportAuthority/${doc.id}`));
      }
      await batch.commit();
    });
  }
  // Where this account started a Stripe checkout (auditLog.js). A record
  // of a checkout begun, not of a payment: that is Stripe's, and the
  // billing tombstones keep what refunds need.
  await scan("checkout_audit", firestore.collection("audit_checkout_sessions")
    .where("uid", "==", uid), (doc) => doc.ref.delete());
  // Records of App Store notifications applied to this account, from
  // before purchases went through RevenueCat. Nothing writes them now,
  // but the ones that exist carry the uid.
  await scan("apple_notifications", firestore.collection("appleNotifications")
    .where("uid", "==", uid), (doc) => doc.ref.delete());
  // A comment the profanity filter removed (onCommentCreated) kept its
  // author and its text, masked but still theirs. The moderation count
  // keeps the rest.
  await scan("comment_moderation", firestore.collection("commentModeration")
    .where("authorId", "==", uid), (doc) => {
    const data = doc.data();
    return doc.ref.set({
      action: data.action || null,
      reason: data.reason || null,
      activityId: data.activityId || null,
      commentId: data.commentId || null,
      createdAt: data.createdAt || now,
      authorId: null,
    });
  });
  await scan("rate_limits", firestore.collection("rateLimits")
    .where(FieldPath.documentId(), ">=", `${uid}_`)
    .where(FieldPath.documentId(), "<", `${uid}_\uf8ff`), (doc) => doc.ref.delete());
  await firestore.doc(`rateLimits/verifyemail_${uid}_verificationEmail`).delete();
  await firestore.doc(`globalRestrictedUids/${uid}`).delete();
}

module.exports = {
  cleanupSocial,
  anonymiseComment,
  removeReaction,
  removeCountedEdge,
  removePropsGiver,
};
