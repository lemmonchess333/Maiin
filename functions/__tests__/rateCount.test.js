/**
 * `isOverCount` when the count itself cannot be kept. What it counts and
 * where it stops is driven against the emulator, in
 * integration/rateLimiter.test.js.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { isOverCount } = require("../rateLimiter");

const db = (ref) => ({ collection: () => ({ doc: () => ref }) });

afterEach(() => vi.restoreAllMocks());

describe("isOverCount", () => {
  it.each([
    [
      "read",
      { get: () => Promise.reject(new Error("down")), set: async () => {} },
    ],
    [
      "written",
      {
        get: async () => ({ exists: false }),
        set: () => Promise.reject(new Error("down")),
      },
    ],
  ])(
    "lets the call through when the count can't be %s, and says so",
    async (_n, ref) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(await isOverCount(db(ref), "u", "a", 3, 60_000)).toBe(false);
      expect(log).toHaveBeenCalledOnce();
    }
  );

  it("asks for no transaction", async () => {
    const ref = {
      get: async () => ({ exists: true, data: () => ({ count: 4 }) }),
      set: vi.fn(async () => {}),
    };
    // `db` here has no runTransaction to call.
    expect(await isOverCount(db(ref), "u", "a", 3, 60_000)).toBe(true);
    expect(ref.set).toHaveBeenCalledOnce();
  });
});
