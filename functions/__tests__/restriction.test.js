/**
 * A restricted account, refused on the server (S4e, STATUS 2026-10-06).
 *
 * `resolveReport` with `restrictUser` has written `globalRestrictedUids`
 * since S4e first shipped, and until 2026-10-06 no callable read it: a
 * restricted account could still give props, comment, like, react and use
 * Circles. firestore.rules holds the line for the writes clients make
 * directly (firestore.restriction.rules.test.ts); this file pins the
 * callables' half.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
process.env.GCLOUD_PROJECT ||= "tropos-unit-test";
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const accountDeletionLocks = require("../lib/accountDeletionLocks");
const rateLimiter = require("../rateLimiter");
const blockGuard = require("../lib/blockGuard");
const socialCounters = require("../lib/socialCounters");
const socialFanout = require("../lib/socialFanout");
const commentReactions = require("../lib/commentReactions");
const spacePostEngagement = require("../lib/spacePostEngagement");
const {
  RESTRICTED_REASON,
  RESTRICTED_MESSAGE,
  isRestricted,
  restrictedError,
  assertNotRestricted,
  refusedAddError,
} = require("../lib/restriction");
const {
  toggleKudosCallable,
  addCommentCallable,
  toggleCommentReactionCallable,
  toggleSpacePostLikeCallable,
  addSpacePostCommentCallable,
  createGoalSpace,
} = require("../index");
const adminDb = require("../lib/adminSdk").firestore();

/** The one lookup the helper makes: globalRestrictedUids/{uid}. */
function dbWith(restricted, opts = {}) {
  const set = new Set(restricted);
  return {
    collection: (name) => ({
      doc: (uid) => ({
        get: async () => {
          if (opts.throwAll) throw new Error("unavailable");
          return { exists: name === "globalRestrictedUids" && set.has(uid) };
        },
      }),
    }),
  };
}

const fakeFunctions = {
  https: {
    HttpsError: class extends Error {
      constructor(code, message, details) {
        super(message);
        this.code = code;
        this.details = details;
      }
    },
  },
};

describe("isRestricted", () => {
  it("is true for a restricted account and false for anyone else", async () => {
    const db = dbWith(["sam"]);
    expect(await isRestricted(db, "sam")).toBe(true);
    expect(await isRestricted(db, "alex")).toBe(false);
  });

  it("FAILS CLOSED when the lookup errors", async () => {
    /* Refusing a like is recoverable: the person tries again. Delivering a
       comment to the people a moderator meant to protect is not. */
    expect(await isRestricted(dbWith([], { throwAll: true }), "alex")).toBe(
      true
    );
  });

  it("is false rather than throwing on a missing id or database", async () => {
    expect(await isRestricted(dbWith(["sam"]), "")).toBe(false);
    expect(await isRestricted(dbWith(["sam"]), undefined)).toBe(false);
    expect(await isRestricted(null, "sam")).toBe(false);
  });
});

describe("the refusal", () => {
  it("is permission-denied with a reason the app maps to its own words", async () => {
    const err = restrictedError(fakeFunctions);
    expect(err.code).toBe("permission-denied");
    expect(err.details).toEqual({ reason: "account-restricted" });
    expect(err.message).toBe(RESTRICTED_MESSAGE);
    await expect(
      assertNotRestricted(dbWith(["sam"]), "sam", fakeFunctions)
    ).rejects.toMatchObject({ details: { reason: RESTRICTED_REASON } });
    await expect(
      assertNotRestricted(dbWith(["sam"]), "alex", fakeFunctions)
    ).resolves.toBeUndefined();
  });

  it("the toggles' own error carries the reason as its code", () => {
    expect(refusedAddError().code).toBe(RESTRICTED_REASON);
  });
});

