/**
 * Tropos's own icons: they stand in where a lucide icon stood, so they are
 * sized the same way and stay out of the accessibility tree, and their line
 * is set from the size they are drawn at.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import * as Icons from "../TroposIcons";

afterEach(cleanup);

const ALL = Object.entries(Icons);

function svg(ui: React.ReactElement) {
  return render(ui).container.querySelector("svg")!;
}

describe("the Tropos icons", () => {
  it.each(ALL)(
    "%s is decorative, on the 24 grid, in one colour",
    (name, Icon) => {
      for (const filled of [false, true]) {
        const icon = svg(<Icon filled={filled} />);
        expect(icon).toHaveAttribute("aria-hidden", "true");
        expect(icon).toHaveAttribute("data-icon", name);
        expect(icon).toHaveAttribute("viewBox", "0 0 24 24");
        // Every shape takes the text's colour, so an icon can wear any token.
        for (const el of icon.querySelectorAll("[fill], [stroke]"))
          for (const attr of ["fill", "stroke"])
            expect([null, "none", "currentColor"]).toContain(
              el.getAttribute(attr)
            );
        // A path that does not parse draws nothing and says nothing.
        expect(icon.innerHTML).not.toMatch(/NaN|undefined|null/);
        cleanup();
      }
    }
  );

  it("draws a small icon with a heavier line, from its class or its size", () => {
    const stroke = (ui: React.ReactElement) => {
      const value = Number(svg(ui).getAttribute("stroke-width"));
      cleanup();
      return value;
    };
    const { RunIcon } = Icons;
    expect(stroke(<RunIcon className="size-3.5 shrink-0" />)).toBe(2.4);
    expect(stroke(<RunIcon className="text-running size-4" />)).toBe(2.2);
    expect(stroke(<RunIcon className="size-[18px]" />)).toBe(2.05);
    expect(stroke(<RunIcon className="h-5 w-5" />)).toBe(1.9);
    expect(stroke(<RunIcon size={16} />)).toBe(2.2);
    // In px the line holds between 1.3 and 1.8 all the way down.
    for (const px of [12, 14, 16, 18, 20, 24]) {
      const drawn = (stroke(<RunIcon size={px} />) * px) / 24;
      expect(drawn).toBeGreaterThanOrEqual(1.3);
      expect(drawn).toBeLessThanOrEqual(1.8);
    }
  });
});
