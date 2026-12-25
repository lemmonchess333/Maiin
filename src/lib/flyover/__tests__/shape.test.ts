import { describe, expect, it } from "vitest";
import { LINE } from "../light";
import {
  flownParts,
  heightAt,
  outlineOf,
  shapeOf,
  SHAPE_STEPS,
  SHAPE_TALL,
} from "../shape";
import { loop, trackOf } from "./flightRoutes";

/** One hill in the middle of 10 km. */
const hill = (heightM: number) =>
  trackOf(loop(10_000), 10_000, {
    heightAt: (d) => 100 + heightM * Math.exp(-(((d - 5_000) / 1_200) ** 2)),
    paceAt: (d) => (d > 2_000 && d < 4_000 ? 270 : 310),
  });

describe("the timeline's shape", () => {
  it("is the run's height where it was hilly, foot to top", () => {
    const shape = shapeOf(hill(80));
    expect(shape.kind).toBe("elevation");
    expect(shape.heights).toHaveLength(SHAPE_STEPS + 1);
    expect(Math.min(...shape.heights)).toBe(0);
    expect(Math.max(...shape.heights)).toBe(1);
    expect(heightAt(shape, 0.5)).toBeGreaterThan(0.95);
    expect(heightAt(shape, 0.1)).toBeLessThan(0.05);
  });

  it("is its pace where it was flat, with quicker higher", () => {
    const shape = shapeOf(hill(29));
    expect(shape.kind).toBe("pace");
    expect(heightAt(shape, 0.3)).toBeGreaterThan(heightAt(shape, 0.8) + 0.1);
    // Even running is neither the top nor the foot of it.
    const even = shapeOf(trackOf(loop(5_000), 5_000));
    expect(heightAt(even, 0.5)).toBeGreaterThan(0.4);
    expect(heightAt(even, 0.5)).toBeLessThan(0.75);
  });

  it("does not let one stop flatten the rest", () => {
    const track = trackOf(loop(5_000), 5_000, {
      paceAt: (d) => (d > 2_000 && d < 2_300 ? 3_000 : 300),
    });
    const { heights } = shapeOf(track);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(0);
    expect(Math.min(...heights)).toBeLessThan(0.05);
  });

  it("is a plain rail for a flat run with no times", () => {
    const track = trackOf(loop(5_000), 5_000);
    const untimed = {
      ...track,
      points: track.points.map((p) => ({ ...p, clockMs: 0 })),
    };
    expect(shapeOf(untimed).kind).toBe("rail");
    expect(heightAt(shapeOf(untimed), 0.4)).toBe(0.5);
  });

  it("is whole at its two ends, and past them", () => {
    const shape = shapeOf(hill(80));
    expect(heightAt(shape, 1)).toBe(shape.heights[SHAPE_STEPS]);
    expect(heightAt(shape, 1.2)).toBe(shape.heights[SHAPE_STEPS]);
    expect(heightAt(shape, -1)).toBe(shape.heights[0]);
  });
});

describe("the shape as it is drawn", () => {
  const shape = shapeOf(hill(80));

  it("runs from one place to another, with every step between", () => {
    const outline = outlineOf(shape, 0.305, 0.5);
    expect(outline[0][0]).toBe(0.305);
    expect(outline.at(-1)![0]).toBe(0.5);
    for (let i = 1; i < outline.length; i++)
      expect(outline[i][0]).toBeGreaterThan(outline[i - 1][0]);
    // The top of the hill is higher up, inside what it is drawn in.
    expect(outline.at(-1)![1]).toBeLessThan(outline[0][1]);
    for (const [, y] of outline) {
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(SHAPE_TALL);
    }
  });

  it("is gold for the fastest kilometre, wherever in the run that is", () => {
    const from = (parts: ReturnType<typeof flownParts>) =>
      parts.map((p) => [p.from, p.to, p.color === LINE.best]);
    expect(from(flownParts(null, 10_000))).toEqual([[0, 1, false]]);
    expect(from(flownParts({ fromM: 3_000, toM: 4_000 }, 10_000))).toEqual([
      [0, 0.3, false],
      [0.3, 0.4, true],
      [0.4, 1, false],
    ]);
    // The first of it and the last of it have nothing on one side.
    expect(from(flownParts({ fromM: 0, toM: 1_000 }, 10_000))).toHaveLength(2);
    expect(
      from(flownParts({ fromM: 9_000, toM: 10_002 }, 10_000)).at(-1)
    ).toEqual([0.9, 1, true]);
  });
});
