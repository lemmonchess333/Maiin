// @vitest-environment jsdom
/**
 * The other tabs' code comes once the first page has been up for a moment,
 * one tab at a time, and once an opening however often Layout asks.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { restoreRealTimers } from "@/test/fakeTimers";

const loaded = vi.hoisted(() => [] as string[]);
vi.mock("@/pages/Food", () => {
  loaded.push("food");
  return { default: () => null };
});
vi.mock("@/pages/History", () => {
  loaded.push("history");
  return { default: () => null };
});

import { WARM_TABS_AFTER_MS, warmTabs } from "../preloadTab";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  restoreRealTimers();
});

it("leaves the first page alone, then fetches each tab once", async () => {
  warmTabs(["/food", "/history"]);
  warmTabs(["/food", "/history"]);
  await vi.advanceTimersByTimeAsync(WARM_TABS_AFTER_MS - 1);
  expect(loaded).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  await vi.waitFor(() => expect(loaded).toEqual(["food"]));
  await vi.waitFor(async () => {
    await vi.advanceTimersByTimeAsync(250);
    expect(loaded).toEqual(["food", "history"]);
  });
});
