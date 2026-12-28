/**
 * Answering a follow request takes its row away at once and puts it back
 * if the write fails: only that row, in its place. Putting back the list
 * as it was before the answer brought back a request answered meanwhile,
 * to be answered again.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

const api = vi.hoisted(() => ({
  getFollowRequests: vi.fn(),
  acceptFollowRequest: vi.fn(),
  declineFollowRequest: vi.fn(),
  hasFollowRequestFrom: vi.fn(),
}));
vi.mock("@/lib/socialApi", () => api);
vi.mock("@/lib/auth", () => ({ useUid: () => "me" }));
vi.mock("@/lib/toast", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));

import { useFollowRequests } from "../useFollowRequests";
import { toast } from "@/lib/toast";

const request = (uid: string) => ({ uid, displayName: uid, requestedAt: null });

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("useFollowRequests", () => {
  it("puts back only the request whose answer failed, in its place", async () => {
    api.getFollowRequests.mockResolvedValue([
      request("ana"),
      request("ben"),
      request("cai"),
    ]);
    let failAna!: () => void;
    api.acceptFollowRequest.mockImplementation((_me: string, who: string) =>
      who === "ana"
        ? new Promise((_, reject) => (failAna = () => reject(new Error("x"))))
        : Promise.resolve()
    );
    const { result } = renderHook(() => useFollowRequests(true));
    await waitFor(() => expect(result.current.requests).toHaveLength(3));

    let ana!: Promise<boolean>;
    act(() => {
      ana = result.current.accept("ana");
    });
    await act(async () => {
      await result.current.accept("ben");
    });
    expect(result.current.requests.map((r) => r.uid)).toEqual(["cai"]);

    await act(async () => {
      failAna();
      await ana;
    });
    // Ben was accepted: he stays answered.
    expect(result.current.requests.map((r) => r.uid)).toEqual(["ana", "cai"]);
  });

  it("answers in place for a card that says how it went, then lets it go", async () => {
    api.getFollowRequests.mockResolvedValue([request("ana"), request("ben")]);
    api.acceptFollowRequest.mockRejectedValueOnce(new Error("x"));
    const { result } = renderHook(() => useFollowRequests(true));
    await waitFor(() => expect(result.current.requests).toHaveLength(2));

    const answers: boolean[] = [];
    await act(async () => {
      answers.push(await result.current.answer("ana", true));
      answers.push(await result.current.answer("ana", true));
      answers.push(await result.current.answer("ben", false));
    });
    expect(answers).toEqual([false, true, true]);
    expect(api.declineFollowRequest).toHaveBeenCalledWith("me", "ben");
    // The card's to say, not a toast's, and still here to say it.
    expect(toast.error).not.toHaveBeenCalled();
    expect(result.current.requests).toHaveLength(2);
    act(() => result.current.dismiss("ana"));
    expect(result.current.requests.map((r) => r.uid)).toEqual(["ben"]);
  });

  it("reads again when another request is heard of, without going back to loading", async () => {
    api.getFollowRequests.mockResolvedValueOnce([request("ana")]);
    const { result, rerender } = renderHook(
      ({ newest }) => useFollowRequests(true, newest),
      { initialProps: { newest: "1" } }
    );
    await waitFor(() => expect(result.current.requests).toHaveLength(1));
    api.getFollowRequests.mockResolvedValueOnce([
      request("ben"),
      request("ana"),
    ]);
    rerender({ newest: "2" });
    expect(result.current.status).toBe("ready");
    await waitFor(() => expect(result.current.requests).toHaveLength(2));
  });
});
