/**
 * SOC-P2c — space-post like toggle. Pins the counter-lockdown
 * contract (the socialCounters discipline applied to Space posts):
 * like sub-doc + likeCount flip in ONE transaction, doc id is the
 * liker uid (idempotent per user), missing posts throw the coded
 * access error, and the delta always matches the sub-doc edge.
 */
import { describe, it, expect, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  toggleSpacePostLike,
  POST_NOT_ACCESSIBLE,
} = require("../lib/spacePostEngagement");

const INC_TAG = "__INC__";
const increment = (n) => ({ tag: INC_TAG, by: n });
const serverTimestamp = () => ({ tag: "__TS__" });

/** Minimal Firestore stub — same shape as socialCounters.test.js. */
function makeFirestoreStub({ initial = {} } = {}) {
  const state = { ...initial };
  const writes = [];
  function makeRef(path) {
    return {
      _path: path,
      id: path.split("/").pop(),
      collection: (sub) => makeCollection(`${path}/${sub}`),
    };
  }
  function makeCollection(path) {
    // No test here seeds a report, so the read of a comment's pending ones
    // finds none (commentRemoval.test.js has those).
    const noDocs = { where: () => noDocs, limit: () => noDocs, _empty: true };
    return {
      _path: path,
      doc: (id) => makeRef(`${path}/${id}`),
      where: () => noDocs,
    };
  }
  return {
    collection: (name) => makeCollection(name),
    runTransaction: vi.fn(async (cb) =>
      cb({
        get: vi.fn(async (ref) => {
          if (ref._empty) return { docs: [] };
          const data = state[ref._path];
          return { exists: data !== undefined, data: () => data };
        }),
        set: vi.fn((ref, data) => {
          writes.push({ op: "set", path: ref._path, data });
          state[ref._path] = data;
        }),
        update: vi.fn((ref, data) => {
          writes.push({ op: "update", path: ref._path, data });
          state[ref._path] = { ...(state[ref._path] || {}), ...data };
        }),
        delete: vi.fn((ref) => {
          writes.push({ op: "delete", path: ref._path });
          delete state[ref._path];
        }),
      })
    ),
    _state: state,
    _writes: writes,
  };
}

const POST = "spaces/runners/posts/coach-2026-07-20";
const LIKE = `${POST}/likes/alice`;

describe("toggleSpacePostLike", () => {
  it("no prior like → creates the uid-keyed doc + increments in one txn", async () => {
    const firestore = makeFirestoreStub({
      initial: { [POST]: { authorId: "tropos-coach", likeCount: 2 } },
    });
    const result = await toggleSpacePostLike({
      firestore,
      uid: "alice",
      spaceId: "runners",
      postId: "coach-2026-07-20",
      increment,
      serverTimestamp,
    });
    expect(result).toEqual({ liked: true, postAuthorId: "tropos-coach" });
    expect(firestore.runTransaction).toHaveBeenCalledTimes(1);
    expect(firestore._writes).toEqual([
      { op: "set", path: LIKE, data: { createdAt: { tag: "__TS__" } } },
      {
        op: "update",
        path: POST,
        data: { likeCount: { tag: INC_TAG, by: 1 } },
      },
    ]);
  });

  it("existing like → deletes the doc + decrements (re-tap idempotence)", async () => {
    const firestore = makeFirestoreStub({
      initial: {
        [POST]: { authorId: "bob", likeCount: 3 },
        [LIKE]: { createdAt: 1 },
      },
    });
    const result = await toggleSpacePostLike({
      firestore,
      uid: "alice",
      spaceId: "runners",
      postId: "coach-2026-07-20",
      increment,
      serverTimestamp,
    });
    expect(result).toEqual({ liked: false, postAuthorId: "bob" });
    expect(firestore._writes).toEqual([
      { op: "delete", path: LIKE },
      {
        op: "update",
        path: POST,
        data: { likeCount: { tag: INC_TAG, by: -1 } },
      },
    ]);
  });

  it("double toggle returns to the original state", async () => {
    const firestore = makeFirestoreStub({
      initial: { [POST]: { authorId: "bob", likeCount: 0 } },
    });
    const args = {
      firestore,
      uid: "alice",
      spaceId: "runners",
      postId: "coach-2026-07-20",
      increment,
      serverTimestamp,
    };
    await toggleSpacePostLike(args);
    await toggleSpacePostLike(args);
    expect(firestore._state[LIKE]).toBeUndefined();
  });

  it("missing post throws the coded access error, writes NOTHING", async () => {
    const firestore = makeFirestoreStub();
    await expect(
      toggleSpacePostLike({
        firestore,
        uid: "alice",
        spaceId: "runners",
        postId: "nope",
        increment,
        serverTimestamp,
      })
    ).rejects.toMatchObject({ code: POST_NOT_ACCESSIBLE });
    expect(firestore._writes).toEqual([]);
  });

  it("rejects missing args before touching Firestore", async () => {
    const firestore = makeFirestoreStub();
    await expect(
      toggleSpacePostLike({
        firestore,
        uid: "",
        spaceId: "runners",
        postId: "x",
      })
    ).rejects.toThrow(/required/);
    expect(firestore.runTransaction).not.toHaveBeenCalled();
  });
});

