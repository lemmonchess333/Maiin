/**
 * A tap on a Space post's hand asks for the state it wants, given or taken
 * back, so a tap whose answer was lost can be made again.
 *
 * The call carried no state and the server turned the like the other way:
 * the like was saved, its answer was lost, the hand went back to empty with
 * "Couldn't update. Try again.", and trying again took the like away.
 *
 * The server here is a stand-in that does what `toggleSpacePostLikeCallable`
 * does with a request (functions/__tests__/postEngagement.test.js holds the
 * real one to it).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

const H = vi.hoisted(() => ({
  /** The like as the server holds it, and the post's count. */
  liked: false,
  count: 0,
  /** Answers to lose, the write having landed. */
  lose: 0,
  calls: [] as { name: string; data: Record<string, unknown> }[],
  toastError: vi.fn(),
}));
vi.mock("firebase/firestore");
vi.mock("firebase/auth", () => ({ deleteUser: vi.fn() }));
vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable:
    (_functions: unknown, name: string) =>
    async (data: Record<string, unknown>) => {
      H.calls.push({ name, data });
      const wanted = typeof data.liked === "boolean" ? data.liked : !H.liked;
      if (wanted !== H.liked) H.count += wanted ? 1 : -1;
      H.liked = wanted;
      if (H.lose > 0) {
        H.lose -= 1;
        throw Object.assign(new Error("deadline"), {
          code: "functions/deadline-exceeded",
        });
      }
      return { data: { liked: H.liked } };
    },
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "me" } },
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: { uid: "me" }, profile: { displayName: "Me" } }),
}));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: false, loading: false }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({ toast: { error: H.toastError } }));

import { useSpacePostLikes } from "../useSpacePostLikes";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";

const POSTS = ["p1"];

beforeEach(() => {
  resetFirestore();
  H.liked = false;
  H.count = 0;
  H.lose = 0;
  H.calls = [];
  H.toastError.mockReset();
});
afterEach(cleanup);

const sent = () => H.calls.map((c) => c.data);

describe("useSpacePostLikes — the state a tap wants", () => {
  it("keeps a like whose answer was lost when it is tapped again", async () => {
    H.lose = 1;
    const { result } = renderHook(() => useSpacePostLikes("runners", POSTS));
    await act(() => result.current.toggle("p1"));
    // Saved, but the person was told it was not.
    expect(H.toastError).toHaveBeenCalledWith("Couldn’t update. Try again.");
    expect(result.current.liked.has("p1")).toBe(false);

    await act(() => result.current.toggle("p1"));
    expect(H.liked).toBe(true);
    expect(H.count).toBe(1);
    expect(result.current.liked.has("p1")).toBe(true);
    expect(result.current.deltas.p1).toBe(1);
    expect(sent()).toEqual([
      { spaceId: "runners", postId: "p1", liked: true, fromName: "Me" },
      { spaceId: "runners", postId: "p1", liked: true, fromName: "Me" },
    ]);
  });

  it("keeps a like taken back whose answer was lost when it is tapped again", async () => {
    H.liked = true;
    H.count = 3;
    H.lose = 1;
    seedFirestore({ "spaces/runners/posts/p1/likes/me": { createdAt: 1 } });
    const { result } = renderHook(() => useSpacePostLikes("runners", POSTS));
    await waitFor(() => expect(result.current.liked.has("p1")).toBe(true));
    await act(() => result.current.toggle("p1"));
    expect(result.current.liked.has("p1")).toBe(true);

    await act(() => result.current.toggle("p1"));
    expect(H.liked).toBe(false);
    expect(H.count).toBe(2);
    expect(result.current.liked.has("p1")).toBe(false);
    expect(result.current.deltas.p1).toBe(-1);
    expect(sent()).toEqual([
      { spaceId: "runners", postId: "p1", liked: false, fromName: "Me" },
      { spaceId: "runners", postId: "p1", liked: false, fromName: "Me" },
    ]);
  });

  it("gives and takes back in turn, as two taps mean", async () => {
    const { result } = renderHook(() => useSpacePostLikes("runners", POSTS));
    await act(() => result.current.toggle("p1"));
    expect(H.liked).toBe(true);
    await act(() => result.current.toggle("p1"));
    expect(H.liked).toBe(false);
    expect(H.count).toBe(0);
    expect(result.current.liked.has("p1")).toBe(false);
    expect(H.toastError).not.toHaveBeenCalled();
  });
});
