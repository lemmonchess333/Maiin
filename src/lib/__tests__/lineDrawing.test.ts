import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { assertProperty } from "@/test/property";
import { monotonePath, niceAxis } from "../lineDrawing";

describe("niceAxis", () => {
  it("counts in round steps, and keeps the values clear of both edges", () => {
    const axis = niceAxis([72, 87, 93, 99]);
    expect(axis.ticks).toEqual([70, 80, 90, 100]);
    expect(axis.lo).toBeLessThan(72);
    expect(axis.hi).toBeGreaterThan(99);
    expect(niceAxis([1080, 1470, 1980]).ticks).toEqual([1000, 1500, 2000]);
  });

  it("sits a lift that never moved mid-height", () => {
    const { lo, hi } = niceAxis([80, 80, 80]);
    expect((lo + hi) / 2).toBeCloseTo(80);
  });

  it("never goes under nought, and has somewhere to stand with nothing in it", () => {
    expect(niceAxis([0, 0]).lo).toBe(0);
    expect(niceAxis([]).ticks).toEqual([0, 1]);
  });

  it("holds every value, with at least one line and never a crowd", () => {
    assertProperty(
      fc.property(
        fc.array(fc.double({ min: 0, max: 100_000, noNaN: true }), {
          minLength: 1,
          maxLength: 60,
        }),
        (values) => {
          const { lo, hi, ticks } = niceAxis(values);
          expect(lo).toBeLessThanOrEqual(Math.min(...values));
          expect(hi).toBeGreaterThanOrEqual(Math.max(...values));
          expect(ticks.length).toBeGreaterThan(0);
          expect(ticks.length).toBeLessThanOrEqual(7);
          for (const tick of ticks) {
            expect(tick).toBeGreaterThanOrEqual(lo);
            expect(tick).toBeLessThanOrEqual(hi);
          }
        }
      )
    );
  });
});

describe("monotonePath", () => {
  /** Every number in the path, as points: the curve's own, then where it
   *  ends. */
  const pairs = (path: string) =>
    (path.match(/-?\d+(\.\d+)? -?\d+(\.\d+)?/g) ?? []).map((p) =>
      p.split(" ").map(Number)
    );

  it("passes through every point", () => {
    const path = monotonePath([
      [0, 10],
      [10, 4],
      [20, 4],
    ]);
    expect(path.startsWith("M0.00 10.00C")).toBe(true);
    expect(pairs(path).filter((_, i) => i % 3 === 0)).toEqual([
      [0, 10],
      [10, 4],
      [20, 4],
    ]);
    expect(monotonePath([])).toBe("");
  });

  it("never draws past the two sessions it is between", () => {
    assertProperty(
      fc.property(
        fc.array(fc.double({ min: 0, max: 200, noNaN: true }), {
          minLength: 2,
          maxLength: 40,
        }),
        (ys) => {
          const points = ys.map((y, i) => [i * 10, y] as const);
          const curve = pairs(monotonePath(points));
          ys.slice(1).forEach((y, i) => {
            const lo = Math.min(y, ys[i]) - 0.011;
            const hi = Math.max(y, ys[i]) + 0.011;
            // A cubic stays inside its four points.
            for (const [, at] of curve.slice(1 + i * 3, 4 + i * 3)) {
              expect(at).toBeGreaterThanOrEqual(lo);
              expect(at).toBeLessThanOrEqual(hi);
            }
          });
        }
      )
    );
  });
});
