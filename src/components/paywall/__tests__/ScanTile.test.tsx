/**
 * The trial offer's scan tile (owner, 6 December 2026, DESIGN_GUIDE §14w):
 * the Pro demo's own plate being read, at a thumbnail's size. A sample,
 * called one, in the demo's own figures; its motion is CSS that Reduce
 * Motion turns off, leaving the photo read.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import ScanTile from "../ScanTile";
import { SCAN_DEMO_RESULT } from "../scanDemoResult";

afterEach(cleanup);

describe("ScanTile", () => {
  it("is one picture, called a sample, with the demo's own figures", () => {
    render(<ScanTile />);
    const tile = screen.getByRole("img");
    const name = tile.getAttribute("aria-label") ?? "";
    expect(name).toMatch(/^Sample: /);
    expect(name).toContain(SCAN_DEMO_RESULT.title.toLowerCase());
    expect(name).toContain(`${SCAN_DEMO_RESULT.calories} kcal`);
    expect(name).toContain(`${SCAN_DEMO_RESULT.protein}g protein`);
    // What it draws is hidden: the name says it once.
    for (const child of tile.children)
      expect(child.getAttribute("aria-hidden")).toBe("true");
    expect(tile.textContent).toContain(String(SCAN_DEMO_RESULT.calories));
  });

  it("draws its words in the stage's colours, over the photograph", () => {
    const { container } = render(<ScanTile />);
    const result = container.querySelector(".scan-tile-result")!;
    expect(result).toHaveClass("bg-stage", "text-stage-foreground");
    // No theme colour that changes under it, and no raw white or black.
    expect(container.innerHTML).not.toMatch(
      /text-(white|black|foreground)\b|bg-(white|black|card)\b/
    );
  });

  it("moves only under no-preference, and only transform and opacity", () => {
    const css = readFileSync("src/styles/animations.css", "utf8");
    const from = css.indexOf("THE TRIAL OFFER'S SCAN");
    const section = css.slice(from, css.indexOf("/* ───", from + 1));
    const gated = section.slice(
      section.indexOf("@media (prefers-reduced-motion: no-preference)")
    );
    for (const name of ["line", "result"]) {
      expect(gated).toContain(`animation: scan-tile-${name} `);
      expect(section.slice(0, section.length - gated.length)).not.toContain(
        `animation: scan-tile-${name} `
      );
    }
    const frames = [
      ...section.matchAll(/@keyframes scan-tile-[a-z]+ \{([\s\S]*?)\n\}/g),
    ]
      .map((m) => m[1])
      .join("\n");
    const props = new Set(
      [...frames.matchAll(/^\s+([a-z-]+):/gm)].map((m) => m[1])
    );
    expect([...props].sort()).toEqual(["opacity", "transform"]);
  });

  it("stands read under Reduce Motion: the line unseen, the result shown", () => {
    const { container } = render(<ScanTile />);
    // The classes alone, with no animation running (jsdom runs none).
    expect(container.querySelector(".scan-tile-line")).toHaveClass("opacity-0");
    expect(container.querySelector(".scan-tile-result")).not.toHaveClass(
      "opacity-0"
    );
  });
});
