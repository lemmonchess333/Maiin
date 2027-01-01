/**
 * The words for who trained today in a Space (`trainedToday`): each is held
 * to the sessions read. The sentence itself is drawn and read back in
 * `SpacesFeed.test.tsx`.
 */
import { describe, expect, it } from "vitest";
import type { FeedItem } from "@/lib/activityFeedTypes";
import { trainedToday } from "../trainedToday";

const session = (
  name: string,
  type: "run" | "workout" = "run",
  activity: FeedItem["activity"] = {}
): FeedItem => ({
  id: `${name}-${type}`,
  activityId: `${name}-${type}`,
  authorId: name.toLowerCase(),
  authorName: name,
  type,
  summary: "",
  createdAt: null,
  activity,
});
const runs = (...names: string[]) => names.map((n) => session(n));
const said = (sessions: FeedItem[], more = false) => {
  const line = trainedToday(sessions, { viewerUid: "me", more });
  return line && [line.names, line.rest, line.verb];
};

describe("who is named", () => {
  it("up to three people by first name, newest first", () => {
    expect(said(runs("Maya Chen"))).toEqual([["Maya"], null, "ran"]);
    expect(said(runs("Maya Chen", "Tom Hill"))).toEqual([
      ["Maya", "Tom"],
      null,
      "ran",
    ]);
    expect(said(runs("Maya", "Tom", "Jess"))).toEqual([
      ["Maya", "Tom", "Jess"],
      null,
      "ran",
    ]);
  });

  it("someone with two sessions once", () => {
    expect(said(runs("Maya", "Maya", "Tom"))?.[0]).toEqual(["Maya", "Tom"]);
  });

  it("five or more as two names and a number", () => {
    expect(said(runs("Maya", "Tom", "Jess", "Dan", "Kofi"))).toEqual([
      ["Maya", "Tom"],
      3,
      "ran",
    ]);
  });

  it("four as two names and others: no number under three", () => {
    expect(said(runs("Maya", "Tom", "Jess", "Dan"))?.[1]).toBe("others");
  });

  it("never a number when the page of rows was full", () => {
    const six = runs("Maya", "Tom", "Jess", "Dan", "Kofi", "Priya");
    expect(said(six, true)).toEqual([["Maya", "Tom"], "others", "trained"]);
    // One busy person filled it: nobody else is claimed.
    expect(said(runs("Maya", "Maya", "Maya"), true)).toEqual([
      ["Maya"],
      null,
      "trained",
    ]);
  });

  it("two people with one first name by their full names", () => {
    expect(said(runs("Tom Hill", "Tom Ba", "Maya Chen"))?.[0]).toEqual([
      "Tom Hill",
      "Tom Ba",
      "Maya",
    ]);
  });
});

describe("the reader", () => {
  it("is You, first, when someone else trained too", () => {
    expect(
      said([session("Maya"), { ...session("Sam Lee"), authorId: "me" }])?.[0]
    ).toEqual(["You", "Maya"]);
  });

  it("alone gets no line, as nobody does", () => {
    expect(said([{ ...session("Sam Lee"), authorId: "me" }])).toBeNull();
    expect(said([])).toBeNull();
  });
});

describe("what they did", () => {
  it("lifted when every session was a lift", () => {
    expect(
      said([session("Maya", "workout"), session("Tom", "workout")])?.[2]
    ).toBe("lifted");
  });

  it("trained for a mix, and for a circuit", () => {
    expect(said([session("Maya"), session("Tom", "workout")])?.[2]).toBe(
      "trained"
    );
    expect(
      said([session("Maya", "workout", { circuit: { rounds: 3 } })])?.[2]
    ).toBe("trained");
  });
});

it("draws three faces at most", () => {
  const line = trainedToday(runs("Maya", "Tom", "Jess", "Dan", "Kofi"), {
    viewerUid: "me",
    more: false,
  });
  expect(line?.faces.map((p) => p.uid)).toEqual(["maya", "tom", "jess"]);
});
