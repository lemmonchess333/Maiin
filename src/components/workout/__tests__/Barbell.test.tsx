/** The drawn bar: every plate on both ends, in its own paint, on the sleeve. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { plateLook } from "@/lib/plateLook";
import { MICRO_PLATES_KG, MICRO_PLATES_LB } from "@/lib/plateMath";

vi.mock("@/hooks/useReducedMotion", () => ({ useReducedMotion: () => true }));

import Barbell from "../Barbell";

afterEach(cleanup);

const ends = () => [...document.querySelectorAll("[data-barbell-end]")];
const plates = (end: Element) => [
  ...end.querySelectorAll<SVGGElement>("[data-plate]"),
];
const widths = (end: Element) =>
  plates(end).map((p) =>
    Number(p.querySelector(".plate-body")!.getAttribute("width"))
  );

describe("Barbell", () => {
  it("loads both ends alike, heaviest at the collar, each in its paint", () => {
    render(
      <Barbell
        unit="kg"
        perSide={[
          { plate: 25, count: 2 },
          { plate: 5, count: 1 },
        ]}
      />
    );
    expect(ends()).toHaveLength(2);
    for (const end of ends()) {
      expect(plates(end).map((p) => p.dataset.plate)).toEqual([
        "25",
        "25",
        "5",
      ]);
      expect(plates(end).map((p) => p.dataset.platePaint)).toEqual([
        "red",
        "red",
        "white",
      ]);
    }
  });

  it("draws a stack too thick for the sleeve thinner, never off it", () => {
    render(<Barbell unit="kg" perSide={[{ plate: 25, count: 12 }]} />);
    const total = widths(ends()[0]).reduce((sum, w) => sum + w, 0);
    expect(total).toBeLessThanOrEqual(103);
    expect(widths(ends()[0])[0]).toBeLessThan(plateLook(25, "kg").width);
  });

  it("is not read out: the figure and the chips say it", () => {
    const { container } = render(<Barbell unit="kg" perSide={[]} />);
    expect(container.querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true"
    );
  });

  it.each([
    ["kg", MICRO_PLATES_KG],
    ["lbs", MICRO_PLATES_LB],
  ] as const)(
    "draws a heavier %s plate no smaller than a lighter one",
    (unit, kit) => {
      const looks = kit.map((plate) => plateLook(plate, unit));
      for (let i = 1; i < looks.length; i++) {
        expect(looks[i].height).toBeLessThanOrEqual(looks[i - 1].height);
        expect(looks[i].width).toBeLessThan(looks[i - 1].width);
      }
    }
  );
});
