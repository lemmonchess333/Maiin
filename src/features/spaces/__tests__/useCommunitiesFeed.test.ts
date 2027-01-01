/**
 * useCommunitiesFeed — Feed → "Spaces" (SOC-P3a): the posts of
 * the spaces you joined, in one stream, newest first.
 *
 * On the one Firestore fake (ADR-0009). Posts are seeded as
 * SpacePostComposer writes them, with a Timestamp `createdAt` (the field
 * the query orders by); the coach post is shaped as the retired Monday
 * job wrote it, under its "tropos-coach" author id.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
const authState = vi.hoisted(() => ({ uid: "me" }));
vi.mock("@/lib/auth", () => ({ useUid: () => authState.uid }));

import { Timestamp } from "firebase/firestore";
import { useCommunitiesFeed } from "../useCommunitiesFeed";
import {
  deferReads,
  failNextFirestore,
  releaseAllReads,
  resetFirestore,
  resumeReads,
  seedFirestore,
  setSnapshotMetadata,
} from "@/test/firestoreHarness";
import { __resetFeedSnapshotsForTests } from "@/lib/feedSnapshots";

/** Hours before now: derived from the clock, so every CI run sees the
 *  same order. */
const hoursAgo = (h: number) => Timestamp.fromMillis(Date.now() - h * 3.6e6);

function memberPost(authorName: string, body: string, h: number) {
  return {
    authorId: `${authorName.toLowerCase()}-uid`,
    authorName,
    body,
    likeCount: 0,
    commentCount: 0,
    createdAt: hoursAgo(h),
  };
}

const COACH_POST = {
  authorId: "tropos-coach",
  authorName: "Tropos Coach",
  title: "What's your week one win?",
  body: "New week, clean slate.",
  official: true,
  likeCount: 0,
  commentCount: 0,
  createdAt: hoursAgo(1),
};

beforeEach(() => {
  resetFirestore();
  // The kept reads are the session's; each test is a session.
  __resetFeedSnapshotsForTests();
  authState.uid = "me";
});
afterEach(cleanup);

/** What the stream shows, as `space/post` keys in order. */
const keys = (items: { spaceId: string; postId: string }[]) =>
  items.map((i) => `${i.spaceId}/${i.postId}`);

