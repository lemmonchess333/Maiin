import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  seedFirestore,
  resetFirestore,
  readDoc,
  allPaths,
  writeLog,
  failNextFirestore,
  setSnapshotMetadata,
  unfiredFailures,
  batchLog,
  readsAt,
} from "@/test/firestoreHarness";
import { Timestamp } from "firebase/firestore";

// Mock Firebase modules before importing socialApi
const mockDeleteUser = vi.fn();
// 2026-05-26 audit PR 2 — giveHighFive / addComment / deleteComment
// now route through Cloud Function callables. Provide a stub for
// httpsCallable so the unit tests assert "the callable was invoked
// with the right payload" rather than direct Firestore writes.
const mockCallableInvoke = vi.fn();
const mockHttpsCallable = vi.fn() as ReturnType<typeof vi.fn> &
  ((...args: unknown[]) => unknown);
mockHttpsCallable.mockImplementation(() => mockCallableInvoke);

/**
 * MIGRATED off the inline SDK factory 2026-07-26 (ADR-0009: one fake).
 *
 * It stubbed `doc`/`collection` as `args.join("/")` and asserted call
 * COUNTS — `expect(mockSetDoc).toHaveBeenCalledTimes(2)` for a follow.
 * That says two writes happened; it does not say which two documents,
 * in which direction, or with what content. Both halves of a follow
 * could have landed on the same path and the test would not have moved.
 * Follows are now real documents, asserted by path.
 *
 * The callable stubs stay: `giveHighFive` / `addComment` / `reportContent`
 * route through Cloud Functions, so the callable IS their boundary — the
 * same reasoning that keeps `firestoreWrite` on a spy permanently.
 */
vi.mock("firebase/firestore");

vi.mock("firebase/auth", () => ({
  deleteUser: (...args: unknown[]) => mockDeleteUser(...args),
}));

vi.mock("firebase/functions", () => ({
  getFunctions: vi.fn(() => "mock-functions"),
  httpsCallable: (...args: unknown[]) => mockHttpsCallable(...args),
}));

vi.mock("../firebase", () => ({
  db: "mock-db",
  auth: { currentUser: { uid: "user1" } },
}));

const reported = vi.hoisted(() => vi.fn());
vi.mock("@/lib/errorReporting", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/errorReporting")>()),
  captureError: reported,
}));

import {
  followUser,
  unfollowUser,
  followOrRequest,
  requestFollow,
  acceptFollowRequest,
  declineFollowRequest,
  getFollowRequests,
  isFollowing,
  getFollowCounts,
  giveHighFive,
  setSpacePostLike,
  toggleCommentReaction,
  fetchActivitiesByIds,
  batchGetKudos,
  blockUser,
  unblockUser,
  isBlocked,
  getBlockedUsers,
  reportContent,
  reportRefusal,
  getComments,
  getFeed,
  addSpacePostComment,
  getSpacePostComments,
  SPACE_COMMENTS_PAGE,
  postActivity,
} from "../socialApi";

beforeEach(() => {
  vi.clearAllMocks();
  resetFirestore();
  // Default callable response — tests override via mockCallableInvoke
  // when they care about the server's reply.
  mockCallableInvoke.mockResolvedValue({ data: {} });
  mockHttpsCallable.mockReturnValue(mockCallableInvoke);
});

describe("reportContent", () => {
  const REPORT = {
    targetType: "activity",
    targetId: "act-1",
    category: "other",
    hideFromFeed: true,
    blockAuthor: true,
  } as const;

  it("says what the server hid and blocked with the report", async () => {
    mockCallableInvoke.mockResolvedValue({
      data: { reportId: "r1", hidden: true, blocked: false },
    });
    expect(await reportContent(REPORT)).toEqual({
      hidden: true,
      blocked: false,
    });
    expect(mockCallableInvoke).toHaveBeenCalledWith(REPORT);
  });

  it("takes a server that says nothing of them to have done neither", async () => {
    mockCallableInvoke.mockResolvedValue({ data: { reportId: "r1" } });
    expect(await reportContent(REPORT)).toEqual({
      hidden: false,
      blocked: false,
    });
  });

  it.each([
    ["functions/resource-exhausted", "Too many reports. Try again later."],
    ["functions/failed-precondition", "This can’t be reported any more."],
    ["functions/internal", null],
    ["functions/unavailable", null],
    ["functions/deadline-exceeded", null],
  ])("%s: %s", (code, sentence) => {
    expect(reportRefusal(Object.assign(new Error(), { code }))).toBe(sentence);
  });
  it("is null for an error with no code", () => {
    expect(reportRefusal(new Error("offline"))).toBeNull();
    expect(reportRefusal(null)).toBeNull();
  });
});

