/**
 * The two panes the iPhone Duo's inner display gets (DESIGN_DECISIONS §14aa).
 * What has to hold on a phone is that nothing changes: the wrapper and
 * its panes add only the page's own rhythm there, and every other class
 * waits for `split`. What has to hold through a fold is that both panes
 * stay mounted. And a page that uses them puts its content in exactly
 * two, which Layout widens its column for, and so does its placeholder.
 */
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import TwoPanes, { Pane } from "../TwoPanes";
import { HomeSkeleton } from "../../LoadingSkeleton";

const src = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (path: string) => readFileSync(resolve(src, path), "utf8");

/** The classes a phone sees: none of them waits for a wider screen. */
function phoneClasses(el: Element): string[] {
  return [...el.classList].filter((c) => !c.startsWith("split:"));
}

describe("TwoPanes", () => {
  it("adds nothing on a phone but the page's own rhythm", () => {
    render(
      <TwoPanes>
        <Pane>first</Pane>
        <Pane>second</Pane>
      </TwoPanes>
    );
    const wrapper = screen.getByText("first").parentElement!;
    expect(phoneClasses(wrapper)).toEqual(["space-y-4"]);
    for (const pane of wrapper.children) {
      expect(phoneClasses(pane)).toEqual(["space-y-4", "min-w-0"]);
    }
    // Every wide class is keyed to the marker Layout widens for.
    for (const c of wrapper.classList) {
      if (c.startsWith("split:")) expect(c).toMatch(/^split:data-two-panes:/);
    }
  });

  it("marks the page for two panes, or not, keeping both panes mounted", () => {
    const { rerender } = render(
      <TwoPanes>
        <Pane>first</Pane>
        <Pane>second</Pane>
      </TwoPanes>
    );
    const first = screen.getByText("first");
    const wrapper = first.parentElement!;
    expect(wrapper).toHaveAttribute("data-two-panes");
    rerender(
      <TwoPanes panes={false}>
        <Pane>first</Pane>
        <Pane>second</Pane>
      </TwoPanes>
    );
    expect(wrapper).not.toHaveAttribute("data-two-panes");
    // The same nodes, not new ones.
    expect(screen.getByText("first")).toBe(first);
  });

  it("takes a page's own rhythm in place of PageShell's", () => {
    render(
      <TwoPanes className="space-y-6">
        <Pane className="space-y-6">first</Pane>
        <Pane className="space-y-6">second</Pane>
      </TwoPanes>
    );
    const wrapper = screen.getByText("first").parentElement!;
    expect(phoneClasses(wrapper)).toEqual(["space-y-6"]);
    for (const pane of wrapper.children)
      expect(phoneClasses(pane).sort()).toEqual(["min-w-0", "space-y-6"]);
  });
});

describe("Home in two panes", () => {
  const home = read("pages/Home.tsx");

  it("puts its content in exactly two panes", () => {
    expect(home.match(/<TwoPanes[\s>]/g)?.length).toBe(1);
    expect(home.match(/<Pane>/g)?.length).toBe(2);
    expect(home.match(/<\/Pane>/g)?.length).toBe(2);
    // Training leads the first; food and water are in the second.
    const second = home.slice(home.lastIndexOf("<Pane>"));
    expect(home.indexOf("Today’s training")).toBeLessThan(
      home.lastIndexOf("<Pane>")
    );
    expect(second).toContain("<TodayEnergy");
    expect(second).toContain("<WaterCard");
  });

  /** The width a column widens to for two panes, on the element that sets
   *  the phone's: Layout's and the app-root loader's, which stands where
   *  Layout's column will. */
  const widens =
    /className="[^"]*\bmax-w-md\b[^"]*\bsplit:has-\[\[data-two-panes\]\]:max-w-\[60rem\]/;

  it("Layout and the app's loader widen their column only for two panes", () => {
    expect(read("components/Layout.tsx")).toMatch(widens);
    expect(read("App.tsx")).toMatch(widens);
  });

  it("Home's placeholder is in the same two panes", () => {
    const { container } = render(<HomeSkeleton />);
    const wrapper = container.querySelector("[data-two-panes]");
    expect(wrapper).not.toBeNull();
    expect(wrapper!.children).toHaveLength(2);
  });
});
