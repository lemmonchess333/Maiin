/**
 * Who a Circle passes to, TS↔JS mirror pin.
 *
 * The server hands the Circle on (`leaveGoalSpace`) and the owner's Leave
 * names who it will be. A drift between the two orders is a Leave that
 * names one person while the Circle goes to another, so every case is run
 * through both copies.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { heirOrder, ownerLeaveLines } from "../circleHeir";
import type { GoalSpaceMember } from "../goalSpaceTypes";

const require = createRequire(import.meta.url);
const server = require("../../../../functions/lib/goalSpaceMembership.js") as {
  heirOrder: (
    members: { uid: string; joinedAt?: unknown }[],
    departingUid: string
  ) => string[];
};

const CASES: Record<string, { uid: string; joinedAt?: unknown }[]> = {
  "joined in order": [
    { uid: "olive", joinedAt: 1 },
    { uid: "sam", joinedAt: 2 },
    { uid: "maya", joinedAt: 3 },
  ],
  "stored out of order": [
    { uid: "maya", joinedAt: 30 },
    { uid: "olive", joinedAt: 1 },
    { uid: "sam", joinedAt: 20 },
  ],
  "a tie, broken by uid": [
    { uid: "olive", joinedAt: 1 },
    { uid: "zoe", joinedAt: 5 },
    { uid: "ade", joinedAt: 5 },
  ],
  "no join time, or a bad one, goes last": [
    { uid: "olive", joinedAt: 1 },
    { uid: "ade" },
    { uid: "sam", joinedAt: Number.NaN },
    { uid: "maya", joinedAt: "2" },
    { uid: "zoe", joinedAt: 9 },
  ],
  "only the owner": [{ uid: "olive", joinedAt: 1 }],
  "nobody at all": [],
};

describe("heirOrder — the server and the app agree", () => {
  for (const [name, members] of Object.entries(CASES)) {
    it(name, () => {
      expect(heirOrder(members, "olive")).toEqual(
        server.heirOrder(members, "olive")
      );
    });
  }

  it("never offers the Circle to the owner leaving it", () => {
    expect(heirOrder(CASES["stored out of order"], "olive")).toEqual([
      "sam",
      "maya",
    ]);
  });
});

function member(uid: string, displayName: string, joinedAt: number) {
  return {
    uid,
    displayName,
    photoURL: null,
    role: "member",
    joinedAt,
  } as GoalSpaceMember;
}

describe("ownerLeaveLines", () => {
  it("names the first member in the order, and says the next would follow", () => {
    expect(
      ownerLeaveLines(
        [
          member("olive", "Olive", 1),
          member("maya", "Maya", 3),
          member("sam", "Sam", 2),
        ],
        "olive"
      )
    ).toEqual({
      lead: "Sam will look after the circle.",
      detail: "If they can’t take it on, it goes to whoever joined next.",
    });
  });

  it("says the circle ends if the one other member can't take it", () => {
    expect(
      ownerLeaveLines(
        [member("olive", "Olive", 1), member("sam", "Sam", 2)],
        "olive"
      ).detail
    ).toBe("If they can’t take it on, the circle ends.");
  });

  it("says it ends when nobody else is in it", () => {
    expect(ownerLeaveLines([member("olive", "Olive", 1)], "olive")).toEqual({
      lead: "No one else is in the circle, so it ends when you leave.",
      detail: null,
    });
  });
});