/* App Review 1.2: nobody but the author reads a post until the server has.
   The rules take this shape (firestore.heldPosts.rules.test.ts) and the
   trigger publishes it (functions/lib/heldPosts.js). */
describe("postActivity", () => {
  const POST = {
    authorId: "user1",
    authorName: "Sam",
    type: "run",
    runName: "Morning run",
  } as const;

  it.each(["public", "followers"] as const)(
    "asks for the %s audience, and is private until it is given",
    async (visibility) => {
      const id = await postActivity({ ...POST, visibility });
      expect(readDoc(`activities/${id}`)).toMatchObject({
        ...POST,
        visibility: "private",
        requestedVisibility: visibility,
        kudosCount: 0,
        commentCount: 0,
      });
    }
  );

  it("asks for nothing on a private post", async () => {
    const id = await postActivity({ ...POST, visibility: "private" });
    const stored = readDoc(`activities/${id}`);
    expect(stored).toMatchObject({ visibility: "private" });
    expect(stored).not.toHaveProperty("requestedVisibility");
  });

  it("posts for nobody else", async () => {
    await expect(
      postActivity({ ...POST, authorId: "user2", visibility: "public" })
    ).rejects.toThrow("Identity mismatch");
    expect(allPaths()).toEqual([]);
  });
});

describe("followUser", () => {
  it("creates follow documents in both directions", async () => {
    await followUser("user1", "user2");
    // Both directions, by path. The old count-only assertion could not
    // tell two correct writes from two writes to the same document.
    expect(readDoc("following/user1/users/user2")).toBeTruthy();
    expect(readDoc("followers/user2/users/user1")).toBeTruthy();
  });
});

/* Polish2: an account approves each follower unless it turns that off, and
   the rules refuse a direct follow to one that does. The fake has no rules,
   so the refusal is armed the way the SDK reports it. */
describe("followOrRequest", () => {
  it("follows someone who accepts everyone", async () => {
    expect(await followOrRequest("user1", "user2")).toBe("following");
    expect(readDoc("followers/user2/users/user1")).toBeTruthy();
    expect(allPaths()).not.toContain("followRequests/user2/users/user1");
  });

  it("asks someone who approves followers, writing no follow", async () => {
    failNextFirestore("commit", {
      code: "permission-denied",
    });
    expect(await followOrRequest("user1", "user2")).toBe("requested");
    expect(unfiredFailures()).toEqual([]);
    expect(readDoc("followRequests/user2/users/user1")).toBeTruthy();
    expect(allPaths()).not.toContain("following/user1/users/user2");
    expect(allPaths()).not.toContain("followers/user2/users/user1");
  });

  it("is a follow already when they accepted since, and asks nothing", async () => {
    // The rules let nobody write a follow twice, so the follow is refused.
    const edge = { followedAt: Timestamp.fromMillis(1_000), fromRequest: true };
    seedFirestore({
      "following/user1/users/user2": edge,
      "followers/user2/users/user1": edge,
    });
    failNextFirestore("commit", { code: "permission-denied" });
    expect(await followOrRequest("user1", "user2")).toBe("following");
    expect(unfiredFailures()).toEqual([]);
    expect(allPaths()).not.toContain("followRequests/user2/users/user1");
  });

  it("does not turn a failure that may clear into a request", async () => {
    failNextFirestore("commit", {
      code: "unavailable",
    });
    await expect(followOrRequest("user1", "user2")).rejects.toMatchObject({
      code: "unavailable",
    });
    expect(allPaths()).not.toContain("followRequests/user2/users/user1");
  });
});

