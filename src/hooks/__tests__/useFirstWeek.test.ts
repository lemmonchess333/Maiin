/**
 * useFirstWeek: the week Progress draws before the first session, read
 * once from the plan against the one Firestore fake (ADR-0009). This week
 * while it holds a session, else next week through the Monday rollover.
 *
 * The clock is set to a day of the week holding today (only `Date` is
 * faked, so `waitFor` still polls), and restored with `restoreRealTimers`.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, functions: {} }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), log: vi.fn(), info: vi.fn() },
}));

const auth = vi.hoisted(() => ({
  user: { uid: "u1" } as { uid: string } | null,
  profile: null as unknown,
}));
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ user: auth.user, profile: auth.profile }),
  useUid: () => auth.user?.uid ?? null,
}));

import { useFirstWeek } from "../useFirstWeek";
import {
  failNextFirestore,
  resetFirestore,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";
import { parseLocalDate } from "@/lib/dateHelpers";
import { drawnSessions } from "@/lib/firstWeekPicture";
import { setUpOn, weekdayKey } from "@/test/firstWeekPlans";
import { restoreRealTimers } from "@/test/fakeTimers";

/** The account as setup leaves it on a day of this week, mid-morning. */
function signedUpOn(day: number) {
  const today = weekdayKey(day);
  const at = parseLocalDate(today);
  at.setHours(10, 0, 0, 0);
  vi.setSystemTime(at);
  const made = setUpOn(today);
  auth.profile = made.profile;
  seedFirestore({
    "users/u1/programState/current": made.programState as unknown as Record<
      string,
      unknown
    >,
  });
  return today;
}

beforeEach(() => {
  resetFirestore();
  vi.useFakeTimers({ toFake: ["Date"] });
  auth.user = { uid: "u1" };
  auth.profile = null;
});

afterEach(async () => {
  await restoreRealTimers();
});

describe("useFirstWeek", () => {
  it("is this week for a plan made on its Monday", async () => {
    const today = signedUpOn(0);
    const { result } = renderHook(() => useFirstWeek());
    expect(result.current.read).toEqual({ status: "loading" });
    expect(result.current.today).toBe(today);
    await waitFor(() => expect(result.current.read.status).toBe("ready"));
    const { read } = result.current;
    if (read.status !== "ready") return;
    expect(read.which).toBe("this");
    expect(read.week.weekKey).toBe(weekdayKey(0));
    expect(read.week.lifts).toEqual({ done: 0, planned: 3 });
  });

  it("is next week, through the rollover, for a plan made on a Saturday", async () => {
    signedUpOn(5);
    const { result } = renderHook(() => useFirstWeek());
    await waitFor(() => expect(result.current.read.status).toBe("ready"));
    const { read } = result.current;
    if (read.status !== "ready") return;
    expect(read.which).toBe("next");
    expect(read.week.weekKey).toBe(weekdayKey(7));
    expect(read.week.days.map((day) => drawnSessions(day).length)).toEqual([
      1, 0, 1, 0, 1, 0, 0,
    ]);
  });

  it("is this week, bare, for an account with no plan stored", async () => {
    const today = weekdayKey(2);
    const at = parseLocalDate(today);
    at.setHours(10, 0, 0, 0);
    vi.setSystemTime(at);
    const { result } = renderHook(() => useFirstWeek());
    await waitFor(() => expect(result.current.read.status).toBe("ready"));
    const { read } = result.current;
    if (read.status !== "ready") return;
    expect(read.which).toBe("this");
    expect(read.week.days.every((day) => drawnSessions(day).length === 0)).toBe(
      true
    );
  });

  it("says the read failed, so the page keeps its words and its button", async () => {
    signedUpOn(0);
    failNextFirestore("getDoc", { path: "users/u1/programState/current" });
    const { result } = renderHook(() => useFirstWeek());
    await waitFor(() => expect(result.current.read.status).toBe("failed"));
    expect(unfiredFailures()).toEqual([]);
  });

  it("reads nothing without an account", () => {
    signedUpOn(0);
    auth.user = null;
    const { result } = renderHook(() => useFirstWeek());
    expect(result.current.read).toEqual({ status: "failed" });
  });
});
