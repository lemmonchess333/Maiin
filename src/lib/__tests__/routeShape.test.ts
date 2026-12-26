import { describe, expect, it } from "vitest";
import { routeShapePath } from "../routeShape";

const numbers = (path: string) =>
  [...path.matchAll(/-?\d+\.\d/g)].map((m) => Number(m[0]));

describe("routeShapePath", () => {
  it("draws a square on the ground as a square, away from the equator", () => {
    // 1 km each way at 60° north, where a degree east is half one north.
    const path = routeShapePath(
      [
        { lat: 60, lon: 0 },
        { lat: 60.009, lon: 0 },
        { lat: 60.009, lon: 0.018 },
        { lat: 60, lon: 0.018 },
      ],
      36,
      4
    )!;
    const n = numbers(path);
    const xs = n.filter((_, i) => i % 2 === 0);
    const ys = n.filter((_, i) => i % 2 === 1);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(28, 0);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(28, 0);
    // North is up.
    expect(ys[1]).toBeLessThan(ys[0]);
  });

  it("lifts the pen where the trace was broken", () => {
    const path = routeShapePath(
      [
        { lat: 51, lon: 0 },
        { lat: 51.01, lon: 0 },
        { lat: 51.02, lon: 0.01, breakBefore: true },
      ],
      36,
      4
    )!;
    expect(path.match(/M/g)).toHaveLength(2);
  });

  it("draws nothing for a run with no line", () => {
    expect(routeShapePath([], 36, 4)).toBeNull();
    expect(routeShapePath([{ lat: 51, lon: 0 }], 36, 4)).toBeNull();
    expect(
      routeShapePath(
        [
          { lat: 51, lon: 0 },
          { lat: 51, lon: 0 },
        ],
        36,
        4
      )
    ).toBeNull();
  });
});