describe("requestFollow", () => {
  it("counts a request already waiting as asked", async () => {
    // The rules have no update for a request, so a second ask is refused.
    seedFirestore({ "followRequests/user2/users/user1": { requestedAt: 1 } });
    failNextFirestore("setDoc", {
      path: "followRequests/user2/users/user1",
      code: "permission-denied",
    });
    await expect(requestFollow("user1", "user2")).resolves.toBeUndefined();
    expect(unfiredFailures()).toEqual([]);
  });
});

describe("answering a follow request", () => {
  it("accepting writes both follows, from the request, and removes it, in one batch", async () => {
    seedFirestore({ "followRequests/user1/users/user2": { requestedAt: 1 } });
    await acceptFollowRequest("user1", "user2");
    expect(readDoc("following/user2/users/user1")).toMatchObject({
      fromRequest: true,
    });
    expect(readDoc("followers/user1/users/user2")).toMatchObject({
      fromRequest: true,
    });
    expect(allPaths()).not.toContain("followRequests/user1/users/user2");
    expect(batchLog()).toHaveLength(1);
    expect(
      batchLog()[0]
        .map((w) => w.path)
        .sort()
    ).toEqual([
      "followRequests/user1/users/user2",
      "followers/user1/users/user2",
      "following/user2/users/user1",
    ]);
  });

  it("accepting someone who follows already clears their request", async () => {
    seedFirestore({
      "followRequests/user1/users/user2": { requestedAt: 1 },
      "followers/user1/users/user2": { followedAt: 1 },
    });
    failNextFirestore("commit", { code: "permission-denied" });
    await acceptFollowRequest("user1", "user2");
    expect(unfiredFailures()).toEqual([]);
    expect(allPaths()).not.toContain("followRequests/user1/users/user2");
  });

  it("an accept refused for another reason keeps the request", async () => {
    seedFirestore({ "followRequests/user1/users/user2": { requestedAt: 1 } });
    failNextFirestore("commit", { code: "permission-denied" });
    await expect(acceptFollowRequest("user1", "user2")).rejects.toMatchObject({
      code: "permission-denied",
    });
    expect(allPaths()).toContain("followRequests/user1/users/user2");
  });

  it("declining removes the request and writes no follow", async () => {
    seedFirestore({ "followRequests/user1/users/user2": { requestedAt: 1 } });
    await declineFollowRequest("user1", "user2");
    expect(allPaths()).toEqual([]);
  });

  it("lists the requests waiting, newest first, with each asker's name", async () => {
    seedFirestore({
      "followRequests/user1/users/old": {
        requestedAt: Timestamp.fromMillis(1_000),
      },
      "followRequests/user1/users/new": {
        requestedAt: Timestamp.fromMillis(2_000),
      },
      "users/new/public/profile": { displayName: "Maya", photoURL: "p.jpg" },
      // Someone else's request is not listed.
      "followRequests/user3/users/user2": {
        requestedAt: Timestamp.fromMillis(3_000),
      },
    });
    const list = await getFollowRequests("user1");
    expect(list.map((r) => [r.uid, r.displayName])).toEqual([
      ["new", "Maya"],
      ["old", "Athlete"],
    ]);
    expect(list[0].photoURL).toBe("p.jpg");
    expect(list[0].requestedAt?.getTime()).toBe(2_000);
  });
});

describe("unfollowUser", () => {
  it("deletes follow documents in both directions", async () => {
    seedFirestore({
      "following/user1/users/user2": { createdAt: 1 },
      "followers/user2/users/user1": { createdAt: 1 },
    });
    await unfollowUser("user1", "user2");
    expect(readDoc("following/user1/users/user2")).toBeUndefined();
    expect(readDoc("followers/user2/users/user1")).toBeUndefined();
  });
});

describe("isFollowing", () => {
  it("returns true when document exists", async () => {
    seedFirestore({ "following/user1/users/user2": { createdAt: 1 } });
    const result = await isFollowing("user1", "user2");
    expect(result).toBe(true);
  });

  it("returns false when document does not exist", async () => {
    const result = await isFollowing("user1", "user2");
    expect(result).toBe(false);
  });
});