const {
  addSpacePostComment,
  deleteSpacePostComment,
} = require("../lib/spacePostEngagement");

describe("addSpacePostComment", () => {
  it("creates the comment + increments commentCount in one txn", async () => {
    const firestore = makeFirestoreStub({
      initial: { [POST]: { authorId: "bob", commentCount: 1 } },
    });
    const result = await addSpacePostComment({
      firestore,
      uid: "alice",
      spaceId: "runners",
      postId: "coach-2026-07-20",
      text: "  Loving this block  ",
      authorName: "Alice",
      increment,
      serverTimestamp,
    });
    expect(result.postAuthorId).toBe("bob");
    expect(typeof result.commentId).toBe("string");
    expect(firestore.runTransaction).toHaveBeenCalledTimes(1);
    const [setWrite, countWrite] = firestore._writes;
    expect(setWrite.op).toBe("set");
    expect(setWrite.path.startsWith(`${POST}/comments/`)).toBe(true);
    // Trimmed text, capped name, no undefined photo field.
    expect(setWrite.data.text).toBe("Loving this block");
    expect(setWrite.data.authorId).toBe("alice");
    expect("authorPhotoURL" in setWrite.data).toBe(false);
    expect(countWrite).toEqual({
      op: "update",
      path: POST,
      data: { commentCount: { tag: INC_TAG, by: 1 } },
    });
  });

  it("takes the avatar from the commenter's public profile, never the request", async () => {
    const PROFILE_PHOTO =
      "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/profile-photos%2Falice%2F1.jpg?alt=media";
    const firestore = makeFirestoreStub({
      initial: {
        [POST]: { authorId: "bob", commentCount: 0 },
        "users/alice/public/profile": { photoURL: PROFILE_PHOTO },
      },
    });
    await addSpacePostComment({
      firestore,
      uid: "alice",
      spaceId: "runners",
      postId: "coach-2026-07-20",
      text: "Loving this block",
      authorName: "Alice",
      authorPhotoURL:
        "https://firebasestorage.googleapis.com/v0/b/adaptive-fitness-af8bb.firebasestorage.app/o/progress-photos%2Falice%2Fx.jpg",
      increment,
      serverTimestamp,
    });
    expect(firestore._writes[0].data.authorPhotoURL).toBe(PROFILE_PHOTO);
  });

  it("writes no avatar for a profile with none, whatever the request sends", async () => {
    const firestore = makeFirestoreStub({
      initial: { [POST]: { authorId: "bob", commentCount: 0 } },
    });
    await addSpacePostComment({
      firestore,
      uid: "alice",
      spaceId: "runners",
      postId: "coach-2026-07-20",
      text: "Loving this block",
      authorName: "Alice",
      authorPhotoURL:
        "https://lh3.googleusercontent.com/a/ACg8ocIabcdefg=s96-c",
      increment,
      serverTimestamp,
    });
    expect("authorPhotoURL" in firestore._writes[0].data).toBe(false);
  });

  it("caps the stored name at the display-name limit", async () => {
    const firestore = makeFirestoreStub({
      initial: { [POST]: { authorId: "bob", commentCount: 0 } },
    });
    await addSpacePostComment({
      firestore,
      uid: "alice",
      spaceId: "runners",
      postId: "coach-2026-07-20",
      text: "Loving this block",
      authorName: "A".repeat(80),
      increment,
      serverTimestamp,
    });
    expect(firestore._writes[0].data.authorName).toBe("A".repeat(50));
  });

  it("rejects empty and over-long text before any write", async () => {
    const firestore = makeFirestoreStub({
      initial: { [POST]: { authorId: "bob", commentCount: 0 } },
    });
    const base = {
      firestore,
      uid: "alice",
      spaceId: "runners",
      postId: "coach-2026-07-20",
      authorName: "Alice",
      increment,
      serverTimestamp,
    };
    await expect(addSpacePostComment({ ...base, text: "   " })).rejects.toThrow(
      /1-1000/
    );
    await expect(
      addSpacePostComment({ ...base, text: "x".repeat(1001) })
    ).rejects.toThrow(/1-1000/);
    expect(firestore._writes).toEqual([]);
  });

  it("missing post throws the coded access error, writes NOTHING", async () => {
    const firestore = makeFirestoreStub();
    await expect(
      addSpacePostComment({
        firestore,
        uid: "alice",
        spaceId: "runners",
        postId: "nope",
        text: "hi",
        authorName: "Alice",
        increment,
        serverTimestamp,
      })
    ).rejects.toMatchObject({ code: POST_NOT_ACCESSIBLE });
    expect(firestore._writes).toEqual([]);
  });
});

