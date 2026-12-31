/**
 * How many times someone waits on the database, one trip after another.
 *
 * The code runs in Iowa and the database is in Europe, so a trip is about a
 * tenth of a second. Reads asked for together cost one; the same reads asked
 * for in a row cost one each, and nothing about the answer shows it. Comments
 * and props once took nineteen and twenty. What each step takes now is held
 * here: a new read belongs beside the ones already there, or has a reason to
 * wait for one of them.
 *
 * A commit is a trip too, and is not counted: it is the same one either way.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { memoryFirestore, increment } = require("./helpers/memoryFirestore.cjs");
const { memoryBucket } = require("./helpers/memoryBucket.cjs");
const { mediaAddress, readActivityMedia } = require("../lib/activityMedia");
const { toggleCommentReaction } = require("../lib/commentReactions");
const { addComment, toggleKudos } = require("../lib/socialCounters");
const {
  addSpacePostComment,
  toggleSpacePostLike,
} = require("../lib/spacePostEngagement");
const { createNotification } = require("../lib/socialFanout");
const {
  assertAccountNotDeleting,
  assertUserWritableBySystem,
} = require("../lib/accountDeletionStatus");

const BUCKET = "adaptive-fitness-af8bb.firebasestorage.app";
const PHOTO = "post-photos/author/post/photo_001.jpg";
const SEED = {
  "users/me": {},
  "users/author": {},
  "users/me/public/profile": { displayName: "Sam" },
  "followers/author/users/me": {},
  "activities/post": {
    authorId: "author",
    visibility: "followers",
    photos: [{ id: "photo_001", url: mediaAddress(BUCKET, PHOTO), w: 4, h: 3 }],
  },
  "comments/post/items/first": { authorId: "someone", text: "Hello" },
  "spaces/s/posts/p": { authorId: "author", likeCount: 0, commentCount: 0 },
};

/** A database on which reads started together land together, counting how
 *  many times it was gone to. */
function farAway() {
  const db = memoryFirestore(SEED);
  let trips = 0;
  let landing = null;
  const trip = () => {
    if (!landing) {
      trips += 1;
      landing = new Promise((land) => {
        setImmediate(() => {
          landing = null;
          land();
        });
      });
    }
    return landing;
  };
  const far = (node) =>
    new Proxy(node, {
      get(target, key) {
        const value = target[key];
        if (typeof value !== "function") return value;
        if (key === "get") return () => trip().then(() => value());
        return ["collection", "doc", "where", "orderBy", "limit"].includes(key)
          ? (...args) => far(value(...args))
          : value;
      },
    });
  return {
    db: {
      ...db,
      doc: (path) => far(db.doc(path)),
      collection: (path) => far(db.collection(path)),
    },
    trips: () => trips,
  };
}

const base = { uid: "me", increment, serverTimestamp: () => 0 };
const post = { ...base, activityId: "post" };
const space = { ...base, spaceId: "s", postId: "p" };
const clientId = "one-press-of-post";

describe("one trip after another", () => {
  it.each([
    [
      "whether an account may write at all",
      1,
      (firestore) => assertAccountNotDeleting(firestore, "me"),
    ],
    [
      "the same, for each person a job writes to",
      1,
      (firestore) => assertUserWritableBySystem(firestore, "me", "test"),
    ],
    [
      "props: the post, then all that follows from it",
      2,
      (firestore) => toggleKudos({ firestore, ...post }),
    ],
    [
      "a comment",
      2,
      (firestore) => addComment({ firestore, ...post, text: "Hi", clientId }),
    ],
    [
      "a reply: whether its writer is blocked waits for who that is",
      3,
      (firestore) =>
        addComment({
          firestore,
          ...post,
          text: "Hi",
          clientId,
          parentCommentId: "first",
        }),
    ],
    [
      "a reaction to a comment, the same",
      3,
      (firestore) =>
        toggleCommentReaction({
          firestore,
          ...post,
          commentId: "first",
          reaction: "muscle",
        }),
    ],
    [
      "props on a Space post",
      2,
      (firestore) => toggleSpacePostLike({ firestore, ...space }),
    ],
    [
      "a comment on a Space post",
      2,
      (firestore) =>
        addSpacePostComment({ firestore, ...space, text: "Hi", clientId }),
    ],
    [
      "the notice about any of them",
      2,
      (firestore) =>
        createNotification({
          firestore,
          fromUid: "me",
          toUid: "author",
          data: { type: "kudos", fromName: "Sam", activityId: "post" },
          serverTimestamp: () => 0,
          notificationId: "kudos_post_me",
          keepExisting: true,
        }),
    ],
    [
      "a photo, which asks before the file is read and again after",
      4,
      (firestore) =>
        readActivityMedia({
          firestore,
          bucket: memoryBucket(BUCKET, {
            [PHOTO]: { bytes: Buffer.from([255, 216, 255, 217]) },
          }),
          uid: "me",
          data: { activityId: "post", kind: "photo", id: "photo_001" },
        }),
    ],
  ])("%s", async (_what, most, run) => {
    const { db, trips } = farAway();
    await run(db);
    expect(trips()).toBe(most);
  });
});