describe("useCommunitiesFeed", () => {
  it("leaves out the old coach posts and keeps the members' posts", async () => {
    seedFirestore({
      "spaces/runners/posts/coach-2026-09-21": COACH_POST,
      "spaces/runners/posts/p1": memberPost("Priya", "First 10K done.", 2),
    });
    const { result } = renderHook(() => useCommunitiesFeed(true, ["runners"]));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    expect(keys(result.current.items)).toEqual(["runners/p1"]);
    expect(result.current.items[0].post.authorName).toBe("Priya");
  });

  it("puts two spaces' posts in one stream, newest first", async () => {
    seedFirestore({
      "spaces/runners/posts/old": memberPost("Priya", "Long run.", 30),
      "spaces/runners/posts/new": memberPost("Sam", "Track night.", 1),
      "spaces/lifters/posts/mid": memberPost("Jo", "Deadlift PR.", 5),
    });
    const { result } = renderHook(() =>
      useCommunitiesFeed(true, ["runners", "lifters"])
    );
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    expect(keys(result.current.items)).toEqual([
      "runners/new",
      "lifters/mid",
      "runners/old",
    ]);
  });

  it("with spaces joined and nothing posted, settles on an empty stream", async () => {
    seedFirestore({ "spaces/runners/members/me": { uid: "me" } });
    const { result } = renderHook(() =>
      useCommunitiesFeed(true, ["runners", "lifters"])
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toEqual([]);
  });

  it("refresh reads the stream again and shows what was posted since", async () => {
    seedFirestore({
      "spaces/runners/posts/p1": memberPost("Priya", "First 10K done.", 2),
    });
    const { result } = renderHook(() => useCommunitiesFeed(true, ["runners"]));
    await waitFor(() => expect(result.current.items).toHaveLength(1));

    seedFirestore({
      "spaces/runners/posts/p2": memberPost("Sam", "Easy 5K.", 0),
    });
    await act(async () => {
      await result.current.refresh();
    });
    expect(keys(result.current.items)).toEqual(["runners/p2", "runners/p1"]);
  });

  it("clears the visible cache and rereads when the account changes", async () => {
    seedFirestore({
      "spaces/runners/posts/p1": memberPost("Priya", "First 10K done.", 2),
    });
    const { result, rerender } = renderHook(() =>
      useCommunitiesFeed(true, ["runners"])
    );
    await waitFor(() =>
      expect(keys(result.current.items)).toEqual(["runners/p1"])
    );
    const staleRemove = result.current.remove;

    seedFirestore({
      "spaces/runners/posts/p2": memberPost("Sam", "Easy 5K.", 0),
    });
    authState.uid = "other";
    rerender();
    expect(result.current.items).toEqual([]);
    await waitFor(() =>
      expect(keys(result.current.items)).toEqual(["runners/p2", "runners/p1"])
    );
    act(() => staleRemove("runners", "p1"));
    expect(keys(result.current.items)).toEqual(["runners/p2", "runners/p1"]);
  });

  it("removes only the selected Space's post when IDs happen to match", async () => {
    seedFirestore({
      "spaces/runners/posts/shared-id": memberPost("Priya", "Long run.", 2),
      "spaces/lifters/posts/shared-id": memberPost("Jo", "Deadlift PR.", 1),
    });
    const { result } = renderHook(() =>
      useCommunitiesFeed(true, ["runners", "lifters"])
    );
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    act(() => result.current.remove("runners", "shared-id"));
    expect(keys(result.current.items)).toEqual(["lifters/shared-id"]);
  });
});

describe("useCommunitiesFeed — what a card can say about its Space", () => {
  const BOTH = ["runners", "lifters"];

  it("keeps a quiet Space's old post however busy the others are", async () => {
    seedFirestore({
      ...Object.fromEntries(
        ["runners", "trail-running", "hybrid-training"].flatMap((space) =>
          Array.from({ length: 10 }, (_, i) => [
            `spaces/${space}/posts/p${i}`,
            memberPost("Priya", "Easy run.", i + 1),
          ])
        )
      ),
      "spaces/lifters/posts/old": memberPost("Jo", "Deadlift PR.", 900),
    });
    const { result } = renderHook(() =>
      useCommunitiesFeed(true, [
        "runners",
        "trail-running",
        "hybrid-training",
        "lifters",
      ])
    );
    await waitFor(() => expect(result.current.items).toHaveLength(31));
    expect(keys(result.current.items).at(-1)).toBe("lifters/old");
    expect(result.current.more).toEqual([
      "runners",
      "trail-running",
      "hybrid-training",
    ]);
  });

  it("names the Space whose posts could not be read, and keeps the others'", async () => {
    seedFirestore({
      "spaces/runners/posts/p1": memberPost("Priya", "First 10K done.", 2),
      "spaces/lifters/posts/p1": memberPost("Jo", "Deadlift PR.", 1),
    });
    failNextFirestore("getDocs", { path: "spaces/lifters/posts" });
    const { result } = renderHook(() => useCommunitiesFeed(true, BOTH));
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(keys(result.current.items)).toEqual(["runners/p1"]);
    expect(result.current.unread).toEqual(["lifters"]);
    expect(result.current.error).toBe(false);

    await act(() => result.current.refresh());
    expect(result.current.unread).toEqual([]);
    expect(keys(result.current.items)).toEqual(["lifters/p1", "runners/p1"]);

    // Failing once read, it keeps the posts it had.
    failNextFirestore("getDocs", { path: "spaces/lifters/posts" });
    await act(() => result.current.refresh());
    expect(result.current.unread).toEqual([]);
    expect(keys(result.current.items)).toEqual(["lifters/p1", "runners/p1"]);
  });

  it("with no signal, a Space never read on this phone is unread, not empty", async () => {
    setSnapshotMetadata("spaces/runners/posts", { fromCache: true });
    setSnapshotMetadata("spaces/lifters/posts", { fromCache: true });
    const { result } = renderHook(() => useCommunitiesFeed(true, BOTH));
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.items).toEqual([]);
  });

  it("shows an edited post's new words", async () => {
    seedFirestore({
      "spaces/runners/posts/p1": memberPost("Priya", "First 10K done.", 2),
    });
    const { result } = renderHook(() => useCommunitiesFeed(true, ["runners"]));
    await waitFor(() => expect(result.current.items).toHaveLength(1));
    act(() =>
      result.current.edit("runners", "p1", {
        body: "First 10K, 58:20.",
        edited: true,
      })
    );
    const { post } = result.current.items[0];
    expect(post.body).toBe("First 10K, 58:20.");
    expect(post.editedAt).toBeDefined();
  });
});

describe("useCommunitiesFeed — the read kept for the session", () => {
  afterEach(() => {
    resumeReads();
    releaseAllReads();
  });

  /** The stream read once for `ids`, then left (Social unmounted). */
  async function readOnceThenLeave(ids: string[]) {
    seedFirestore({
      "spaces/runners/posts/p1": memberPost("Priya", "First 10K done.", 2),
    });
    const first = renderHook(() => useCommunitiesFeed(true, ids));
    await waitFor(() =>
      expect(keys(first.result.current.items)).toEqual(["runners/p1"])
    );
    first.unmount();
  }

  it("coming back to the same Spaces, it starts from that read and reads again behind it", async () => {
    await readOnceThenLeave(["runners"]);
    seedFirestore({
      "spaces/runners/posts/p2": memberPost("Sam", "Easy 5K.", 0),
    });
    deferReads();
    const { result } = renderHook(() => useCommunitiesFeed(true, ["runners"]));
    expect(keys(result.current.items)).toEqual(["runners/p1"]);
    expect(result.current.loaded).toBe(true);
    expect(result.current.loading).toBe(true);

    resumeReads();
    releaseAllReads();
    await waitFor(() =>
      expect(keys(result.current.items)).toEqual(["runners/p2", "runners/p1"])
    );
  });

  it("for other Spaces, or another account, it starts from nothing", async () => {
    await readOnceThenLeave(["runners"]);
    deferReads();
    const other = renderHook(() =>
      useCommunitiesFeed(true, ["runners", "lifters"])
    );
    expect(other.result.current.items).toEqual([]);
    expect(other.result.current.loaded).toBe(false);
    other.unmount();

    authState.uid = "someone-else";
    const { result } = renderHook(() => useCommunitiesFeed(true, ["runners"]));
    expect(result.current.items).toEqual([]);
    expect(result.current.loaded).toBe(false);
  });
});
