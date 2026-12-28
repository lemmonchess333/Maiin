import { describe, expect, it } from "vitest";
import { haversine } from "@/lib/gps";
import { circleData, circleRing, zoomForCircle } from "@/lib/mapCircle";

describe("circleRing", () => {
  it.each([0, 51.5, -33.9, 64])(
    "is the same distance from its middle all the way round, at %s°",
    (lat) => {
      const ring = circleRing({ lat, lon: -0.1, radiusM: 500 });
      expect(ring[0][0]).toBeCloseTo(ring.at(-1)![0], 9);
      for (const [lon, y] of ring)
        expect(haversine(lat, -0.1, y, lon)).toBeCloseTo(500, -1);
    }
  );
});

describe("circleData", () => {
  it("draws nothing for no circle, or one closed to nothing", () => {
    expect(circleData(null).features).toEqual([]);
    expect(circleData({ lat: 0, lon: 0, radiusM: 0 }).features).toEqual([]);
    expect(circleData({ lat: 0, lon: 0, radiusM: 5 }).features).toHaveLength(1);
  });
});

describe("zoomForCircle", () => {
  it("steps back a level as the circle doubles, and comes no closer than asked", () => {
    const at = (radiusM: number) =>
      zoomForCircle({ lat: 51.5, radiusM }, 84, 17.4);
    expect(at(400) - at(800)).toBeCloseTo(1, 6);
    expect(at(5)).toBe(17.4);
    expect(at(0)).toBe(17.4);
  });
});