describe("deleteSpacePostComment", () => {
  const COMMENT = `${POST}/comments/c1`;

  it("author deletes their comment + decrements in one txn", async () => {
    const firestore = makeFirestoreStub({
      initial: {
        [POST]: { authorId: "bob", commentCount: 2 },
        [COMMENT]: { authorId: "alice", text: "hi" },
      },
    });
    await deleteSpacePostComment({
      firestore,
      uid: "alice",
      spaceId: "runners",
      postId: "coach-2026-07-20",
      commentId: "c1",
      increment,
    });
    expect(firestore._writes).toEqual([
      { op: "delete", path: COMMENT },
      {
        op: "update",
        path: POST,
        data: { commentCount: { tag: INC_TAG, by: -1 } },
      },
    ]);
  });

  it("a NON-author cannot delete (no writes land)", async () => {
    const firestore = makeFirestoreStub({
      initial: {
        [POST]: { authorId: "bob", commentCount: 2 },
        [COMMENT]: { authorId: "alice", text: "hi" },
      },
    });
    await expect(
      deleteSpacePostComment({
        firestore,
        uid: "mallory",
        spaceId: "runners",
        postId: "coach-2026-07-20",
        commentId: "c1",
        increment,
      })
    ).rejects.toThrow(/not authorized/);
    expect(firestore._writes).toEqual([]);
  });
});

describe("toggleSpacePostLike — a restricted account (S4e)", () => {
  const args = (firestore) => ({
    firestore,
    uid: "alice",
    spaceId: "runners",
    postId: "coach-2026-07-20",
    increment,
    serverTimestamp,
    refuseAdd: true,
  });

  it("may take a like back but not give one", async () => {
    const liking = makeFirestoreStub({
      initial: { [POST]: { authorId: "bob", likeCount: 0 } },
    });
    await expect(toggleSpacePostLike(args(liking))).rejects.toMatchObject({
      code: "account-restricted",
    });
    expect(liking._writes).toEqual([]);

    const unliking = makeFirestoreStub({
      initial: {
        [POST]: { authorId: "bob", likeCount: 1 },
        [LIKE]: { createdAt: 1 },
      },
    });
    expect(await toggleSpacePostLike(args(unliking))).toEqual({
      liked: false,
      postAuthorId: "bob",
    });
  });
});
