/**
 * useUserProfileData — everything the profile page reads, for one
 * (viewer, profile) pair. Firestore runs on the one fake (ADR-0009); the
 * fake applies no rules, so which visibilities a profile may ask for is
 * pinned on `profilePostVisibilities` here and in firestore.rules.test.ts
 * ("profile:" cases), where the refusal itself lives.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
const counts = vi.hoisted(() => ({
  followers: 2,
  fail: null as { code: string } | null,
  asked: [] as [string, boolean][],
}));
vi.mock("@/lib/socialApi", () => ({
  getFollowCounts: async (uid: string, own: boolean) => {
    counts.asked.push([uid, own]);
    if (counts.fail) throw counts.fail;
    return { followers: counts.followers, following: 1 };
  },
  batchGetKudos: async (ids: string[]) =>
    Object.fromEntries(ids.map((id) => [id, id === "liked"])),
}));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

import {
  profilePostVisibilities,
  useUserProfileData,
  PROFILE_BADGES_SHOWN,
} from "../useUserProfileData";
import {
  deferReads,
  failNextFirestore,
  pendingReads,
  rejectRead,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { logger } from "@/lib/logger";
import { localDateString } from "@/lib/dateHelpers";

const post = (
  id: string,
  createdAt: number,
  visibility = "public",
  authorId = "alice"
) => ({
  [`activities/${id}`]: {
    authorId,
    authorName: authorId,
    type: "run",
    visibility,
    createdAt,
  },
});

beforeEach(() => {
  resetFirestore();
  counts.followers = 2;
  counts.fail = null;
  counts.asked = [];
  vi.mocked(logger.warn).mockClear();
});

async function settled(uid: string, viewer: string | null) {
  const hook = renderHook(() => useUserProfileData(uid, viewer));
  await waitFor(() => expect(hook.result.current.status).not.toBe("loading"));
  await waitFor(() => expect(hook.result.current.postsLoading).toBe(false));
  return hook;
}

describe("useUserProfileData — someone else's profile", () => {
  it("names them from the public profile and lists posts newest first, liked state included", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice", currentStreak: 5 },
      ...post("old", 1),
      ...post("liked", 3),
      ...post("fol", 2, "followers"),
      ...post("bob", 9, "public", "bob"),
    });
    const { result } = await settled("alice", "viewer");
    expect(result.current.status).toBe("ready");
    expect(result.current.identity).toEqual({ displayName: "Alice" });
    expect(result.current.streak).toBe(5);
    expect(result.current.posts.map((p) => p.id)).toEqual([
      "liked",
      "fol",
      "old",
    ]);
    expect(result.current.posts.map((p) => p.liked)).toEqual([
      true,
      false,
      false,
    ]);
    await waitFor(() => expect(result.current.followers).toBe(2));
    expect(result.current.followingCount).toBe(1);
  });

  it("shows a lapsed streak as 0, not what it was when they stopped", async () => {
    // Derived from the clock: a week ago is lapsed whatever today is.
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    seedFirestore({
      "users/alice/public/profile": {
        displayName: "Alice",
        currentStreak: 40,
        lastActiveDate: localDateString(weekAgo),
      },
    });
    const { result } = await settled("alice", "viewer");
    expect(result.current.streak).toBe(0);
  });

  it("shows their newest badges from the public summary, at most four", async () => {
    seedFirestore({
      "users/alice/public/profile": {
        displayName: "Alice",
        badgeSummary: {
          earnedMap: {
            first_step: "2026-01-01",
            first_5k: "2026-02-01",
            "10k_club": "2026-03-01",
            first_pr: "2026-04-01",
            week_warrior: "2026-05-01",
            not_a_badge: "2026-06-01",
          },
        },
      },
    });
    const { result } = await settled("alice", "viewer");
    expect(result.current.badges.map((b) => b.id)).toEqual([
      "week_warrior",
      "first_pr",
      "10k_club",
      "first_5k",
    ]);
    expect(PROFILE_BADGES_SHOWN).toBe(4);
  });

  /* The summary is written by its owner's app and read by everyone else.
     The rules bound its size, not each value's type, and sorting called
     localeCompare on a number. */
  it("leaves out a badge whose date is not a string, rather than failing", async () => {
    seedFirestore({
      "users/alice/public/profile": {
        displayName: "Alice",
        badgeSummary: {
          earnedMap: {
            first_step: "2026-01-01",
            first_5k: 20260201,
            "10k_club": true,
            first_pr: "2026-04-01",
          },
        },
      },
    });
    const { result } = await settled("alice", "viewer");
    expect(result.current.badges.map((b) => b.id)).toEqual([
      "first_pr",
      "first_step",
    ]);
  });

  it("asks for public and followers-only posts in separate queries", () => {
    expect(profilePostVisibilities(false)).toEqual(["public", "followers"]);
  });

  it("lists the public posts when the rules refuse a non-follower the followers-only query", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      ...post("pub", 2),
      ...post("fol", 3, "followers"),
    });
    vi.mocked(logger.warn).mockClear();
    deferReads();
    const { result } = renderHook(() => useUserProfileData("alice", "viewer"));
    await waitFor(() =>
      expect(pendingReads().filter((p) => p === "activities")).toHaveLength(2)
    );
    // The followers-only query is the second; firestore.rules refuses it
    // to anyone who doesn't follow her (the "profile:" rules cases).
    expect(
      rejectRead(pendingReads().lastIndexOf("activities"), "permission-denied")
    ).toBe(true);
    resumeReads();
    releaseAllReads();
    await waitFor(() => expect(result.current.postsLoading).toBe(false));
    expect(result.current.status).toBe("ready");
    expect(result.current.posts.map((p) => p.id)).toEqual(["pub"]);
    expect(vi.mocked(logger.warn)).not.toHaveBeenCalled();
  });
});