describe("getFollowCounts", () => {
  /** `n` edges in one of `uid`'s lists, and one in someone else's. */
  function list(kind: "followers" | "following", uid: string, n: number) {
    const tree: Record<string, Record<string, unknown>> = {};
    for (let i = 0; i < n; i++) tree[`${kind}/${uid}/users/f${i}`] = { i };
    // Someone ELSE'S edge must not be counted: the collection path is the
    // whole contract, and a stubbed `{ size }` says nothing about which
    // collection was read.
    tree[`${kind}/other/users/x`] = { i: -1 };
    return tree;
  }

  it("reads someone else's from the server's count, and nobody's lists", async () => {
    seedFirestore({
      "followCounts/user1": { followers: 1284, following: 37 },
      // The lists disagree on purpose: they are not what is read.
      ...list("followers", "user1", 3),
      ...list("following", "user1", 2),
    });
    expect(await getFollowCounts("user1", false)).toEqual({
      followers: 1284,
      following: 37,
    });
    expect(readsAt("followers/user1/users")).toHaveLength(0);
    expect(readsAt("following/user1/users")).toHaveLength(0);
  });

  it("counts the list for a side the server has not counted yet", async () => {
    seedFirestore({
      "followCounts/user1": { followers: 5 },
      ...list("following", "user1", 10),
    });
    expect(await getFollowCounts("user1", false)).toEqual({
      followers: 5,
      following: 10,
    });
  });

  it("counts both lists for an account with no stored count", async () => {
    seedFirestore({
      ...list("followers", "user1", 42),
      ...list("following", "user1", 10),
    });
    expect(await getFollowCounts("user1", false)).toEqual({
      followers: 42,
      following: 10,
    });
  });

  it("reads a side it is refused as 0: the lists are closed and everyone was counted", async () => {
    seedFirestore({
      "followCounts/user1": { followers: 5 },
      ...list("following", "user1", 10),
    });
    failNextFirestore("getCount", {
      path: "following/user1/users",
      code: "permission-denied",
    });
    expect(await getFollowCounts("user1", false)).toEqual({
      followers: 5,
      following: 0,
    });
    expect(unfiredFailures()).toEqual([]);
  });

  it("an account with no stored count, once the lists are closed, is 0 and 0", async () => {
    seedFirestore({ ...list("followers", "user1", 3) });
    failNextFirestore("getCount", { code: "permission-denied", times: 2 });
    expect(await getFollowCounts("user1", false)).toEqual({
      followers: 0,
      following: 0,
    });
    expect(unfiredFailures()).toEqual([]);
  });

  it("a count that fails for any other reason is a failure, not 0", async () => {
    seedFirestore({ "followCounts/user1": { followers: 5 } });
    failNextFirestore("getCount", {
      path: "following/user1/users",
      code: "unavailable",
    });
    await expect(getFollowCounts("user1", false)).rejects.toMatchObject({
      code: "unavailable",
    });
  });

  it("your own counts refused is a failure: your lists are always yours", async () => {
    seedFirestore({ ...list("followers", "me", 2) });
    failNextFirestore("getCount", { code: "permission-denied" });
    await expect(getFollowCounts("me", true)).rejects.toMatchObject({
      code: "permission-denied",
    });
  });

  it("takes a stored 0 as counted, not as missing", async () => {
    seedFirestore({
      "followCounts/user1": { followers: 0, following: 0 },
      ...list("followers", "user1", 4),
    });
    expect(await getFollowCounts("user1", false)).toEqual({
      followers: 0,
      following: 0,
    });
  });

  it("does not trust a stored value that is not a count", async () => {
    seedFirestore({
      "followCounts/user1": { followers: "many", following: -3 },
      ...list("followers", "user1", 2),
      ...list("following", "user1", 1),
    });
    expect(await getFollowCounts("user1", false)).toEqual({
      followers: 2,
      following: 1,
    });
  });

  it("counts your own lists, which are right the moment you follow someone", async () => {
    seedFirestore({
      // The server's copy trails a follow made a moment ago.
      "followCounts/me": { followers: 1, following: 1 },
      ...list("followers", "me", 2),
      ...list("following", "me", 3),
    });
    expect(await getFollowCounts("me", true)).toEqual({
      followers: 2,
      following: 3,
    });
    expect(readsAt("followCounts/me")).toHaveLength(0);
  });
});

