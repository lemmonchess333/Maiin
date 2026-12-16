/**
 * F1b — client-side per-action scan usage hook.
 *
 * Pinned behaviours:
 *   1. Free user + default action (image_ai) → limit=0, remaining=0.
 *      The "free user image-AI is Pro-only" gate surfaces at the
 *      hook layer so callers can render an upgrade CTA instead of
 *      a normal counter.
 *   2. Free user + text_ai → limit=10, used reflects today's count.
 *   3. Pro user + image_ai → limit=15; used decremented from
 *      remaining correctly.
 *   4. Pro user + text_ai → limit=15.
 *   5. Trial user (isInTrial=true) → treated as Pro for limits.
 *   6. Stale day in the doc → used=0 (server-side reset model;
 *      client-side display matches). The day is the UTC day on both
 *      sides, so a device in any zone reads the count the server keeps.
 *   7. Legacy {count, month} doc shape → used=0 (no migration
 *      required; matches server-side helper).
 *
 * MIGRATED to the ADR-0009 fake (was a hand-rolled onSnapshot stub that
 * captured the listener so tests could push synthetic snapshots). The
 * assertions here were always substantive — derived limits, not call
 * shapes — so the migration is mostly mechanical. It does buy one thing
 * the stub could not: `doc` was `vi.fn()` returning UNDEFINED, so nothing
 * checked the hook reads `scanUsage/{uid}`. Seeding by path means a wrong
 * collection now fails instead of silently reading the same synthetic
 * snapshot.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

// Module-level mock refs so individual tests can override the
// fixture per-call without the vi.mock factory hoisting issue.
const authMock = vi.fn<() => { user: { uid: string } | null }>(() => ({
  user: { uid: "uid_test" },
}));
const subscriptionMock = vi.fn<() => { isPro: boolean; isInTrial: boolean }>(
  () => ({ isPro: false, isInTrial: false })
);

vi.mock("@/lib/auth", () => ({
  useAuth: () => authMock(),
  useUid: () => authMock().user?.uid ?? null,
}));
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/subscription", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/subscription")>(
      "@/lib/subscription"
    );
  return {
    ...actual,
    useSubscription: () => subscriptionMock(),
  };
});

vi.mock("firebase/firestore");

import { useScanUsage } from "../useScanUsage";
import {
  seedFirestore,
  resetFirestore,
  readLog,
} from "@/test/firestoreHarness";
import { restoreRealTimers } from "@/test/fakeTimers";

/** The hook reads `scanUsage/{uid}` — seeding by path pins that. */
function seedUsage(data: Record<string, unknown> | null) {
  if (data) seedFirestore({ "scanUsage/uid_test": data });
}

