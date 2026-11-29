/**
 * Progress before the first session (owner, 29 November 2026): the first-
 * week card's own words and button, under a picture of three of the
 * page's own cards, empty, where an icon sat in a hexagon. The picture is
 * a drawing from the tokens: hidden from assistive technology, no image,
 * coloured by classes (WKWebView does not reliably read `var()` in an SVG
 * attribute), and its motion is CSS that Reduce Motion turns off.
 */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ProgressDayOne from "../ProgressDayOne";
import { buttonClasses } from "@/components/ui/buttonClasses";

afterEach(cleanup);

function draw() {
  return render(
    <MemoryRouter>
      <ProgressDayOne />
    </MemoryRouter>
  );
}

describe("ProgressDayOne", () => {
  it("keeps the first-week card's words and its one button", () => {
    draw();
    expect(screen.getByText("Your first week starts here")).toBeTruthy();
    expect(
      screen.getByText(
        "Finish your first workout and this page draws your sessions, kg lifted and km run."
      )
    ).toBeTruthy();
    const start = screen.getByRole("link", { name: "Start a workout" });
    expect(start.getAttribute("href")).toBe("/program");
    expect(start.className).toBe(buttonClasses({ variant: "neutral" }));
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });

  it("draws three empty cards, hidden from assistive technology", () => {
    const { container } = draw();
    const picture = screen.getByTestId("progress-day-one-picture");
    expect(picture.getAttribute("aria-hidden")).toBe("true");
    expect(picture.querySelectorAll("[data-dayone]")).toHaveLength(3);
    // The cards alone, on the plain page: no light behind them (DS11
    // call 3, §14o).
    expect(
      [...picture.children].every((c) => c.hasAttribute("data-dayone"))
    ).toBe(true);
    // The Performance card's two bars, the weeks' four columns, a line.
    expect(picture.querySelectorAll(".dayone-grow")).toHaveLength(2);
    expect(picture.querySelectorAll(".dayone-rise")).toHaveLength(4);
    expect(picture.querySelectorAll(".dayone-draw")).toHaveLength(1);
    // No picture file and no hexagon.
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("polygon")).toBeNull();
    // Lifting purple and running coral, as the page's own cards draw them.
    expect(picture.querySelectorAll(".fill-lifting")).toHaveLength(5);
    expect(picture.querySelectorAll(".fill-running")).toHaveLength(5);
  });

  it("colours the drawing by class, never by var() or color-mix()", () => {
    const { container } = draw();
    for (const el of container.querySelectorAll("svg *")) {
      for (const attr of ["fill", "stroke"]) {
        expect(el.getAttribute(attr) ?? "").not.toContain("var(");
      }
      // A `fill-x/25` class is a color-mix(), which iOS 15's WebKit
      // cannot read: an SVG fill it cannot read paints black.
      expect(el.getAttribute("class") ?? "").not.toMatch(
        /(fill|stroke)-[a-z-]+\/\d+/
      );
    }
  });

  it("lands each card 380 ms after the last, and moves what it holds once landed", () => {
    draw();
    const picture = screen.getByTestId("progress-day-one-picture");
    const lands = [
      ...picture.querySelectorAll<HTMLElement>("[data-dayone]"),
    ].map((el) => parseInt(el.style.animationDelay, 10));
    expect(lands).toEqual([100, 480, 860]);
    const at = (selector: string) =>
      [...picture.querySelectorAll<SVGElement>(selector)].map((el) =>
        parseInt(el.style.animationDelay, 10)
      );
    expect(at(".dayone-grow")).toEqual([600, 700]);
    expect(at(".dayone-rise")).toEqual([900, 960, 1020, 1080]);
    expect(at(".dayone-draw")).toEqual([1250]);
  });

  it("moves only under no-preference, so Reduce Motion gets it still", () => {
    const css = readFileSync("src/styles/animations.css", "utf8");
    const section = css.slice(css.indexOf("DAY ONE ON PROGRESS"));
    const gated = section.slice(
      section.indexOf("@media (prefers-reduced-motion: no-preference)")
    );
    for (const name of ["land", "rise", "grow", "draw"]) {
      // Each runs inside the gate, and nowhere before it.
      expect(gated).toContain(`animation: dayone-${name} `);
      expect(section.slice(0, section.length - gated.length)).not.toContain(
        `animation: dayone-${name} `
      );
    }
    // Transform, opacity and a stroke's dash offset only.
    const frames = [
      ...section.matchAll(/@keyframes dayone-[a-z]+ \{([\s\S]*?)\n\}/g),
    ]
      .map((m) => m[1])
      .join("\n");
    const props = new Set(
      [...frames.matchAll(/^\s+([a-z-]+):/gm)].map((m) => m[1])
    );
    expect([...props].sort()).toEqual(
      ["opacity", "stroke-dashoffset", "transform"].sort()
    );
  });
});
