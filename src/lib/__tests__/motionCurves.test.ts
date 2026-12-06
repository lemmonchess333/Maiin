/**
 * The app moves with three curves and two springs (DESIGN_GUIDE §8, owner
 * 6 December 2026), named in `src/lib/motion.ts` and, for CSS and
 * Tailwind, in `src/index.css`'s theme. They were 11 curves, 14 springs
 * and 21 `transition-all`s, each chosen where it was written, so no two
 * parts of the app moved alike.
 *
 * Read from the source, as the other design guards read it: a curve, a
 * spring or a built-in ease written anywhere else fails here, with the
 * few that are meant listed below with their reason.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, globSync } from "node:fs";
import {
  EASE_DRAWER,
  EASE_MOVE,
  EASE_OUT,
  EASE_OVERSHOOT,
  cssEase,
} from "../motion";

const SOURCES = globSync("src/**/*.{ts,tsx,css}", {
  cwd: process.cwd(),
}).filter(
  (f) => !f.includes("__tests__") && !/\.test\./.test(f) && !f.endsWith(".d.ts")
);

const read = (file: string) => readFileSync(file, "utf8");

/** `file:line` of each match in the source, leaving out `allowed` files. */
function sites(pattern: RegExp, allowed: readonly string[] = []): string[] {
  const found: string[] = [];
  for (const file of SOURCES) {
    if (allowed.includes(file)) continue;
    read(file)
      .split("\n")
      .forEach((line, index) => {
        if (pattern.test(line)) found.push(`${file}:${index + 1}`);
      });
  }
  return found;
}

describe("the theme and motion.ts hold the same curves", () => {
  const css = read("src/index.css");
  const themed = (name: string) =>
    new RegExp(`--${name}:\\s*([^;]+);`).exec(css)?.[1].trim();

  it.each([
    ["ease-out", EASE_OUT],
    ["ease-move", EASE_MOVE],
    ["ease-drawer", EASE_DRAWER],
    ["ease-overshoot", EASE_OVERSHOOT],
  ] as const)("--%s", (name, curve) => {
    expect(themed(name)).toBe(cssEase(curve));
  });

  it("the arriving curve is what a transition class draws by default", () => {
    expect(themed("default-transition-timing-function")).toBe(
      "var(--ease-out)"
    );
  });
});

describe("a curve is written in one place", () => {
  it("no cubic-bezier outside the theme and motion.ts", () => {
    expect(
      sites(/cubic-bezier\(/, [
        "src/index.css",
        "src/lib/motion.ts",
        // The launch is the brand's own piece: the stem's slower climb
        // and the mark's breathing while the app loads are tuned to it.
        "src/components/LaunchSplash.tsx",
      ])
    ).toEqual([]);
    // The theme's own four, and no fifth.
    expect(read("src/index.css").match(/cubic-bezier\(/g)).toHaveLength(4);
  });

  it("framer takes a named curve, not its weak built-in ease-out or a list of numbers", () => {
    expect(sites(/ease:\s*"ease(?:Out|In)"/)).toEqual([]);
    expect(sites(/ease:\s*\[\s*[\d.]/, ["src/lib/motion.ts"])).toEqual([]);
  });

  it("a spring is one of the two, or the water's own", () => {
    expect(
      sites(/type:\s*"spring"/, [
        "src/lib/motion.ts",
        // Water rises slowly and rocks once, as water does.
        "src/components/home/WaterCard.tsx",
      ])
    ).toEqual([]);
  });

  it("nothing transitions every property", () => {
    expect(sites(/\btransition-all\b/)).toEqual([]);
  });
});
