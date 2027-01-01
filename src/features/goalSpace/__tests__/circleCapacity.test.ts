/** The one moment capacity changes what you can do. */
import { describe, it, expect } from "vitest";
import { isFull, leadsWithInvite } from "../circleCapacity";

describe("circle capacity", () => {
  it("treats an over-count as full rather than as room", () => {
    // memberCount is maintained by a transaction and should never exceed
    // the cap, but a `>` reading is the safe one: the alternative offers
    // an invite into a circle the server will refuse.
    expect(isFull({ memberCount: 8, maxMembers: 8 })).toBe(true);
    expect(isFull({ memberCount: 9, maxMembers: 8 })).toBe(true);
    expect(isFull({ memberCount: 7, maxMembers: 8 })).toBe(false);
  });

  it("reads the ceiling off the circle, not off a constant", () => {
    // maxMembers is persisted per circle (clamped to GOAL_SPACE_MAX_MEMBERS
    // on parse), and the server compares against the stored value.
    expect(isFull({ memberCount: 4, maxMembers: 4 })).toBe(true);
    expect(isFull({ memberCount: 4, maxMembers: 8 })).toBe(false);
  });
});

describe("leadsWithInvite", () => {
  const space = (memberCount: number) => ({ memberCount, maxMembers: 8 });

  it("is a circle of one its owner can invite to", () => {
    expect(leadsWithInvite({ space: space(1), inviteCode: "K7P49M2H" })).toBe(
      true
    );
  });

  it("is not once someone has joined", () => {
    expect(leadsWithInvite({ space: space(2), inviteCode: "K7P49M2H" })).toBe(
      false
    );
  });

  it("is not for a member left alone without the code", () => {
    expect(leadsWithInvite({ space: space(1), inviteCode: null })).toBe(false);
  });
});
