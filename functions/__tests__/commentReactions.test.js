import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || "demo-tropos";

const admin = require("../lib/adminSdk");
const rateLimiter = require("../rateLimiter");
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const { toggleCommentReactionCallable } = require("../index");
const {
  toggleCommentReaction,
  REACTION_KEYS,
} = require("../lib/commentReactions");

/**
 * Firestore stub: a comment doc + its parent activity, transactional get/set.
 * Reads are path-aware (activity vs comment vs follower) because reacting now
 * enforces the parent activity's visibility inside the txn (packet 13). The
 * activity defaults to PUBLIC so the existing reaction tests pass the gate;
 * `activityData` / `followers` are overridable for the access tests.
 */
function makeFirestore(
  initialData,
  {
    activityData = { visibility: "public", authorId: "bob" },
    followers = {},
  } = {}
) {
  let stored = initialData;
  const activityRef = { _kind: "activity" };
  const commentRef = { _kind: "comment" };
  return {
    data: () => stored,
    collection: (name) => {
      if (name === "accountDeletionRequests" || name === "deletedAccounts") {
        return { doc: () => ({ _kind: "absent" }) };
      }
      if (name === "blocks") {
        return {
          doc: () => ({
            collection: () => ({ doc: () => ({ _kind: "absent" }) }),
          }),
        };
      }
      if (name === "activities") {
        return { doc: () => activityRef };
      }
      if (name === "followers") {
        return {
          doc: (authorId) => ({
            collection: () => ({
              doc: (uid) => ({ _kind: "follower", _key: `${authorId}/${uid}` }),
            }),
          }),
        };
      }
      // comments/{activityId}/items/{commentId}
      return { doc: () => ({ collection: () => ({ doc: () => commentRef }) }) };
    },
    runTransaction: async (fn) =>
      fn({
        get: async (ref) => {
          if (ref?._kind === "absent") return { exists: false };
          if (ref && ref._kind === "activity") {
            return { exists: activityData !== null, data: () => activityData };
          }
          if (ref && ref._kind === "follower") {
            return { exists: followers[ref._key] === true };
          }
          return { exists: stored !== null, data: () => stored };
        },
        set: (_ref, value, opts) => {
          if (opts && opts.merge) {
            stored = {
              ...(stored || {}),
              ...value,
              reactions: {
                ...((stored && stored.reactions) || {}),
                ...(value.reactions || {}),
              },
            };
          } else {
            stored = value;
          }
        },
      }),
  };
}

const args = (firestore, overrides = {}) => ({
  firestore,
  uid: "u1",
  activityId: "a1",
  commentId: "c1",
  reaction: "muscle",
  ...overrides,
});

describe("toggleCommentReaction", () => {
  it("adds the uid on first toggle", async () => {
    const fs = makeFirestore({ text: "nice" });
    const res = await toggleCommentReaction(args(fs));
    expect(res).toEqual({ reacted: true, count: 1 });
    expect(fs.data().reactions.muscle).toEqual(["u1"]);
  });

  it("removes the uid on second toggle (idempotent per user)", async () => {
    const fs = makeFirestore({ reactions: { muscle: ["u1"] } });
    const res = await toggleCommentReaction(args(fs));
    expect(res).toEqual({ reacted: false, count: 0 });
    expect(fs.data().reactions.muscle).toEqual([]);
  });

  it("preserves the OTHER reaction key on write (merge, no clobber)", async () => {
    const fs = makeFirestore({ reactions: { fire: ["u9"] } });
    await toggleCommentReaction(args(fs));
    expect(fs.data().reactions.fire).toEqual(["u9"]);
    expect(fs.data().reactions.muscle).toEqual(["u1"]);
  });

  it("appends alongside other users' reactions", async () => {
    const fs = makeFirestore({ reactions: { muscle: ["u2", "u3"] } });
    const res = await toggleCommentReaction(args(fs));
    expect(res).toEqual({ reacted: true, count: 3 });
    expect(fs.data().reactions.muscle).toEqual(["u2", "u3", "u1"]);
  });

  it("rejects an unknown reaction key", async () => {
    const fs = makeFirestore({});
    await expect(
      toggleCommentReaction(args(fs, { reaction: "heart" }))
    ).rejects.toThrow("invalid-reaction");
  });

  it("rejects a missing comment", async () => {
    const fs = makeFirestore(null);
    await expect(toggleCommentReaction(args(fs))).rejects.toThrow(
      "comment-not-found"
    );
  });

  it("asked for a state it is already in, stays and writes nothing", async () => {
    // The answer was lost and the phone asks again: turning it the other
    // way would take back what the person has just given.
    for (const wanted of [true, false]) {
      const fs = makeFirestore({ reactions: { muscle: ["u2"] } });
      const first = await toggleCommentReaction(args(fs, { wanted }));
      const stored = fs.data();
      const again = await toggleCommentReaction(args(fs, { wanted }));
      expect(first).toEqual({ reacted: wanted, count: wanted ? 2 : 1 });
      expect(again).toEqual(first);
      expect(fs.data()).toBe(stored);
    }
  });

  it("exports exactly the two sanctioned reactions", () => {
    expect(REACTION_KEYS).toEqual(["muscle", "fire"]);
  });

  // Packet 13 — reacting obeys the parent activity's visibility.
  it("rejects a reaction on a PRIVATE activity by a non-owner (no write)", async () => {
    const fs = makeFirestore(
      { text: "secret" },
      { activityData: { visibility: "private", authorId: "bob" } }
    );
    await expect(
      toggleCommentReaction(args(fs, { uid: "mallory" }))
    ).rejects.toThrow("activity-not-accessible");
    // Comment doc untouched.
    expect(fs.data()).toEqual({ text: "secret" });
  });

  it("allows a follower to react on a followers-only activity", async () => {
    const fs = makeFirestore(
      { text: "hi" },
      {
        activityData: { visibility: "followers", authorId: "bob" },
        followers: { "bob/carol": true },
      }
    );
    const res = await toggleCommentReaction(args(fs, { uid: "carol" }));
    expect(res).toEqual({ reacted: true, count: 1 });
  });

  it("rejects a former follower on a followers-only activity", async () => {
    const fs = makeFirestore(
      { text: "hi" },
      {
        activityData: { visibility: "followers", authorId: "bob" },
        followers: {},
      }
    );
    await expect(
      toggleCommentReaction(args(fs, { uid: "dave" }))
    ).rejects.toThrow("activity-not-accessible");
  });

  it("rejects when the parent activity is missing", async () => {
    const fs = makeFirestore({ text: "hi" }, { activityData: null });
    await expect(toggleCommentReaction(args(fs))).rejects.toThrow(
      "activity-not-accessible"
    );
  });
});

