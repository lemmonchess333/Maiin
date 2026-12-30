/**
 * Taking a comment off a post, on the feed and in a Space:
 *
 *   - the person who wrote it may, and so may the author of the post it is
 *     on; nobody else;
 *   - what a report of it holds is untouched (reportedCopy.test.js).
 *
 * And a Space comment sent again after its answer was lost is one comment
 * with one notice.
 *
 * Driven through the callables against the in-memory database.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const {
  memoryFirestore,
  increment,
  fieldDelete,
} = require("./helpers/memoryFirestore.cjs");
const {
  addSpacePostCommentCallable,
  deleteCommentCallable,
  deleteSpacePostCommentCallable,
} = require("../index");

const realIsRateLimited = rateLimiter.isRateLimited;

const as = (uid) => ({ auth: { uid, token: { email_verified: true } } });

function useMemoryFirestore(seed) {
  const db = memoryFirestore(seed);
  const ns = Object.assign(() => db, admin.firestore, {
    FieldValue: {
      serverTimestamp: () => "SERVER_TS",
      increment,
      delete: fieldDelete,
    },
  });
  Object.defineProperty(admin, "firestore", {
    value: ns,
    configurable: true,
    writable: true,
  });
  return db;
}

beforeEach(() => {
  rateLimiter.isRateLimited = async () => false;
});

afterEach(() => {
  delete admin.firestore;
  rateLimiter.isRateLimited = realIsRateLimited;
});

const PEOPLE = {
  "users/poster": {},
  "users/writer": {},
  "users/reader": {},
};

const KINDS = [
  {
    kind: "a comment on an activity",
    parent: "activities/a1",
    comment: "comments/a1/items/c1",
    ids: { activityId: "a1", commentId: "c1" },
    remove: deleteCommentCallable,
  },
  {
    kind: "a comment on a Space post",
    parent: "spaces/runners/posts/p1",
    comment: "spaces/runners/posts/p1/comments/c1",
    ids: { spaceId: "runners", postId: "p1", commentId: "c1" },
    remove: deleteSpacePostCommentCallable,
  },
];

describe.each(KINDS)("$kind", ({ parent, comment, ids, remove }) => {
  const seed = (more = {}) => ({
    ...PEOPLE,
    [parent]: {
      authorId: "poster",
      visibility: "public",
      body: "Long run done",
      commentCount: 2,
    },
    [comment]: { authorId: "writer", authorName: "Sam", text: "the words" },
    ...more,
  });

  it.each([
    ["the person who wrote it", "writer"],
    ["the author of the post it is on", "poster"],
  ])("is deleted by %s, once off the count", async (_who, uid) => {
    const db = useMemoryFirestore(seed());
    await expect(remove.run(ids, as(uid))).resolves.toEqual({ ok: true });
    expect(db.data.has(comment)).toBe(false);
    expect(db.data.get(parent).commentCount).toBe(1);
  });

  it("is not deleted by anyone else", async () => {
    const db = useMemoryFirestore(seed());
    await expect(remove.run(ids, as("reader"))).rejects.toMatchObject({
      code: "failed-precondition",
      message:
        "You can only delete your own comments and comments on your posts.",
    });
    expect(db.data.has(comment)).toBe(true);
    expect(db.data.get(parent).commentCount).toBe(2);
  });
});

describe("a Space comment sent again", () => {
  const POST = "spaces/runners/posts/p1";
  const clientId = "0123456789abcdef0123";
  const send = (uid, more = {}) =>
    addSpacePostCommentCallable.run(
      {
        spaceId: "runners",
        postId: "p1",
        text: "Strong finish",
        clientId,
        ...more,
      },
      as(uid)
    );
  const under = (db, prefix) =>
    [...db.data.keys()].filter((path) => path.startsWith(prefix));

  const seed = () => ({
    ...PEOPLE,
    [POST]: { authorId: "poster", commentCount: 0 },
  });

  it("is one comment, one on the count and one notice", async () => {
    const db = useMemoryFirestore(seed());
    const first = await send("writer");
    const again = await send("writer");

    expect(again).toMatchObject({
      commentId: first.commentId,
      alreadyPosted: true,
    });
    expect(under(db, `${POST}/comments/`)).toHaveLength(1);
    expect(db.data.get(POST).commentCount).toBe(1);
    expect(under(db, "notifications/poster/items/")).toHaveLength(1);
  });

  it("is a comment each for two people, whatever ids they send", async () => {
    const db = useMemoryFirestore(seed());
    await send("writer");
    await send("reader");
    expect(under(db, `${POST}/comments/`)).toHaveLength(2);
    expect(db.data.get(POST).commentCount).toBe(2);
  });

  it("is two comments when it is written twice", async () => {
    const db = useMemoryFirestore(seed());
    await send("writer");
    await send("writer", { clientId: "fedcba98765432100000" });
    expect(under(db, `${POST}/comments/`)).toHaveLength(2);
  });

  it("refuses an id that is not one", async () => {
    const db = useMemoryFirestore(seed());
    await expect(send("writer", { clientId: "a/b" })).rejects.toBeTruthy();
    expect(under(db, `${POST}/comments/`)).toHaveLength(0);
  });
});
