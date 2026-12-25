/**
 * The brand mark (DS3, DS7): the app icon's T, its stem rising into its
 * bar, small enough for Home's date line. Decorative, in the brand purple.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import BrandMark from "../BrandMark";
import { MARK_VIEWBOX } from "@/lib/brandMark";

afterEach(cleanup);

describe("BrandMark", () => {
  it("is decorative: hidden from assistive tech and out of the tab order", () => {
    const { container } = render(<BrandMark />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("focusable", "false");
  });

  it("is the app icon's geometry, not a redrawing of it", () => {
    const icon = readFileSync(
      resolve(process.cwd(), "src/assets/brand/app-icon.svg"),
      "utf8"
    );
    const { container } = render(<BrandMark />);
    const [bar, stem] = [...container.querySelectorAll("path")];
    // The icon declares each shape by id; the generators read them so.
    const declared = (id: string) =>
      new RegExp(`<path id="${id}"([^>]*)>`).exec(icon)?.[1];
    expect(declared("bar")).toContain(`d="${bar.getAttribute("d")}"`);
    expect(declared("stem")).toContain(`d="${stem.getAttribute("d")}"`);
    expect(container.querySelectorAll("path")).toHaveLength(2);
  });

  it("fits its box: the two shapes fill the viewBox edge to edge", () => {
    const [x, y, w, h] = MARK_VIEWBOX.split(" ").map(Number);
    const { container } = render(<BrandMark />);
    const [bar, stem] = [...container.querySelectorAll("path")].map((p) =>
      p.getAttribute("d")!
    );
    // Every number of the bar is an x or a y inside the box, and the bar
    // reaches its top and both its sides; the stem ends on its bottom edge.
    const at = (d: string, axis: 0 | 1) => {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const [, cmd, rest] of d.matchAll(/([MLHVQ])([^MLHVQZ]*)/g)) {
        const n = rest.trim().split(/\s+/).map(Number);
        if (cmd === "H") xs.push(...n);
        else if (cmd === "V") ys.push(...n);
        else n.forEach((v, i) => (i % 2 ? ys : xs).push(v));
      }
      return axis === 0 ? xs : ys;
    };
    expect(Math.min(...at(bar, 0))).toBe(x);
    expect(Math.max(...at(bar, 0))).toBe(x + w);
    expect(Math.min(...at(bar, 1))).toBe(y);
    expect(Math.max(...at(stem, 1))).toBe(y + h);
    expect(Math.min(...at(stem, 0))).toBeGreaterThanOrEqual(x);
    expect(Math.max(...at(stem, 0))).toBeLessThanOrEqual(x + w);
  });

  it("is the Watch app's icon as well as the phone's", () => {
    // The Watch kept the hexagon for six weeks after the logo changed,
    // because no generator wrote its icon.
    const icon = (path: string) =>
      readFileSync(resolve(process.cwd(), "ios/App", path));
    expect(
      icon(
        "TroposWatch/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png"
      ).equals(
        icon("App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png")
      )
    ).toBe(true);
  });

  it("fills both shapes in the brand purple, with no cut in a page colour", () => {
    const { container } = render(<BrandMark />);
    expect(container.querySelector("svg")).toHaveClass("text-lifting");
    for (const path of container.querySelectorAll("path")) {
      expect(path).toHaveAttribute("fill", "currentColor");
      // The gap between the shapes shows the surface behind the mark.
      expect(path).not.toHaveAttribute("stroke");
    }
  });

  it("takes a size from its caller", () => {
    const { container } = render(<BrandMark className="h-6" />);
    expect(container.querySelector("svg")).toHaveClass("h-6");
    expect(container.querySelector("svg")).not.toHaveClass("h-4");
  });
});
