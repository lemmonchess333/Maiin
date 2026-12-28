import { describe, it, expect } from "vitest";
import { activeTabForPath } from "../activeTab";

describe("activeTabForPath", () => {
  it("maps each tab's own route", () => {
    expect(activeTabForPath("/")).toBe("/");
    expect(activeTabForPath("/food")).toBe("/food");
    expect(activeTabForPath("/program")).toBe("/program");
    expect(activeTabForPath("/history")).toBe("/history");
    expect(activeTabForPath("/social")).toBe("/social");
  });

  it("maps subtree routes to their owning tab", () => {
    expect(activeTabForPath("/history/exercise/Bench%20Press")).toBe(
      "/history"
    );
    expect(activeTabForPath("/user/abc123")).toBe("/social");
  });

  it("keeps the Social tab on its league, spaces and space posts", () => {
    for (const path of [
      "/league",
      "/league/",
      "/space/london-marathon",
      "/space/london-marathon/",
      "/space/london-marathon/post/post-123",
    ]) {
      expect(activeTabForPath(path)).toBe("/social");
    }
  });

  it("keeps the Social tab on a post and on who follows whom", () => {
    for (const path of ["/activity/a1", "/followers", "/following"]) {
      expect(activeTabForPath(path)).toBe("/social");
      expect(activeTabForPath(`${path}/`)).toBe("/social");
      expect(activeTabForPath(path, { from: "home" })).toBeNull();
    }
    expect(activeTabForPath("/activity")).toBeNull();
    expect(activeTabForPath("/followers-you")).toBeNull();
  });

  it("returns NO tab for routes outside every subtree (the bug)", () => {
    // The exact routes the audit flagged with a false Food highlight.
    expect(activeTabForPath("/upgrade")).toBeNull();
    expect(activeTabForPath("/run/abc123")).toBeNull();
    // /crew/* retired with crews (2026-07-20) — no longer a Social route.
    expect(activeTabForPath("/crew/xyz")).toBeNull();
    // …and the rest of the no-tab surfaces.
    expect(activeTabForPath("/run")).toBeNull();
    expect(activeTabForPath("/run-summary")).toBeNull();
    expect(activeTabForPath("/settings")).toBeNull();
    expect(activeTabForPath("/settings/lift-plan")).toBeNull();
    expect(activeTabForPath("/routine/r1")).toBeNull();
    expect(activeTabForPath("/diagnostics")).toBeNull();
    expect(activeTabForPath("/privacy")).toBeNull();
  });

  it("does not let a tab name as a path PREFIX leak (e.g. /foodie)", () => {
    expect(activeTabForPath("/foodie")).toBeNull();
    expect(activeTabForPath("/programme-x")).toBeNull();
    expect(activeTabForPath("/historyx")).toBeNull();
    expect(activeTabForPath("/leagues")).toBeNull();
    expect(activeTabForPath("/league-table")).toBeNull();
    expect(activeTabForPath("/spaces")).toBeNull();
    expect(activeTabForPath("/spacecraft")).toBeNull();
    expect(activeTabForPath("/space")).toBeNull();
  });

  it("tolerates a trailing slash", () => {
    expect(activeTabForPath("/food/")).toBe("/food");
    expect(activeTabForPath("/upgrade/")).toBeNull();
    expect(activeTabForPath("/")).toBe("/");
  });

  it("keeps the tab bar neutral for own badges or a profile opened from Home", () => {
    expect(
      activeTabForPath("/user/abc123", { search: "?badges=all" })
    ).toBeNull();
    expect(activeTabForPath("/user/abc123", { from: "home" })).toBeNull();
    expect(activeTabForPath("/user/abc123", { from: "social" })).toBe(
      "/social"
    );
  });
});
