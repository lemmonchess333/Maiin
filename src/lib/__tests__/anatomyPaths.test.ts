import { describe, it, expect } from "vitest";
import {
  ANATOMY_BACK,
  ANATOMY_BODY,
  ANATOMY_FRONT,
  ANATOMY_TIERS,
  type AnatomyView,
} from "@/lib/anatomyPaths";
import { contrast, distance } from "@/test/colourVision";

const VIEWS: [string, AnatomyView][] = [
  ["front", ANATOMY_FRONT],
  ["back", ANATOMY_BACK],
];

describe("the muscle maps' man", () => {
  it.each(VIEWS)("draws each muscle of the %s once, inside him", (_, view) => {
    const names = view.regions.map((r) => r.muscle);
    expect(new Set(names).size).toBe(names.length);
    for (const { muscle, d } of view.regions) {
      const points = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      expect(points.length % 2, muscle).toBe(0);
      points.forEach((n, i) => {
        expect(n, muscle).toBeGreaterThanOrEqual(0);
        expect(n, muscle).toBeLessThanOrEqual(i % 2 ? view.height : view.width);
      });
    }
  });

  it("stands the front and the back at one height", () => {
    expect(ANATOMY_FRONT.height).toBe(ANATOMY_BACK.height);
  });
});

/* Owner, 23 December 2026: the darker the purple, the more the muscle did,
   as the exercise drawings colour it. The live map had it the other way
   round in dark mode. */
describe("the purples", () => {
  const { low, mid, high } = ANATOMY_TIERS;

  it("go darker as the muscle does more", () => {
    const steps = [ANATOMY_BODY, low, mid, high].map((c) =>
      contrast(c, "#000000")
    );
    expect(steps).toEqual([...steps].sort((a, b) => b - a));
  });

  it("stand apart from each other and from the body in every vision", () => {
    const steps = [ANATOMY_BODY, low, mid, high];
    for (const vision of ["normal", "deutan", "protan"] as const)
      for (let i = 1; i < steps.length; i++)
        expect(
          distance(steps[i], steps[i - 1], vision),
          `${steps[i - 1]} and ${steps[i]}, ${vision}`
        ).toBeGreaterThanOrEqual(15);
  });
});
