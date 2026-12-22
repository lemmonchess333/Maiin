/**
 * A layer pinned to the screen covers it, wherever in a page it is written.
 *
 * Tailwind's `space-y-*` gives every child but the last a bottom margin,
 * and a `fixed inset-0` box pays that margin out of its own height. The
 * live workout is drawn inside Train's `space-y-4` page, so it ended 16px
 * above the foot of the phone with Train's list showing under it
 * (TestFlight build 38). The rule in index.css takes the margin off; the
 * signed-in spec `e2e/homeStart.auth.spec.ts` measures the workout itself.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../../index.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  ""
);

describe("layers pinned to the screen", () => {
  const rule = /^\.fixed:is\(([^)]*)\)\s*\{([^}]*)\}/m.exec(css);

  it("take no margin from the stack they are written in", () => {
    expect(rule?.[2]).toMatch(/margin-block:\s*0;/);
    expect(rule?.[1].split(/,\s*/).sort()).toEqual([
      ".bottom-0",
      ".inset-0",
      ".top-0",
    ]);
  });

  it("are set outside Tailwind's layers, where the rule beats the stack's", () => {
    const before = css.slice(0, rule?.index ?? 0);
    const depth =
      (before.match(/\{/g)?.length ?? 0) - (before.match(/\}/g)?.length ?? 0);
    expect(rule).not.toBeNull();
    expect(depth).toBe(0);
  });
});
