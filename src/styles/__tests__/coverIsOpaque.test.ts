/**
 * What covers other content is opaque in both themes. `bg-muted` is a 12%
 * fill in light (index.css), so a scan's warning that stuck to the top of
 * its sheet had the food list sliding through its words. Such a box takes
 * `bg-card`, or `bg-[hsl(var(--muted))]`, and may keep `dark:bg-muted`,
 * which is opaque there (DESIGN_GUIDE, Surfaces).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = resolve("src");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
  (file) => file.endsWith(".tsx") && !file.includes("__tests__")
);

describe("a box that covers what is behind it", () => {
  it("does not stick with a see-through ground", () => {
    const seeThrough: string[] = [];
    for (const file of files) {
      const source = readFileSync(join(SRC, file), "utf8");
      for (const [, classes] of source.matchAll(/["'`]([^"'`]*)["'`]/g)) {
        const words = classes.split(/\s+/);
        if (words.includes("sticky") && words.includes("bg-muted"))
          seeThrough.push(`${file}: ${classes}`);
      }
    }
    expect(files.length).toBeGreaterThan(300);
    expect(seeThrough).toEqual([]);
  });
});