describe("giveHighFive", () => {
  // 2026-05-26 audit PR 2 (finding #2) — giving props invokes
  // `toggleKudosCallable`. The server writes the kudos doc and the
  // activity counter atomically; the client just relays the user
  // intent + receives the resulting `kudosed` boolean.
  it("routes to the toggleKudosCallable Cloud Function with the activity id", async () => {
    mockCallableInvoke.mockResolvedValue({ data: { kudosed: true } });
    await giveHighFive("activity1", "user1");
    expect(mockHttpsCallable).toHaveBeenCalledWith(
      "mock-functions",
      "toggleKudosCallable"
    );
    expect(mockCallableInvoke).toHaveBeenCalledWith({
      activityId: "activity1",
      giveOnly: true,
    });
  });

  it("asks only to give, with the giver's name", async () => {
    mockCallableInvoke.mockResolvedValue({ data: { kudosed: true } });
    await expect(
      giveHighFive("activity1", "user1", { fromName: "Mia" })
    ).resolves.toBe(true);
    expect(mockHttpsCallable).toHaveBeenCalledWith(
      "mock-functions",
      "toggleKudosCallable"
    );
    expect(mockCallableInvoke).toHaveBeenCalledWith({
      activityId: "activity1",
      giveOnly: true,
      fromName: "Mia",
    });
    expect(writeLog()).toEqual([]);
  });

  it("returns false when the server reports kudos were removed", async () => {
    mockCallableInvoke.mockResolvedValue({ data: { kudosed: false } });
    const result = await giveHighFive("activity1", "user1");
    expect(result).toBe(false);
    // Client must NOT touch Firestore directly — that path is denied
    // at the rules layer post-PR-2 (audit finding #2). Asserted against
    // the real write log, so any operation counts, not just the three
    // the old suite spied on.
    expect(writeLog()).toEqual([]);
  });

  it("returns true when the server reports kudos were added", async () => {
    mockCallableInvoke.mockResolvedValue({ data: { kudosed: true } });
    const result = await giveHighFive("activity1", "user1");
    expect(result).toBe(true);
    // Packet 14: the callable is the only writer. Asserted against the
    // real write log, so ANY direct write shows up — not just the three
    // operations the old suite happened to spy on.
    expect(writeLog()).toEqual([]);
  });

  it("throws an identity mismatch before invoking the callable", async () => {
    await expect(giveHighFive("activity1", "someone-else")).rejects.toThrow(
      /identity mismatch/i
    );
    expect(mockHttpsCallable).not.toHaveBeenCalled();
    expect(mockCallableInvoke).not.toHaveBeenCalled();
  });
});

describe("setSpacePostLike", () => {
  it.each([true, false])("asks for the state it is given: %s", async (want) => {
    mockCallableInvoke.mockResolvedValue({ data: { liked: want } });
    await expect(
      setSpacePostLike("runners", "p1", want, { fromName: "Mia" })
    ).resolves.toBe(want);
    expect(mockHttpsCallable).toHaveBeenCalledWith(
      "mock-functions",
      "toggleSpacePostLikeCallable"
    );
    expect(mockCallableInvoke).toHaveBeenCalledWith({
      spaceId: "runners",
      postId: "p1",
      liked: want,
      fromName: "Mia",
    });
    expect(writeLog()).toEqual([]);
  });
});

describe("toggleCommentReaction", () => {
  it.each([true, false])("asks for the state it is given: %s", async (want) => {
    mockCallableInvoke.mockResolvedValue({ data: { reacted: want, count: 1 } });
    await expect(
      toggleCommentReaction("a1", "c1", "fire", want)
    ).resolves.toEqual({ reacted: want, count: 1 });
    expect(mockHttpsCallable.mock.calls[0][1]).toBe(
      "toggleCommentReactionCallable"
    );
    expect(mockCallableInvoke).toHaveBeenCalledWith({
      activityId: "a1",
      commentId: "c1",
      reaction: "fire",
      reacted: want,
    });
  });
});

