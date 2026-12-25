/**
 * A drawing of the phone's screen keeps the default sizes at every text
 * setting (`fixed-type` in index.css). It does that by giving each type
 * step its size in px, so a step added to the scale, or resized, has to be
 * given there too: one left out grows with larger text inside a frame that
 * does not, which is what the Pro page's scan demo did.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const read = (file: string) =>
  readFileSync(resolve(__dirname, "../..", file), "utf8");

const css = read("index.css");
const tokens = read("styles/tokens.css");

/** A token's size at the default text setting, where 1rem is 16px. */
function px(value: string): number {
  return [...value.matchAll(/([\d.]+)(rem|px)/g)].reduce(
    (sum, [, n, unit]) => sum + Number(n) * (unit === "rem" ? 16 : 1),
    0
  );
}

describe("fixed-type", () => {
  const drawn = css.match(/@utility fixed-type \{([\s\S]*?)\n\}/)?.[1] ?? "";
  const steps = [
    ...css.matchAll(/^ {2}(--text-[a-z0-9]+): var\((--ds-text-[a-z0-9]+)\);/gm),
  ];

  it("gives every step of the type scale its default size in px", () => {
    expect(steps.length).toBeGreaterThan(10);
    for (const [, step, token] of steps) {
      const size = tokens.match(new RegExp(`${token}: ([^;]+);`))?.[1] ?? "";
      expect(drawn, step).toContain(`${step}: ${px(size)}px;`);
    }
  });

  it("gives back every line height and tracking compact-type changes", () => {
    /* The Pro page is `compact-type` and draws the scan demo inside it. */
    const compact =
      css.match(/@utility compact-type \{([\s\S]*?)\n\}/)?.[1] ?? "";
    const changed = [...compact.matchAll(/(--text-[a-z0-9]+--[a-z-]+): /g)].map(
      ([, name]) => name
    );
    expect(changed.length).toBeGreaterThan(5);
    for (const name of changed) {
      const scale = css.match(new RegExp(`${name}: ([^;]+);`))?.[1];
      expect(drawn, name).toContain(`${name}: ${scale};`);
    }
  });

  it("measures nothing in rem", () => {
    expect(drawn).toContain("--spacing: 4px;");
    expect(drawn).not.toMatch(/\drem/);
  });

  it("is on the scan demo's drawing", () => {
    expect(read("components/paywall/ScanDemo.tsx")).toMatch(
      /className="[^"]*\bfixed-type\b/
    );
  });

  /* A length written in rem grows whatever the drawing says: the macros
     fell onto a second row at double text. `--spacing(n)` is the same
     length everywhere else, and is held in here. */
  it("holds the app's own parts it draws, which measure in tokens", () => {
    for (const part of [
      "nutrition/PortionFigures",
      "nutrition/PortionLeftLine",
      "food/CalorieRing",
      "food/FoodWeekStrip",
      "food/MacroColumn",
      "paywall/DemoTabBar",
      "paywall/ScanDemo",
      "ui/SectionLabel",
    ])
      expect(read(`components/${part}.tsx`), part).not.toMatch(/\d(\.\d+)?rem/);
  });
});
