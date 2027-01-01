import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * What a phone asks the server for a Circle's week (`circleWeek`): its weeks
 * brought up to date, a cheer, a status and the days switched off. Each says
 * whether the server took it, so the screen can take back what it showed.
 */
const callable = vi.hoisted(() => vi.fn());
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("firebase/functions", () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn((_functions: unknown, name: string) =>
    name === "circleWeek" ? callable : vi.fn()
  ),
}));
vi.mock("firebase/firestore");

import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { resetFirestore, seedFirestore } from "@/test/firestoreHarness";
import type { GoalSpaceMember } from "../goalSpaceTypes";
import { useGoalSpaces } from "../useGoalSpaces";

const WEEK = localWeekKey();
const LAST = localDateString(addLocalDays(parseLocalDate(WEEK), -7));
const week = (weekKey: string) => ({
  weekKey,
  lifts: [0, 0, 0, 0, 0, 0, 0],
  runs: [0, 0, 0, 0, 0, 0, 0],
  planned: 3,
});
const member = (uid: string, weekKey = WEEK): GoalSpaceMember => ({
  uid,
  displayName: uid,
  photoURL: null,
  role: "member",
  joinedAt: 1,
  week: week(weekKey),
});

const mounted = async () => {
  const { result } = renderHook(() => useGoalSpaces("me"));
  await act(async () => {});
  return result.current;
};

beforeEach(() => {
  resetFirestore();
  callable.mockReset();
  callable.mockResolvedValue({ data: { ok: true } });
});

describe("refreshWeeks", () => {
  it("asks for nothing while everyone's week is this one", async () => {
    const hook = await mounted();
    expect(await hook.refreshWeeks("a", [member("me")])).toBeNull();
    expect(callable).not.toHaveBeenCalled();
  });

  it("has the server move last week's on, and reads the members again, once", async () => {
    seedFirestore({
      "goalSpaces/b/members/me": { ...member("me") },
      "goalSpaces/b/members/sam": { ...member("sam") },
    });
    const hook = await mounted();
    const before = [member("me"), member("sam", LAST)];
    const after = await hook.refreshWeeks("b", before);
    expect(callable).toHaveBeenCalledExactlyOnceWith({
      action: "refresh",
      spaceId: "b",
    });
    expect(after?.map((m) => [m.uid, m.week?.weekKey])).toEqual([
      ["me", WEEK],
      ["sam", WEEK],
    ]);
    // Someone the server cannot move on yet is not asked about every look.
    expect(await hook.refreshWeeks("b", before)).toBeNull();
    expect(callable).toHaveBeenCalledTimes(1);
    // Their Monday may have come an hour on.
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 61 * 60_000);
    await hook.refreshWeeks("b", before);
    clock.mockRestore();
    expect(callable).toHaveBeenCalledTimes(2);
    // A new member is someone to ask about.
    seedFirestore({ "goalSpaces/b/members/new": { ...member("new") } });
    await hook.refreshWeeks("b", [...before, member("new", LAST)]);
    expect(callable).toHaveBeenCalledTimes(3);
  });

  it("asks again after a failure", async () => {
    const hook = await mounted();
    callable.mockRejectedValueOnce(new Error("unavailable"));
    const before = [member("me", LAST)];
    expect(await hook.refreshWeeks("c", before)).toBeNull();
    seedFirestore({ "goalSpaces/c/members/me": { ...member("me") } });
    expect(await hook.refreshWeeks("c", before)).toHaveLength(1);
  });
});

describe("a cheer, a status and the days switched off", () => {
  it("sends who to cheer and the phone's own day, and says who has the cheer", async () => {
    callable.mockResolvedValue({ data: { cheered: ["maya", 4] } });
    const hook = await mounted();
    expect(await hook.cheer("a", ["maya", "sam"])).toEqual(["maya"]);
    expect(callable).toHaveBeenCalledExactlyOnceWith({
      action: "cheer",
      spaceId: "a",
      to: ["maya", "sam"],
      today: localDateString(),
    });
  });

  it("sends a status, and null to take it back", async () => {
    const hook = await mounted();
    expect(await hook.setStatus("a", "push")).toBe(true);
    expect(await hook.setStatus("a", null)).toBe(true);
    expect(callable.mock.calls.map(([sent]) => sent.status)).toEqual([
      "push",
      null,
    ]);
    expect(await hook.setSharesWeek("a", false)).toBe(true);
    expect(callable).toHaveBeenLastCalledWith({
      action: "share",
      spaceId: "a",
      shares: false,
    });
  });

  it("says when the server would not take it", async () => {
    callable.mockRejectedValue(new Error("permission-denied"));
    const hook = await mounted();
    expect(await hook.cheer("a", ["maya"])).toBeNull();
    expect(await hook.setStatus("a", "easy")).toBe(false);
    expect(await hook.setSharesWeek("a", true)).toBe(false);
  });
});