describe("useUserProfileData — your own profile", () => {
  it("names you from your own document and leaves private sessions out", async () => {
    seedFirestore({
      "users/alice": { displayName: "Alice A", photoURL: "https://x/p.jpg" },
      "users/alice/public/profile": { displayName: "Alice" },
      "users/alice/streaks/data": { badges: { first_pr: "2026-04-01" } },
      ...post("pub", 3),
      ...post("fol", 2, "followers"),
      ...post("priv", 1, "private"),
    });
    const { result } = await settled("alice", "alice");
    expect(result.current.identity).toEqual({
      displayName: "Alice A",
      photoURL: "https://x/p.jpg",
    });
    expect(result.current.posts.map((p) => p.id)).toEqual(["pub", "fol"]);
    await waitFor(() =>
      expect(result.current.badges.map((b) => b.id)).toEqual(["first_pr"])
    );
  });

  it("asks for both kinds in one query, and never private", () => {
    expect(profilePostVisibilities(true)).toEqual([["public", "followers"]]);
  });
});

describe("useUserProfileData — when there is nothing to show", () => {
  it("a profile with no document is missing, not loading forever", async () => {
    const { result } = await settled("ghost", "viewer");
    expect(result.current.status).toBe("missing");
    expect(result.current.identity).toBeNull();
  });

  it("a failed read is an error, and a retry can recover", async () => {
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    failNextFirestore("getDoc", {
      path: "users/alice/public/profile",
      code: "unavailable",
    });
    const { result } = await settled("alice", "viewer");
    expect(result.current.status).toBe("error");
    expect(unfiredFailures()).toEqual([]);
    act(() => result.current.retry());
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current.status).toBe("ready"));
  });
});

describe("useUserProfileData — follow counts", () => {
  it("asks for someone else's counts as theirs, and your own as your own", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      "users/me": { displayName: "Me" },
      "users/me/public/profile": { displayName: "Me" },
    });
    const theirs = await settled("alice", "me");
    await waitFor(() => expect(theirs.result.current.followers).toBe(2));
    expect(theirs.result.current.followingCount).toBe(1);
    await settled("me", "me");
    expect(counts.asked).toEqual([
      ["alice", false],
      ["me", true],
    ]);
  });

  it("a failed read says so, and is logged", async () => {
    counts.fail = { code: "unavailable" };
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    const { result } = await settled("alice", "viewer");
    await waitFor(() => expect(result.current.countsFailed).toBe(true));
    expect(logger.warn).toHaveBeenCalledWith(
      "[profile] follow counts read failed for alice",
      counts.fail
    );
  });

  it("counts the rules refuse a blocked reader are not logged as a failure", async () => {
    counts.fail = { code: "permission-denied" };
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    const { result } = await settled("alice", "viewer");
    await waitFor(() => expect(result.current.countsFailed).toBe(true));
    expect(logger.warn).not.toHaveBeenCalledWith(
      "[profile] follow counts read failed for alice",
      expect.anything()
    );
  });

  it("your own counts refused is still worth a warning", async () => {
    counts.fail = { code: "permission-denied" };
    seedFirestore({
      "users/me": { displayName: "Me" },
      "users/me/public/profile": { displayName: "Me" },
    });
    const { result } = await settled("me", "me");
    await waitFor(() => expect(result.current.countsFailed).toBe(true));
    expect(logger.warn).toHaveBeenCalledWith(
      "[profile] follow counts read failed for me",
      counts.fail
    );
  });
});

