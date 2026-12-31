/**
 * Props and comments on a post, held to one rule for the feed and a Space
 * (lib/postEngagement.js):
 *
 *   - props a request asks to give are given, and asked for again they stay,
 *     once on the count and once in the author's tray. The next tap after a
 *     lost answer used to take them away: on the finish screens' prompt,
 *     and on every Space post;
 *   - a request that names no state turns them the other way, as every
 *     build before 31 December 2026 expects of a Space post;
 *   - a comment sent again is the comment already there.
 *
 * Driven through the callables against the in-memory database, with the
 * requests the app sends. What each kind keeps to itself is in
 * socialCounters.test.js, propsGivers.test.js and
 * spacePostEngagement.test.js.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";

const require = createRequire(import.meta.url);

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const { memoryFirestore, increment } = require("./helpers/memoryFirestore.cjs");
const {
  toggleKudosCallable,
  toggleSpacePostLikeCallable,
  addCommentCallable,
  addSpacePostCommentCallable,
} = require("../index");

const ME = "giver-1";
const AUTHOR = "author-1";
const CONTEXT = { auth: { uid: ME, token: { email_verified: true } } };

let clock;
function useMemoryFirestore(seed) {
  const db = memoryFirestore({
    [`users/${ME}`]: {},
    [`users/${AUTHOR}`]: {},
    [`users/${ME}/public/profile`]: { displayName: "Maya" },
    ...seed,
  });
  const ns = Object.assign(() => db, admin.firestore, {
    // Each write's time is its own, so a rewritten document shows.
    FieldValue: { serverTimestamp: () => ({ at: ++clock }), increment },
  });
  Object.defineProperty(admin, "firestore", {
    value: ns,
    configurable: true,
    writable: true,
  });
  return db;
}

beforeEach(() => {
  clock = 0;
  vi.spyOn(rateLimiter, "isRateLimited").mockResolvedValue(false);
});
afterEach(() => {
  delete admin.firestore;
  vi.restoreAllMocks();
});

const FEED = {
  kind: "an activity",
  post: "activities/a1",
  seed: { authorId: AUTHOR, visibility: "public" },
  ids: { activityId: "a1" },
  toggle: toggleKudosCallable,
  mine: `kudos/a1/users/${ME}`,
  count: "kudosCount",
  given: "kudosed",
  // As the feed card and the finish screens send it.
  give: { giveOnly: true },
  comment: addCommentCallable,
  comments: "comments/a1/items",
};
const SPACE = {
  kind: "a Space post",
  post: "spaces/runners/posts/p1",
  seed: { authorId: AUTHOR },
  ids: { spaceId: "runners", postId: "p1" },
  toggle: toggleSpacePostLikeCallable,
  mine: `spaces/runners/posts/p1/likes/${ME}`,
  count: "likeCount",
  given: "liked",
  give: { liked: true },
  takeBack: { liked: false },
  comment: addSpacePostCommentCallable,
  comments: "spaces/runners/posts/p1/comments",
};

const notices = (db) =>
  [...db.data.keys()].filter((path) =>
    path.startsWith(`notifications/${AUTHOR}/items/`)
  );

describe.each([FEED, SPACE])(
  "props on $kind",
  ({ post, seed, ids, toggle, mine, count, given, give }) => {
    const start = (props = 0, more = {}) =>
      useMemoryFirestore({
        [post]: { ...seed, [count]: props },
        ...(props ? { [mine]: { createdAt: 1 } } : {}),
        ...more,
      });

    it("asked for again stay given, counted and told once", async () => {
      const db = start();
      await toggle.run({ ...ids, ...give }, CONTEXT);
      const [notice] = notices(db);
      const kept = [mine, post, notice].map((path) => db.data.get(path));

      const again = await toggle.run({ ...ids, ...give }, CONTEXT);

      expect(again).toMatchObject({ [given]: true, alreadyGiven: true });
      expect(db.data.get(post)[count]).toBe(1);
      expect(notices(db)).toEqual([notice]);
      expect([mine, post, notice].map((path) => db.data.get(path))).toEqual(
        kept
      );
    });

    it("turn the other way for a request that names no state", async () => {
      const db = start();
      for (const [expected, props] of [
        [true, 1],
        [false, 0],
        [true, 1],
      ]) {
        const answer = await toggle.run(ids, CONTEXT);
        expect(answer[given]).toBe(expected);
        expect(db.data.has(mine)).toBe(expected);
        expect(db.data.get(post)[count]).toBe(props);
      }
    });

    it("take a state that is not a yes or a no for none", async () => {
      const db = start(1);
      const [field] = Object.keys(give);
      await toggle.run({ ...ids, [field]: "true" }, CONTEXT);
      expect(db.data.has(mine)).toBe(false);
    });

    it("a restricted account may ask for again but not give", async () => {
      const restricted = { [`globalRestrictedUids/${ME}`]: {} };
      const had = start(1, restricted);
      await expect(
        toggle.run({ ...ids, ...give }, CONTEXT)
      ).resolves.toMatchObject({ [given]: true });
      expect(had.operations).toEqual([]);

      const none = start(0, restricted);
      await expect(
        toggle.run({ ...ids, ...give }, CONTEXT)
      ).rejects.toMatchObject({
        code: "permission-denied",
        details: { reason: "account-restricted" },
      });
      expect(none.operations).toEqual([]);
    });
  }
);

describe("props taken back from a Space post", () => {
  const { post, seed, ids, toggle, mine, takeBack } = SPACE;

  it("asked for again stay taken back, off the count once", async () => {
    const db = useMemoryFirestore({
      [post]: { ...seed, likeCount: 3 },
      [mine]: { createdAt: 1 },
    });
    for (let i = 0; i < 2; i += 1) {
      const answer = await toggle.run({ ...ids, ...takeBack }, CONTEXT);
      expect(answer).toEqual({ liked: false, postAuthorId: AUTHOR });
      expect(db.data.has(mine)).toBe(false);
      expect(db.data.get(post).likeCount).toBe(2);
    }
    expect(notices(db)).toEqual([]);
  });
});

describe.each([FEED, SPACE])(
  "a comment on $kind sent again",
  ({ post, seed, ids, comment, comments }) => {
    const clientId = "0123456789abcdef0123";
    const send = (more = {}) =>
      comment.run(
        { ...ids, text: "Strong finish", clientId, ...more },
        CONTEXT
      );

    it("is the comment already there, counted and told once", async () => {
      const db = useMemoryFirestore({ [post]: { ...seed, commentCount: 0 } });
      const first = await send();
      const again = await send();
      expect(again).toMatchObject({
        commentId: first.commentId,
        alreadyPosted: true,
      });
      expect(db.data.get(post).commentCount).toBe(1);
      expect(notices(db)).toHaveLength(1);
      await expect(send({ text: "Other words" })).rejects.toMatchObject({
        code: "failed-precondition",
      });
      expect(db.data.get(post).commentCount).toBe(1);
    });

    it("has an id made from the post, the person and the press", async () => {
      /* Worked out here again, so a retry that meets a new release still
         finds the comment the release before it wrote. */
      const db = useMemoryFirestore({ [post]: { ...seed, commentCount: 0 } });
      await send();
      const id = createHash("sha256")
        .update(JSON.stringify([...Object.values(ids), ME, clientId]))
        .digest("hex");
      expect(db.data.get(`${comments}/${id}`)).toMatchObject({
        authorId: ME,
        text: "Strong finish",
      });
    });
  }
);