/** The UTC date: the day the server counts scans against. */
function todayKey(): string {
  const d = new Date();
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

beforeEach(() => {
  resetFirestore();
  authMock.mockReset();
  subscriptionMock.mockReset();
  authMock.mockReturnValue({ user: { uid: "uid_test" } });
  subscriptionMock.mockReturnValue({ isPro: false, isInTrial: false });
});

afterEach(restoreRealTimers);

describe("useScanUsage", () => {
  it("Cycle 1: free user + default action (image_ai) reports limit=0 (Pro-only gate)", async () => {
    seedUsage(null);
    const { result } = renderHook(() => useScanUsage());
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.limit).toBe(0);
    expect(result.current.remaining).toBe(0);
    expect(result.current.isUnlimited).toBe(false);
    expect(result.current.action).toBe("image_ai");
    expect(
      readLog().filter(
        (r) => r.op === "onSnapshot" && r.path === "scanUsage/uid_test"
      )
    ).toHaveLength(0);
  });

  it("Cycle 2: free user + text_ai reports limit=0 without attaching a Firestore listener", async () => {
    seedUsage({ text_ai: { day: todayKey(), count: 4 } });
    const { result } = renderHook(() => useScanUsage("text_ai"));
    expect(result.current.loading).toBe(false);
    expect(result.current.limit).toBe(0);
    expect(result.current.used).toBe(0);
    expect(result.current.remaining).toBe(0);
    expect(result.current.action).toBe("text_ai");
    expect(
      readLog().filter(
        (r) => r.op === "onSnapshot" && r.path === "scanUsage/uid_test"
      )
    ).toHaveLength(0);
  });

  it("Cycle 3: pro user + image_ai reports limit=15; remaining decrements from used", async () => {
    subscriptionMock.mockReturnValue({ isPro: true, isInTrial: false });
    seedUsage({ image_ai: { day: todayKey(), count: 12 } });
    const { result } = renderHook(() => useScanUsage("image_ai"));
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.limit).toBe(15);
    expect(result.current.used).toBe(12);
    expect(result.current.remaining).toBe(3);
    expect(result.current.isUnlimited).toBe(true);
  });

  it("Cycle 4: pro user + text_ai reports limit=15", async () => {
    subscriptionMock.mockReturnValue({ isPro: true, isInTrial: false });
    seedUsage({ text_ai: { day: todayKey(), count: 5 } });
    const { result } = renderHook(() => useScanUsage("text_ai"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.limit).toBe(15);
    expect(result.current.remaining).toBe(10);
  });

  it("Cycle 5: trial user (isInTrial=true) gets Pro limits", async () => {
    subscriptionMock.mockReturnValue({ isPro: false, isInTrial: true });
    seedUsage({ image_ai: { day: todayKey(), count: 0 } });
    const { result } = renderHook(() => useScanUsage("image_ai"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.limit).toBe(15);
    expect(result.current.remaining).toBe(15);
    expect(result.current.isUnlimited).toBe(true);
  });

  it("Cycle 6: stale day in doc → used=0 (counter resets at local midnight)", async () => {
    subscriptionMock.mockReturnValue({ isPro: true, isInTrial: false });
    seedUsage({ text_ai: { day: "2020-01-01", count: 14 } });
    const { result } = renderHook(() => useScanUsage("text_ai"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.used).toBe(0);
    expect(result.current.remaining).toBe(15);
  });

  it("Cycle 7: legacy {count, month} doc shape → used=0 (no migration script needed)", async () => {
    subscriptionMock.mockReturnValue({ isPro: true, isInTrial: false });
    seedUsage({ count: 7, month: "2026-05" });
    const { result } = renderHook(() => useScanUsage("text_ai"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.used).toBe(0);
    expect(result.current.remaining).toBe(15);
  });

  it("Cycle 8: reads the count by the UTC day, and resets at 00:00 UTC, in any zone", async () => {
    // 23:30 UTC on the 25th: already the 26th in Auckland or Kiritimati,
    // still the 25th in Midway. The server's count is the 25th's whatever
    // the device says, and it starts again half an hour later.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-05-25T23:30:00Z"));
    subscriptionMock.mockReturnValue({ isPro: true, isInTrial: false });
    seedUsage({ image_ai: { day: "2026-05-25", count: 40 } });
    const { result } = renderHook(() => useScanUsage("image_ai"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.used).toBe(40);
    expect(result.current.resetDate.toISOString()).toBe(
      "2026-05-26T00:00:00.000Z"
    );
  });

  it("Cycle 9: shares a single onSnapshot listener across concurrent text_ai and image_ai hooks", async () => {
    subscriptionMock.mockReturnValue({ isPro: true, isInTrial: false });
    seedUsage({
      text_ai: { day: todayKey(), count: 3 },
      image_ai: { day: todayKey(), count: 6 },
    });
    const text = renderHook(() => useScanUsage("text_ai"));
    const image = renderHook(() => useScanUsage("image_ai"));
    await waitFor(() => {
      expect(text.result.current.loading).toBe(false);
      expect(image.result.current.loading).toBe(false);
    });
    expect(text.result.current.used).toBe(3);
    expect(image.result.current.used).toBe(6);
    expect(
      readLog().filter(
        (r) => r.op === "onSnapshot" && r.path === "scanUsage/uid_test"
      )
    ).toHaveLength(1);
    text.unmount();
    image.unmount();
  });
});
