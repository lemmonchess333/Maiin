/**
 * A blocked interaction is refused exactly as one on an activity the
 * caller cannot see (lib/blockGuard.js).
 *
 * Props and comments once checked the block first and threw "This content isn't
 * available." (permission-denied), while a private or missing activity got
 * "This activity is unavailable." — and, for a comment, a different code,
 * which the app turns into different words on screen. Two answers told the
 * person blocked that the activity exists and that its author blocked them.
 *
 * Also pinned here, for the props, like and reaction toggles: an engine's
 * own message never reaches the person (lib/engagementRejection.js), and an
 * id that is not one document's is refused before anything is read.
 *
 * The block is checked once, inside the transaction that would write
 * (lib/activityAccess.js), so it is proved here on real block records.
 * Other collaborators are swapped on the module objects index.js calls
 * through.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const accountDeletionLocks = require("../lib/accountDeletionLocks");
const restriction = require("../lib/restriction");
const rateLimiter = require("../rateLimiter");
const blockGuard = require("../lib/blockGuard");
const socialCounters = require("../lib/socialCounters");
const socialFanout = require("../lib/socialFanout");
const commentReactions = require("../lib/commentReactions");
const spacePostEngagement = require("../lib/spacePostEngagement");
const {
  toggleKudosCallable,
  addCommentCallable,
  toggleCommentReactionCallable,
  toggleSpacePostLikeCallable,
} = require("../index");
const db = require("../lib/adminSdk").firestore();

const ME = "blocked-person";
const CONTEXT = { auth: { uid: ME, token: { email_verified: true } } };
const ACTIVITY = "act-1";

let firestore;
beforeEach(() => {
  firestore = memoryFirestore({
    [`activities/${ACTIVITY}`]: { authorId: "author", visibility: "public" },
  });
  vi.spyOn(db, "collection").mockImplementation(firestore.collection);
  vi.spyOn(db, "doc").mockImplementation(firestore.doc);
  vi.spyOn(db, "runTransaction").mockImplementation(firestore.runTransaction);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(
    accountDeletionLocks,
    "assertCallableActorNotDeleting"
  ).mockResolvedValue();
  vi.spyOn(restriction, "isRestricted").mockResolvedValue(false);
  vi.spyOn(rateLimiter, "isRateLimited").mockResolvedValue(false);
  vi.spyOn(blockGuard, "isBlockedBetween").mockResolvedValue(false);
  vi.spyOn(socialFanout, "senderDisplayName").mockResolvedValue("Sam");
});
afterEach(() => vi.restoreAllMocks());

/** What a rejection tells the caller: its code and its sentence. */
async function rejection(promise) {
  try {
    await promise;
  } catch (err) {
    return { code: err.code, message: err.message };
  }
  throw new Error("expected a rejection");
}

/** The real refusals: a block, either way, and a post that is private. */
const HIDDEN = [
  ["blocked by the author", { "blocks/author/users/blocked-person": {} }],
  ["having blocked the author", { "blocks/blocked-person/users/author": {} }],
  [
    "on a private activity",
    {
      [`activities/${ACTIVITY}`]: { authorId: "author", visibility: "private" },
    },
  ],
  ["on one that is gone", { [`activities/${ACTIVITY}`]: null }],
];

describe("a block is refused as an activity the caller cannot see", () => {
  it.each([
    ["props", toggleKudosCallable, { activityId: ACTIVITY }],
    ["a comment", addCommentCallable, { activityId: ACTIVITY, text: "Hi" }],
  ])("%s, and nothing is written", async (_name, callable, data) => {
    const answers = [];
    for (const [who, docs] of HIDDEN) {
      firestore = memoryFirestore({
        [`activities/${ACTIVITY}`]: {
          authorId: "author",
          visibility: "public",
        },
        ...docs,
      });
      if (docs[`activities/${ACTIVITY}`] === null)
        firestore.data.delete(`activities/${ACTIVITY}`);
      db.collection.mockImplementation(firestore.collection);
      db.doc.mockImplementation(firestore.doc);
      db.runTransaction.mockImplementation(firestore.runTransaction);
      answers.push(await rejection(callable.run(data, CONTEXT)));
      expect(firestore.operations, who).toEqual([]);
    }
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(answers[0].message).toBe("This activity is unavailable.");
  });

  it("the same calls get through on a post they can see", async () => {
    await toggleKudosCallable.run({ activityId: ACTIVITY }, CONTEXT);
    expect(firestore.data.has(`kudos/${ACTIVITY}/users/${ME}`)).toBe(true);
  });
});

describe("a toggle never passes an engine's own message on", () => {
  it("props: contention becomes a sentence, its detail kept for the log", async () => {
    vi.spyOn(socialCounters, "toggleKudos").mockRejectedValueOnce(
      new Error("10 ABORTED: Too much contention on these documents.")
    );
    expect(
      await rejection(
        toggleKudosCallable.run({ activityId: ACTIVITY }, CONTEXT)
      )
    ).toEqual({ code: "internal", message: "Couldn't give props. Try again." });
  });

  it("a like", async () => {
    vi.spyOn(spacePostEngagement, "toggleSpacePostLike").mockRejectedValueOnce(
      new Error("toggleSpacePostLike: firestore, uid, spaceId, postId required")
    );
    const spaceId = require("../lib/spaceIds").SPACE_IDS[0];
    expect(
      await rejection(
        toggleSpacePostLikeCallable.run({ spaceId, postId: "p1" }, CONTEXT)
      )
    ).toEqual({
      code: "internal",
      message: "Couldn't like the post. Try again.",
    });
  });

  it("a reaction on a deleted comment says so", async () => {
    vi.spyOn(commentReactions, "toggleCommentReaction").mockRejectedValueOnce(
      new Error("comment-not-found")
    );
    const reaction = commentReactions.REACTION_KEYS[0];
    expect(
      await rejection(
        toggleCommentReactionCallable.run(
          { activityId: ACTIVITY, commentId: "c1", reaction },
          CONTEXT
        )
      )
    ).toEqual({
      code: "failed-precondition",
      message: "This comment has been deleted.",
    });
  });
});

describe("an id that is not one document's is refused before any read", () => {
  it.each(["a/b", "act/kudos/x", ".", "..", " act-1", "__name__"])(
    "props refuse %j",
    async (activityId) => {
      expect(
        (await rejection(toggleKudosCallable.run({ activityId }, CONTEXT))).code
      ).toBe("invalid-argument");
      expect(db.collection).not.toHaveBeenCalled();
    }
  );

  it("a reaction refuses a comment id with a slash", async () => {
    const reaction = commentReactions.REACTION_KEYS[0];
    expect(
      (
        await rejection(
          toggleCommentReactionCallable.run(
            { activityId: ACTIVITY, commentId: "c1/x", reaction },
            CONTEXT
          )
        )
      ).code
    ).toBe("invalid-argument");
  });
});
