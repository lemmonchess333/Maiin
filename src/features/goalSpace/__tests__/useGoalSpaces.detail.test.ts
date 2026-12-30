import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

/**
 * What a Circle's sheet is told: a failed read is null, never a Circle with
 * nobody in it (the owner's Leave then said it would end), a Circle its
 * reader has been taken out of is one they have left, and a removal
 * comes back with the Circle as it now stands, its new code included.
 */

const callable = vi.hoisted(() => vi.fn());
const names = vi.hoisted(() => [] as string[]);
vi.mock("@/lib/firebase", () => ({ db: {} }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/dateHelpers", () => ({ localWeekKey: () => "2026-07-13" }));
vi.mock("firebase/functions", () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn((_functions: unknown, name: string) => {
    names.push(name);
    return callable;
  }),
}));
vi.mock("firebase/firestore");

import {
  useGoalSpaces,
  type CircleDetail,
  type RemoveOutcome,
} from "../useGoalSpaces";
import {
  failNextFirestore,
  resetFirestore,
  seedFirestore,
  unfiredFailures,
} from "@/test/firestoreHarness";

const SPACE = {
  id: "c1",
  type: "race",
  title: "Spring half",
  visibility: "invite_only",
  ownerId: "me",
  memberCount: 2,
  maxMembers: 8,
  targetDate: null,
  active: true,
  createdAt: 1,
  inviteCode: "OLD1CODE",
};
const member = (uid: string, joinedAt: number) => ({
  uid,
  displayName: uid,
  photoURL: null,
  role: "member",
  joinedAt,
});

function seedCircle() {
  seedFirestore({
    "users/me/journeys/c1": { goalSpaceId: "c1" },
    "goalSpaces/c1": SPACE,
    "goalSpaces/c1/members/me": member("me", 1),
    "goalSpaces/c1/members/sam": member("sam", 2),
  });
}

async function mounted() {
  const { result } = renderHook(() => useGoalSpaces("me"));
  await act(async () => {});
  return result;
}

beforeEach(() => {
  resetFirestore();
  callable.mockReset();
  names.length = 0;
});

describe("useGoalSpaces.loadDetail", () => {
  it("reads who is in it, first to join first", async () => {
    seedCircle();
    const hook = await mounted();
    const detail = (await hook.current.loadDetail("c1")) as CircleDetail;
    expect(detail.members.map((m) => m.uid)).toEqual(["me", "sam"]);
  });

  /** Reads the Circle, whose members the rules now refuse. */
  async function refused(
    hook: Awaited<ReturnType<typeof mounted>>
  ): Promise<unknown> {
    failNextFirestore("getDocs", {
      path: "goalSpaces/c1/members",
      code: "permission-denied",
    });
    let detail: unknown;
    await act(async () => {
      detail = await hook.current.loadDetail("c1");
    });
    expect(unfiredFailures()).toEqual([]);
    return detail;
  }

  it("is left once its owner has taken the reader out, and the list lets it go", async () => {
    seedCircle();
    const hook = await mounted();
    expect(hook.current.circles).toHaveLength(1);
    // removeGoalSpaceMember deletes the membership and this link to it.
    resetFirestore();
    seedFirestore({ "goalSpaces/c1": SPACE });
    expect(await refused(hook)).toBe("left");
    expect(hook.current.circles).toEqual([]);
  });

  it("is null when the read is refused and the list still has it, or can’t be read", async () => {
    seedCircle();
    const hook = await mounted();
    expect(await refused(hook)).toBeNull();
    expect(hook.current.circles).toHaveLength(1);

    failNextFirestore("getDocs", {
      path: "users/me/journeys",
      code: "unavailable",
    });
    expect(await refused(hook)).toBeNull();
  });

  it.each(["goalSpaces/c1/members", "goalSpaces/c1/events"])(
    "is null when %s could not be read",
    async (path) => {
      seedCircle();
      const hook = await mounted();
      failNextFirestore("getDocs", { path, code: "unavailable" });
      expect(await hook.current.loadDetail("c1")).toBeNull();
      expect(unfiredFailures()).toEqual([]);
    }
  );

  it("is null when the members read leaves out the reader", async () => {
    // What a phone with no signal answers for a Circle it never read.
    seedFirestore({ "goalSpaces/c1": SPACE });
    const hook = await mounted();
    expect(await hook.current.loadDetail("c1")).toBeNull();
  });

  it("still opens when only this week’s own check-in could not be read", async () => {
    seedCircle();
    const hook = await mounted();
    failNextFirestore("getDoc", {
      path: "goalSpaces/c1/events/me_2026-07-13",
      code: "unavailable",
    });
    const detail = (await hook.current.loadDetail("c1")) as CircleDetail;
    expect(unfiredFailures()).toEqual([]);
    expect(detail.members).toHaveLength(2);
  });
});

describe("useGoalSpaces.removeMember", () => {
  it("asks the server, and hands back the new code and count", async () => {
    seedCircle();
    const hook = await mounted();
    callable.mockImplementation(async () => {
      seedFirestore({
        "goalSpaces/c1": { ...SPACE, memberCount: 1, inviteCode: "NEW2CODE" },
      });
      return { data: { ok: true } };
    });
    let outcome!: RemoveOutcome;
    await act(async () => {
      outcome = await hook.current.removeMember("c1", "sam");
    });
    expect(names).toContain("removeGoalSpaceMember");
    expect(callable).toHaveBeenCalledWith({ spaceId: "c1", memberUid: "sam" });
    expect(outcome).toMatchObject({
      ok: true,
      circle: { inviteCode: "NEW2CODE", space: { memberCount: 1 } },
    });
    // The Circle's row has them too.
    expect(hook.current.circles[0].inviteCode).toBe("NEW2CODE");
  });

  it("says so when the server refuses", async () => {
    seedCircle();
    const hook = await mounted();
    callable.mockRejectedValue(new Error("permission-denied"));
    let outcome!: RemoveOutcome;
    await act(async () => {
      outcome = await hook.current.removeMember("c1", "sam");
    });
    expect(outcome).toEqual({ ok: false });
  });
});
