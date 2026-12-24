/**
 * How many of the day's AI reads the account has used.
 *
 * Pinned behaviours:
 *   1. Free user → limit 0, remaining 0, and no Firestore listener.
 *   2. Pro user → the Pro limit; one count, whatever was read.
 *   3. Trial user (isInTrial=true) → treated as Pro for the limit.
 *   4. Stale day in the doc → used=0 (server-side reset model;
 *      client-side display matches). The day is the UTC day on both
 *      sides, so a device in any zone reads the count the server keeps.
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
import { DAILY_AI_LIMITS } from "@/lib/dailyAiLimits";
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
  it("a free account has no reads, and attaches no Firestore listener", async () => {
    seedUsage({ ai: { day: todayKey(), count: 4 } });
    const { result } = renderHook(() => useScanUsage());
    expect(result.current.loading).toBe(false);
    expect(result.current.limit).toBe(0);
    expect(result.current.used).toBe(0);
    expect(result.current.remaining).toBe(0);
    expect(result.current.isPro).toBe(false);
    expect(
      readLog().filter(
        (r) => r.op === "onSnapshot" && r.path === "scanUsage/uid_test"
      )
    ).toHaveLength(0);
  });

  it("a Pro account has its daily limit, and what is left falls as they are used", async () => {
    subscriptionMock.mockReturnValue({ isPro: true, isInTrial: false });
    seedUsage({ ai: { day: todayKey(), count: 7 } });
    const { result } = renderHook(() => useScanUsage());
    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current.limit).toBe(DAILY_AI_LIMITS.pro);
    expect(result.current.used).toBe(7);
    expect(result.current.remaining).toBe(DAILY_AI_LIMITS.pro - 7);
    expect(result.current.isPro).toBe(true);
  });

  it("a trial account (isInTrial=true) gets the Pro limit", async () => {
    subscriptionMock.mockReturnValue({ isPro: false, isInTrial: true });
    seedUsage({ ai: { day: todayKey(), count: 0 } });
    const { result } = renderHook(() => useScanUsage());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.limit).toBe(DAILY_AI_LIMITS.pro);
    expect(result.current.remaining).toBe(DAILY_AI_LIMITS.pro);
    expect(result.current.isPro).toBe(true);
  });

  it("an earlier day's count is over", async () => {
    subscriptionMock.mockReturnValue({ isPro: true, isInTrial: false });
    seedUsage({ ai: { day: "2020-01-01", count: 9 } });
    const { result } = renderHook(() => useScanUsage());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.used).toBe(0);
    expect(result.current.remaining).toBe(DAILY_AI_LIMITS.pro);
  });

  it("reads the count by the UTC day, and resets at 00:00 UTC, in any zone", async () => {
    // 23:30 UTC on the 25th: already the 26th in Auckland or Kiritimati,
    // still the 25th in Midway. The server's count is the 25th's whatever
    // the device says, and it starts again half an hour later.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-05-25T23:30:00Z"));
    subscriptionMock.mockReturnValue({ isPro: true, isInTrial: false });
    seedUsage({ ai: { day: "2026-05-25", count: 8 } });
    const { result } = renderHook(() => useScanUsage());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.used).toBe(8);
    expect(result.current.resetDate.toISOString()).toBe(
      "2026-05-26T00:00:00.000Z"
    );
  });

  it("shares a single onSnapshot listener across concurrent readers", async () => {
    subscriptionMock.mockReturnValue({ isPro: true, isInTrial: false });
    seedUsage({ ai: { day: todayKey(), count: 6 } });
    const first = renderHook(() => useScanUsage());
    const second = renderHook(() => useScanUsage());
    await waitFor(() => {
      expect(first.result.current.loading).toBe(false);
      expect(second.result.current.loading).toBe(false);
    });
    expect(first.result.current.used).toBe(6);
    expect(second.result.current.used).toBe(6);
    expect(
      readLog().filter(
        (r) => r.op === "onSnapshot" && r.path === "scanUsage/uid_test"
      )
    ).toHaveLength(1);
    first.unmount();
    second.unmount();
  });
});