describe("callable enforcement against a restricted account", () => {
  const UID = "restricted-user";
  const CONTEXT = { auth: { uid: UID, token: { email_verified: true } } };

  beforeEach(() => {
    const firestore = memoryFirestore({
      [`globalRestrictedUids/${UID}`]: { restrictedAt: "now" },
      "activities/act-1": { authorId: "author", visibility: "public" },
      "spaces/runners/posts/post-1": { authorId: "author" },
      [`spaces/runners/members/${UID}`]: { uid: UID },
    });
    vi.spyOn(adminDb, "collection").mockImplementation(firestore.collection);
    vi.spyOn(adminDb, "doc").mockImplementation(firestore.doc);
    vi.spyOn(
      accountDeletionLocks,
      "assertCallableActorNotDeleting"
    ).mockResolvedValue();
    vi.spyOn(rateLimiter, "isRateLimited").mockResolvedValue(false);
    vi.spyOn(blockGuard, "isBlockedBetween").mockResolvedValue(false);
    vi.spyOn(socialFanout, "senderDisplayName").mockResolvedValue("Sam");
  });

  afterEach(() => vi.restoreAllMocks());

  it("refuses adding props, comments, likes, reactions, and creating Circles", async () => {
    const addCommentSpy = vi.spyOn(socialCounters, "addComment");
    const addSpaceCommentSpy = vi.spyOn(
      spacePostEngagement,
      "addSpacePostComment"
    );
    const toggleKudosSpy = vi
      .spyOn(socialCounters, "toggleKudos")
      .mockRejectedValue(refusedAddError());
    const toggleLikeSpy = vi
      .spyOn(spacePostEngagement, "toggleSpacePostLike")
      .mockRejectedValue(refusedAddError());
    const toggleReactionSpy = vi
      .spyOn(commentReactions, "toggleCommentReaction")
      .mockRejectedValue(refusedAddError());

    await expect(
      addCommentCallable.run({ activityId: "act-1", text: "Hi" }, CONTEXT)
    ).rejects.toMatchObject({
      code: "permission-denied",
      details: { reason: RESTRICTED_REASON },
    });
    expect(addCommentSpy).not.toHaveBeenCalled();

    await expect(
      addSpacePostCommentCallable.run(
        { spaceId: "runners", postId: "post-1", body: "Hi" },
        CONTEXT
      )
    ).rejects.toMatchObject({
      code: "permission-denied",
      details: { reason: RESTRICTED_REASON },
    });
    expect(addSpaceCommentSpy).not.toHaveBeenCalled();

    await expect(
      toggleKudosCallable.run({ activityId: "act-1" }, CONTEXT)
    ).rejects.toMatchObject({
      code: "permission-denied",
      details: { reason: RESTRICTED_REASON },
    });
    expect(toggleKudosSpy).toHaveBeenCalledWith(
      expect.objectContaining({ refuseAdd: true })
    );

    await expect(
      toggleSpacePostLikeCallable.run(
        { spaceId: "runners", postId: "post-1" },
        CONTEXT
      )
    ).rejects.toMatchObject({
      code: "permission-denied",
      details: { reason: RESTRICTED_REASON },
    });
    expect(toggleLikeSpy).toHaveBeenCalledWith(
      expect.objectContaining({ refuseAdd: true })
    );

    await expect(
      toggleCommentReactionCallable.run(
        {
          activityId: "act-1",
          commentId: "c1",
          reaction: commentReactions.REACTION_KEYS[0],
        },
        CONTEXT
      )
    ).rejects.toMatchObject({
      code: "permission-denied",
      details: { reason: RESTRICTED_REASON },
    });
    expect(toggleReactionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ refuseAdd: true })
    );

    await expect(
      createGoalSpace.run(
        {
          name: "Sub-3 Crew",
          goalType: "distance",
          targetValue: 50,
          unit: "km",
        },
        CONTEXT
      )
    ).rejects.toMatchObject({
      code: "permission-denied",
      details: { reason: RESTRICTED_REASON },
    });
  });
});
