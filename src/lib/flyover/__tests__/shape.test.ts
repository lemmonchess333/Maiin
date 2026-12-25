import { describe, expect, it } from "vitest";
import { heightAt, shapeOf, SHAPE_STEPS } from "../shape";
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