describe("useUserProfileData — following from the page", () => {
  it("moves the follower count at once, never below zero", async () => {
    counts.followers = 0;
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    const { result } = await settled("alice", "viewer");
    await waitFor(() => expect(result.current.followers).toBe(0));
    act(() => result.current.adjustFollowers(-1));
    expect(result.current.followers).toBe(0);
    act(() => result.current.adjustFollowers(1));
    expect(result.current.followers).toBe(1);
  });

  it("reads the count again for a request they had accepted already", async () => {
    seedFirestore({
      "users/alice/public/profile": { displayName: "Alice" },
      "users/bob/public/profile": { displayName: "Bob" },
    });
    const { result, rerender } = renderHook(
      ({ uid }) => useUserProfileData(uid, "viewer"),
      { initialProps: { uid: "alice" } }
    );
    await waitFor(() => expect(result.current.followers).toBe(2));
    counts.followers = 3;
    const recount = result.current.recountFollowers;
    act(() => recount());
    await waitFor(() => expect(result.current.followers).toBe(3));

    // An answer that lands on the next person's page is not theirs.
    counts.followers = 8;
    rerender({ uid: "bob" });
    await waitFor(() => expect(result.current.followers).toBe(8));
    counts.followers = 1;
    await act(async () => recount());
    expect(result.current.followers).toBe(8);
  });
});

describe("useUserProfileData — the trophy case (Soc15)", () => {
  const medalLine = (over: Record<string, unknown> = {}) => ({
    tier: "gold",
    name: "November Mileage",
    metric: "total_km",
    type: "monthly",
    value: 52.4,
    goal: 50,
    startDate: "2026-11-01",
    endDate: "2026-12-01",
    ...over,
  });

  it("reads someone else's medals from their public summary, newest first, skipping a line that is not one", async () => {
    seedFirestore({
      "users/alice/public/profile": {
        displayName: "Alice",
        medalSummary: {
          "monthly-2026-10-01": medalLine({
            name: "October Mileage",
            startDate: "2026-10-01",
            endDate: "2026-11-01",
          }),
          "monthly-2026-11-01": medalLine(),
          junk: { tier: "platinum" },
        },
      },
    });
    const { result } = await settled("alice", "viewer");
    expect(result.current.medals?.map((m) => m.challengeId)).toEqual([
      "monthly-2026-11-01",
      "monthly-2026-10-01",
    ]);
  });

  it("reads your own medals from the same public summary", async () => {
    seedFirestore({
      "users/me": { displayName: "Me" },
      "users/me/public/profile": {
        displayName: "Me",
        medalSummary: { "monthly-2026-11-01": medalLine() },
      },
    });
    const { result } = await settled("me", "me");
    expect(result.current.medals).toHaveLength(1);
  });

  it("holds no medals for a profile without a summary", async () => {
    seedFirestore({ "users/alice/public/profile": { displayName: "Alice" } });
    const { result } = await settled("alice", "viewer");
    expect(result.current.medals).toEqual([]);
  });

  it("knows no medals when the public read failed, rather than none", async () => {
    seedFirestore({ "users/me": { displayName: "Me" } });
    failNextFirestore("getDoc", {
      path: "users/me/public/profile",
      code: "unavailable",
    });
    const { result } = await settled("me", "me");
    expect(result.current.status).toBe("ready");
    expect(result.current.medals).toBeNull();
    expect(unfiredFailures()).toEqual([]);
  });
});