describe("getFeed — only safe indexes", () => {
  it("paginates current indexes while excluding legacy rows and other accounts", async () => {
    const current = (createdAt: number) => ({
      schemaVersion: 2,
      activityId: `act${createdAt}`,
      authorId: "friend",
      createdAt: Timestamp.fromMillis(createdAt),
    });
    seedFirestore({
      "feeds/user1/items/new": current(3),
      "feeds/user1/items/old": current(1),
      "feeds/user1/items/legacy": {
        activityId: "private",
        summary: "private session",
        createdAt: Timestamp.fromMillis(4),
      },
      "feeds/other/items/unrelated": current(5),
    });
    const first = await getFeed("user1", 1);
    expect(first.items.map((row) => row.id)).toEqual(["new"]);
    const second = await getFeed("user1", 1, first.lastDoc);
    expect(second.items.map((row) => row.id)).toEqual(["old"]);
  });
});

describe("fetchActivitiesByIds", () => {
  it("returns empty object for empty input", async () => {
    const result = await fetchActivitiesByIds([]);
    expect(result).toEqual({});
  });

  it("fetches activities and returns by id", async () => {
    seedFirestore({ "activities/act1": { type: "workout" } });
    const result = await fetchActivitiesByIds(["act1"]);
    expect(result.act1).toBeDefined();
    expect(result.act1.type).toBe("workout");
  });

  it("skips non-existent activities", async () => {
    const result = await fetchActivitiesByIds(["act1"]);
    expect(Object.keys(result)).toHaveLength(0);
  });

  it("skips a post the rules refuse and keeps the rest of the page", async () => {
    // The activities read rule reads the post's own fields, so reading a
    // deleted post (a feed copy the delete trigger has not reached yet) is
    // refused rather than answered as missing. One refused post must not
    // take the author's and every follower's Following page down with it.
    seedFirestore({
      "activities/act1": { type: "workout" },
      "activities/act2": { type: "run" },
    });
    failNextFirestore("getDoc", {
      path: "activities/act2",
      code: "permission-denied",
    });
    const result = await fetchActivitiesByIds(["act1", "act2"]);
    expect(result.act1?.type).toBe("workout");
    expect(result.act2).toBeUndefined();
  });

  it("still fails on an error that is not a refusal", async () => {
    seedFirestore({ "activities/act1": { type: "workout" } });
    failNextFirestore("getDoc", {
      path: "activities/act1",
      code: "unavailable",
    });
    await expect(fetchActivitiesByIds(["act1"])).rejects.toMatchObject({
      code: "unavailable",
    });
  });
});

describe("batchGetKudos", () => {
  it("returns empty object for empty input", async () => {
    expect(await batchGetKudos([], "user1")).toEqual({});
  });

  it("returns empty object for empty userId", async () => {
    expect(await batchGetKudos(["act1"], "")).toEqual({});
  });

  it("returns kudos status per activity", async () => {
    seedFirestore({
      "kudos/act1/users/user1": { at: 1 },
      "kudos/act2/users/user1": { at: 1 },
    });
    const result = await batchGetKudos(["act1", "act2"], "user1");
    expect(result.act1).toBe(true);
    expect(result.act2).toBe(true);
  });

  it("treats a permission-denied child read as not-liked and keeps the rest (packet 13)", async () => {
    // act2's parent activity became inaccessible → its kudos child read is
    // denied. That must NOT fail the whole batch; only act2 becomes false.
    seedFirestore({
      "kudos/act1/users/user1": { at: 1 },
      "kudos/act2/users/user1": { at: 1 },
    });
    failNextFirestore("getDoc", {
      path: "kudos/act2/users/user1",
      code: "permission-denied",
    });
    const result = await batchGetKudos(["act1", "act2"], "user1");
    expect(result.act1).toBe(true);
    expect(result.act2).toBe(false);
  });

  it("rethrows a non-permission-denied error", async () => {
    failNextFirestore("getDoc", {
      path: "kudos/act1/users/user1",
      code: "unavailable",
    });
    await expect(batchGetKudos(["act1"], "user1")).rejects.toMatchObject({
      code: "unavailable",
    });
  });
});

