import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import path from "node:path";

const req = createRequire(import.meta.url);
const { lazyRequire } = req("../lib/lazyRequire");

describe("lazyRequire", () => {
  it("defers loading until the first property read and caches thereafter", () => {
    let loads = 0;
    const fakeRequire = (id) => {
      loads += 1;
      return { id, double: (n) => n * 2 };
    };

    const mod = lazyRequire(fakeRequire, "./demo");
    expect(loads).toBe(0);

    expect(mod.double(21)).toBe(42);
    expect(loads).toBe(1);

    expect(mod.id).toBe("./demo");
    expect("double" in mod).toBe(true);
    expect(Object.keys(mod)).toEqual(["id", "double"]);
    expect(loads).toBe(1);
  });

  it("keeps heavyweight handler-only modules unloaded when functions/index.js boots", () => {
    const deferred = [
      "../accountDeletion",
      "../lib/leagues",
      "../lib/programCommands",
      "../lib/segments",
      "../lib/medals",
      "../lib/socialFanout",
      "../lib/mealPurge",
      "../lib/sharedCards",
    ].map((rel) => req.resolve(rel));

    for (const resolved of deferred) {
      delete req.cache[resolved];
    }
    const indexPath = req.resolve("../index");
    delete req.cache[indexPath];

    const idx = req("../index");
    expect(Object.keys(idx).length).toBeGreaterThan(100);

    for (const resolved of deferred) {
      expect(
        req.cache[resolved],
        `${path.basename(resolved)} should remain deferred until a handler invokes it`
      ).toBeUndefined();
    }
  });
});
