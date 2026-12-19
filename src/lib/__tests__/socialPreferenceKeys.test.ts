// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { socialPreferenceKey } from "../socialPreferenceKeys";

describe("socialPreferenceKey", () => {
  it("scopes a family by uid so two accounts never collide", () => {
    const a = socialPreferenceKey("user-a", "unread-last-seen");
    const b = socialPreferenceKey("user-b", "unread-last-seen");
    expect(a).not.toBe(b);
    expect(a).toContain("user-a");
    expect(b).toContain("user-b");
  });

  it("is stable for a given (uid, family)", () => {
    expect(socialPreferenceKey("me", "unread-last-seen")).toBe(
      socialPreferenceKey("me", "unread-last-seen")
    );
  });

  it("produces distinct keys per family", () => {
    const uid = "me";
    const keys = new Set([
      socialPreferenceKey(uid, "unread-last-seen"),
      socialPreferenceKey(uid, "feed-following-last-viewed"),
      socialPreferenceKey(uid, "feed-explore-last-viewed"),
    ]);
    expect(keys.size).toBe(3);
  });
});