describe("reportContent (packet 14 — callable-only)", () => {
  it("routes to the createReport callable with the safe payload and no direct write", async () => {
    mockCallableInvoke.mockResolvedValue({ data: { reportId: "r1" } });
    await reportContent({
      targetType: "activity",
      targetId: "act1",
      category: "harassment",
      freeformNote: "bad",
    });
    expect(mockHttpsCallable).toHaveBeenCalledWith(
      "mock-functions",
      "createReport"
    );
    expect(mockCallableInvoke).toHaveBeenCalledWith({
      targetType: "activity",
      targetId: "act1",
      category: "harassment",
      freeformNote: "bad",
    });
    // No direct Firestore write — the report goes through the callable.
    // Against the real write log, so any write of any kind is caught.
    expect(writeLog()).toEqual([]);
  });
});

describe("blockUser", () => {
  it("creates block doc and removes follow relationships", async () => {
    // A pre-existing follow in BOTH directions, so "removes follow
    // relationships" has something real to remove. The old count-only
    // assertion (1 set, 4 deletes) passed without any follow existing.
    seedFirestore({
      "following/user1/users/user2": { at: 1 },
      "followers/user1/users/user2": { at: 1 },
      "following/user2/users/user1": { at: 1 },
      "followers/user2/users/user1": { at: 1 },
      // An unrelated follow that must SURVIVE the block.
      "following/user1/users/user3": { at: 1 },
      // A request either way goes too (Polish2).
      "followRequests/user1/users/user2": { requestedAt: 1 },
      "followRequests/user2/users/user1": { requestedAt: 1 },
    });
    await blockUser("user1", "user2");

    expect(readDoc("blocks/user1/users/user2")).toBeTruthy();
    for (const p of [
      "following/user1/users/user2",
      "followers/user1/users/user2",
      "following/user2/users/user1",
      "followers/user2/users/user1",
      "followRequests/user1/users/user2",
      "followRequests/user2/users/user1",
    ]) {
      expect(allPaths(), p).not.toContain(p);
    }
    expect(readDoc("following/user1/users/user3")).toBeTruthy();
  });
});

describe("blockUser — an edge that could not be removed", () => {
  it("still blocks, removes the rest, and reports the one that stayed", async () => {
    seedFirestore({
      "followers/user1/users/user2": { at: 1 },
      "following/user2/users/user1": { at: 1 },
    });
    failNextFirestore("deleteDoc", { path: "followers/user1/users/user2" });

    await expect(blockUser("user1", "user2")).resolves.toBeUndefined();

    expect(unfiredFailures()).toEqual([]);
    expect(readDoc("blocks/user1/users/user2")).toBeTruthy();
    expect(allPaths()).not.toContain("following/user2/users/user1");
    expect(reported).toHaveBeenCalledTimes(1);
    expect(reported).toHaveBeenCalledWith(
      expect.any(Error),
      "network",
      expect.objectContaining({
        action: "blockUser",
        path: "followers/user1/users/user2",
      })
    );
  });
});

describe("unblockUser", () => {
  it("deletes the block document", async () => {
    seedFirestore({ "blocks/user1/users/user2": { at: 1 } });
    await unblockUser("user1", "user2");
    expect(readDoc("blocks/user1/users/user2")).toBeUndefined();
  });
});

describe("isBlocked", () => {
  it("returns true when blocked", async () => {
    seedFirestore({ "blocks/user1/users/user2": { at: 1 } });
    expect(await isBlocked("user1", "user2")).toBe(true);
  });

  it("returns false when not blocked", async () => {
    // Blocked by someone else, and blocking someone else — neither
    // means user1 blocked user2. Direction is the whole contract.
    seedFirestore({
      "blocks/user2/users/user1": { at: 1 },
      "blocks/user1/users/user3": { at: 1 },
    });
    expect(await isBlocked("user1", "user2")).toBe(false);
  });
});

