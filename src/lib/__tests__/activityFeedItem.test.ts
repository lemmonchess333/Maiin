import { describe, expect, it } from "vitest";
import { activityToFeedItem, createdAtMs } from "../activityFeedItem";

describe("createdAtMs", () => {
  it("reads every shape a post time arrives in", () => {
    expect(createdAtMs(5)).toBe(5);
    expect(createdAtMs(new Date(7))).toBe(7);
    expect(createdAtMs({ toMillis: () => 9 })).toBe(9);
    expect(createdAtMs({ toDate: () => new Date(11) })).toBe(11);
    expect(createdAtMs(undefined)).toBe(0);
  });
});

describe("activityToFeedItem", () => {
  it("carries the post's own fields to the card", () => {
    const fi = activityToFeedItem("p1", {
      authorId: "a",
      authorName: "Maya",
      type: "workout",
      prCount: 2,
      avgPace: 318,
      kudosCount: 3,
    });
    expect(fi).toMatchObject({
      id: "p1",
      activityId: "p1",
      authorName: "Maya",
      type: "workout",
      kudosCount: 3,
    });
    expect(fi.activity).toMatchObject({ id: "p1", prCount: 2, avgPace: 318 });
    expect(fi.authorPhotoURL).toBeUndefined();
  });
});
