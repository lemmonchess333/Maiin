/**
 * "Give them props?" on the finish screens only ever gives.
 *
 * The prompt does not know whether props were already given, so it can offer
 * a session whose hand was filled in the feed. It called the plain toggle:
 * that tap took the props back while the message said "Props given to Maya".
 *
 * The server here is a stand-in that does what `toggleKudosCallable` does
 * with a request (functions/__tests__/postEngagement.test.js holds the real
 * one to it): `giveOnly` leaves props that are there, and without it a call
 * turns them the other way.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";

const H = vi.hoisted(() => ({
  given: false,
  calls: [] as { name: string; data: Record<string, unknown> }[],
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("firebase/firestore");
vi.mock("firebase/auth", () => ({ deleteUser: vi.fn() }));
vi.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable:
    (_functions: unknown, name: string) =>
    async (data: Record<string, unknown>) => {
      H.calls.push({ name, data });
      H.given = data.giveOnly === true || !H.given;
      return { data: { kudosed: H.given } };
    },
}));
vi.mock("@/lib/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "me" } },
}));
vi.mock("@/lib/postCompletionKudos", () => ({
  localDayKey: () => "2026-10-07",
  pickKudosCandidate: () => ({ activityId: "act-9", authorName: "Maya" }),
}));
vi.mock("@/hooks/useRestrictedStatus", () => ({
  useRestrictedStatus: () => ({ isRestricted: false, loading: false }),
}));
vi.mock("@/lib/haptic", () => ({ haptic: vi.fn() }));
vi.mock("@/lib/toast", () => ({
  toast: { success: H.success, error: H.error },
}));

import { usePostCompletionKudos } from "../usePostCompletionKudos";
import { resetFirestore } from "@/test/firestoreHarness";

beforeEach(() => {
  localStorage.clear();
  resetFirestore();
  H.given = false;
  H.calls = [];
  H.success.mockReset();
  H.error.mockReset();
});
afterEach(cleanup);

/** Finishes a session, waits for the prompt and taps it. */
async function tapThePrompt() {
  const { result } = renderHook(() =>
    usePostCompletionKudos({ uid: "me", fromName: "Me" })
  );
  await waitFor(() => expect(result.current.candidate).not.toBeNull());
  await act(async () => {
    await result.current.sendKudos();
  });
  return result;
}

describe("usePostCompletionKudos — the tap", () => {
  it.each([
    ["to someone with none from this person", false],
    ["to someone they already gave props in the feed", true],
  ])("leaves props given %s", async (_who, before) => {
    H.given = before;
    const result = await tapThePrompt();
    expect(H.given).toBe(true);
    expect(result.current.sent).toBe(true);
    expect(H.success).toHaveBeenCalledWith("Props given to Maya");
    expect(H.calls).toEqual([
      {
        name: "toggleKudosCallable",
        data: { activityId: "act-9", giveOnly: true, fromName: "Me" },
      },
    ]);
  });
});
