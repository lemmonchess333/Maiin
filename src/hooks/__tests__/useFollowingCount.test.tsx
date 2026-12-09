import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {} }));
let uid: string | null = "u1";
vi.mock("@/lib/auth", () => ({ useUid: () => uid }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
import { useFollowingCount } from "../useFollowingCount";
import {
  seedFirestore,
  resetFirestore,
  flushSnapshots,
  failNextFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";

beforeEach(() => {
  resetFirestore();
  localStorage.clear();
  uid = "u1";
});
afterEach(cleanup);

it("bounds the live follow density count at three", async () => {
  seedFirestore(
    Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [
        `following/u1/users/p${i}`,
        { followedAt: i },
      ])
    )
  );
  const { result } = renderHook(useFollowingCount);
  await waitFor(() => expect(result.current.count).toBe(3));
});

it("does not turn a failed follow read into zero and can resubscribe", async () => {
  seedFirestore({ "following/u1/users/p1": { followedAt: 1 } });
  await flushSnapshots();
  failNextFirestore("onSnapshot", { path: "following/u1/users" });
  const { result } = renderHook(useFollowingCount);
  await flushSnapshots();
  expect(unfiredFailures()).toHaveLength(0);
  expect(result.current.count).toBeNull();
  // Failed, not loading: the feed says so where the board would be.
  expect(result.current.failed).toBe(true);
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.count).toBe(1));
  expect(result.current.failed).toBe(false);
});

it("never supplies the previous account's follow count after an account switch", async () => {
  seedFirestore({ "following/u1/users/p1": { followedAt: 1 } });
  const { result, rerender } = renderHook(useFollowingCount);
  await waitFor(() => expect(result.current.count).toBe(1));
  uid = "u2";
  failNextFirestore("onSnapshot", { path: "following/u2/users" });
  rerender();
  expect(result.current.count).toBeNull();
  await flushSnapshots();
  expect(result.current.count).toBeNull();
  expect(unfiredFailures()).toHaveLength(0);
});

/* What the phone kept is for a placeholder's shape on the next visit. The
   fake's listener answers at once, so it is read here where the listener
   gives no count: its read fails. */
it("keeps the last count on the phone for the next visit, apart from the listener's answer", async () => {
  seedFirestore({
    "following/u1/users/p1": { followedAt: 1 },
    "following/u1/users/p2": { followedAt: 2 },
  });
  const first = renderHook(useFollowingCount);
  await waitFor(() => expect(first.result.current.count).toBe(2));
  first.unmount();

  // Social opened again, and this time the read fails.
  failNextFirestore("onSnapshot", { path: "following/u1/users" });
  const { result } = renderHook(useFollowingCount);
  await flushSnapshots();
  expect(unfiredFailures()).toHaveLength(0);
  expect(result.current.kept).toBe(2);
  // The kept count is not passed off as the listener's answer.
  expect(result.current.count).toBeNull();
  expect(result.current.failed).toBe(true);
});

it("keeps a count for one account only", async () => {
  seedFirestore({ "following/u1/users/p1": { followedAt: 1 } });
  const first = renderHook(useFollowingCount);
  await waitFor(() => expect(first.result.current.count).toBe(1));
  first.unmount();

  uid = "u2";
  failNextFirestore("onSnapshot", { path: "following/u2/users" });
  const { result } = renderHook(useFollowingCount);
  await flushSnapshots();
  expect(result.current.kept).toBeNull();
});

it("reads a kept value that is not a count as none kept", async () => {
  localStorage.setItem("u1:tropos.social.followingCount", "lots");
  failNextFirestore("onSnapshot", { path: "following/u1/users" });
  const { result } = renderHook(useFollowingCount);
  await flushSnapshots();
  expect(result.current.kept).toBeNull();
});

it("replaces the kept count with the listener's answer", async () => {
  localStorage.setItem("u1:tropos.social.followingCount", "2");
  seedFirestore({ "following/u1/users/p1": { followedAt: 1 } });
  const { result } = renderHook(useFollowingCount);
  await waitFor(() => expect(result.current.count).toBe(1));
  expect(result.current.kept).toBe(1);
});