describe("toggleCommentReaction — a restricted account (S4e)", () => {
  it("may take a reaction back but not add one", async () => {
    const adding = makeFirestore({ reactions: { muscle: ["u2"] } });
    await expect(
      toggleCommentReaction(args(adding, { refuseAdd: true }))
    ).rejects.toMatchObject({ code: "account-restricted" });
    expect(adding.data().reactions.muscle).toEqual(["u2"]);

    const removing = makeFirestore({ reactions: { muscle: ["u1"] } });
    expect(
      await toggleCommentReaction(args(removing, { refuseAdd: true }))
    ).toEqual({ reacted: false, count: 0 });
  });

  it("may ask again for a reaction it has, but not for one it has not", async () => {
    const has = makeFirestore({ reactions: { muscle: ["u1"] } });
    expect(
      await toggleCommentReaction(args(has, { refuseAdd: true, wanted: true }))
    ).toEqual({ reacted: true, count: 1 });
    const hasNot = makeFirestore({ reactions: {} });
    await expect(
      toggleCommentReaction(args(hasNot, { refuseAdd: true, wanted: true }))
    ).rejects.toMatchObject({ code: "account-restricted" });
  });
});

/* Through the callable, with the requests the app sends: `reacted` names the
   state wanted, and a request without it turns the reaction the other way,
   as every build before 31 December 2026 expects. */
describe("toggleCommentReactionCallable", () => {
  const COMMENT = "comments/a1/items/c1";
  let db;
  beforeEach(() => {
    vi.spyOn(rateLimiter, "isRateLimited").mockResolvedValue(false);
    db = memoryFirestore({
      "users/u1": {},
      "users/bob": {},
      "activities/a1": { visibility: "public", authorId: "bob" },
      [COMMENT]: { authorId: "bob", text: "nice" },
    });
    Object.defineProperty(admin, "firestore", {
      value: Object.assign(() => db, admin.firestore),
      configurable: true,
      writable: true,
    });
  });
  afterEach(() => {
    delete admin.firestore;
    vi.restoreAllMocks();
  });
  const react = (more = {}) =>
    toggleCommentReactionCallable.run(
      { activityId: "a1", commentId: "c1", reaction: "fire", ...more },
      { auth: { uid: "u1" } }
    );
  const stored = () => db.data.get(COMMENT).reactions?.fire;

  it("asked for again stays given, and taken back stays taken back", async () => {
    for (const reacted of [true, false]) {
      for (let i = 0; i < 2; i += 1) {
        expect(await react({ reacted })).toEqual({
          reacted,
          count: reacted ? 1 : 0,
        });
        expect(stored()).toEqual(reacted ? ["u1"] : []);
      }
    }
  });

  it("turns the other way for a request that names no state", async () => {
    for (const reacted of [true, false, true]) {
      expect(await react()).toMatchObject({ reacted });
    }
    // Nor is a state that is not a yes or a no one.
    expect(await react({ reacted: "true" })).toMatchObject({ reacted: false });
  });
});