describe("getBlockedUsers", () => {
  it("returns list of blocked user IDs", async () => {
    seedFirestore({
      "blocks/user1/users/blocked1": { at: 1 },
      "blocks/user1/users/blocked2": { at: 2 },
      "blocks/other/users/nope": { at: 3 },
    });
    const result = await getBlockedUsers("user1");
    expect(result.sort()).toEqual(["blocked1", "blocked2"]);
  });
});

/* Offline, getDocs answers from the device's cache and does not fail. The
   comment sheet says "Couldn't load comments" only when getComments
   rejects, so an empty answer from the cache has to reject, or a thread
   never opened on this phone reads as "No comments yet". */
describe("addSpacePostComment", () => {
  it("sends the press's own id, and hands back whether it had already posted", async () => {
    mockCallableInvoke.mockResolvedValue({
      data: { commentId: "c9", alreadyPosted: true },
    });
    expect(
      await addSpacePostComment(
        "runners",
        "p1",
        "Nice one",
        "Ann",
        undefined,
        "press-1234567890"
      )
    ).toEqual({ commentId: "c9", alreadyPosted: true });
    expect(mockHttpsCallable.mock.calls[0][1]).toBe(
      "addSpacePostCommentCallable"
    );
    expect(mockCallableInvoke).toHaveBeenCalledWith({
      spaceId: "runners",
      postId: "p1",
      text: "Nice one",
      clientId: "press-1234567890",
      authorName: "Ann",
    });
  });
});

describe("getComments", () => {
  it("reads the thread newest first", async () => {
    seedFirestore({
      "comments/a1/items/c1": { text: "First", createdAt: 1 },
      "comments/a1/items/c2": { text: "Second", createdAt: 2 },
    });
    const result = await getComments("a1");
    expect(result.comments.map((c) => c.id)).toEqual(["c2", "c1"]);
    expect(result.hasMore).toBe(false);
  });

  it("says an empty thread is empty when the server answered", async () => {
    const result = await getComments("a1");
    expect(result.comments).toEqual([]);
  });

  it("fails when there is no connection and nothing cached, rather than reading as empty", async () => {
    setSnapshotMetadata("comments/a1/items", { fromCache: true });
    await expect(getComments("a1")).rejects.toThrow();
  });

  it("shows what the cache holds for a thread read before", async () => {
    seedFirestore({ "comments/a1/items/c1": { text: "Cached", createdAt: 1 } });
    setSnapshotMetadata("comments/a1/items", { fromCache: true });
    const result = await getComments("a1");
    expect(result.comments.map((c) => c.id)).toEqual(["c1"]);
  });
});

/* The sheet read the 50 OLDEST, so the 51st comment on a busy post, the one
   a notice had just opened, was never on screen. */
describe("getSpacePostComments", () => {
  const seedComments = (count: number) =>
    seedFirestore(
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [
          `spaces/s1/posts/p1/comments/c${i}`,
          { text: `n${i}`, createdAt: Timestamp.fromMillis(1_000 + i) },
        ])
      )
    );
  const numbers = (page: { comments: { text: string }[] }) =>
    page.comments.map((c) => Number(c.text.slice(1)));

  // Every count around a page's edge, and one well past two pages.
  it.each([1, 49, 50, 51, 100, 101, 120])(
    "reads %i comments newest page first, each once and in order",
    async (count) => {
      seedComments(count);
      const first = await getSpacePostComments("s1", "p1");
      expect(numbers(first).at(-1)).toBe(count - 1);
      expect(first.comments).toHaveLength(Math.min(count, SPACE_COMMENTS_PAGE));
      let listed = numbers(first);
      let page = first;
      while (page.earlier) {
        page = await getSpacePostComments("s1", "p1", page.earlier);
        expect(page.comments.length).toBeGreaterThan(0);
        listed = [...numbers(page), ...listed];
      }
      expect(listed).toEqual(Array.from({ length: count }, (_, i) => i));
    }
  );

  it("says a post with none has none, and that an unread cache failed", async () => {
    expect(await getSpacePostComments("s1", "p1")).toEqual({
      comments: [],
      earlier: null,
    });
    setSnapshotMetadata("spaces/s1/posts/p1/comments", {
      fromCache: true,
    });
    await expect(getSpacePostComments("s1", "p1")).rejects.toThrow(
      /no connection/
    );
  });
});
