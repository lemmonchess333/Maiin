import { describe, it, expect } from "vitest";
import { splitPointRange, type GPSPoint } from "../gps";

/** Straight north track at the equator: 1° lat ≈ 111,195 m, so 0.0009° ≈ 100 m. */
function makeStraightTrack(
  steps: number,
  stepMetres: number,
  breakAt?: number
): GPSPoint[] {
  const degPerMetre = 1 / 111_195;
  const points: GPSPoint[] = [];
  let lat = 0;
  for (let i = 0; i <= steps; i++) {
    if (i > 0) lat += stepMetres * degPerMetre;
    points.push({
      lat,
      lon: 0,
      rawLat: lat,
      rawLon: 0,
      altitude: null,
      accuracy: 5,
      speed: null,
      timestamp: i * 30_000,
      ...(breakAt === i ? { breakBefore: true } : {}),
    });
  }
  return points;
}

describe("splitPointRange", () => {
  it("maps 1-indexed kilometre splits to their matching GPS point slices", () => {
    // 30 steps × 100 m = 3.0 km (31 points: indices 0..30)
    const points = makeStraightTrack(30, 100);

    const km1 = splitPointRange(points, 1, "km");
    const km2 = splitPointRange(points, 2, "km");
    const km3 = splitPointRange(points, 3, "km");

    expect(km1).not.toBeNull();
    expect(km1!.from).toBe(0);
    expect(km1!.to).toBeGreaterThanOrEqual(9);
    expect(km1!.to).toBeLessThanOrEqual(11);

    expect(km2).not.toBeNull();
    expect(km2!.from).toBeLessThanOrEqual(km1!.to);
    expect(km2!.to).toBeGreaterThan(km1!.to);

    expect(km3).not.toBeNull();
    expect(km3!.from).toBeLessThanOrEqual(km2!.to);
    expect(km3!.to).toBe(30);
  });

  it("cuts mile splits at ~1609 m boundaries when lapUnit is 'mi'", () => {
    // 34 steps × 100 m = 3.4 km (~2.11 miles)
    const points = makeStraightTrack(34, 100);
    const mi1 = splitPointRange(points, 1, "mi");
    const mi2 = splitPointRange(points, 2, "mi");

    expect(mi1).not.toBeNull();
    expect(mi1!.from).toBe(0);
    expect(mi1!.to).toBeGreaterThanOrEqual(16);
    expect(mi1!.to).toBeLessThanOrEqual(17);

    expect(mi2).not.toBeNull();
    expect(mi2!.from).toBeGreaterThanOrEqual(15);
    expect(mi2!.to).toBeGreaterThanOrEqual(32);
  });

  it("ignores distance across breakBefore track gaps just like calculateSplits", () => {
    // 25 steps × 100 m with a break at index 10 → 24 active steps = 2.4 km
    const points = makeStraightTrack(25, 100, 10);
    const km1 = splitPointRange(points, 1, "km");
    const km2 = splitPointRange(points, 2, "km");

    expect(km1).not.toBeNull();
    // Because segment 9→10 contributed 0 m, km 1 ends one point further along.
    expect(km1!.to).toBeGreaterThanOrEqual(11);
    expect(km2).not.toBeNull();
    expect(km2!.to).toBeGreaterThan(km1!.to);
  });

  it("returns null for short traces, invalid ordinals, or splits beyond the run", () => {
    const points = makeStraightTrack(12, 100); // ~1.2 km
    expect(splitPointRange(null, 1, "km")).toBeNull();
    expect(splitPointRange([], 1, "km")).toBeNull();
    expect(splitPointRange([points[0]], 1, "km")).toBeNull();
    expect(splitPointRange(points, 0, "km")).toBeNull();
    expect(splitPointRange(points, -1, "km")).toBeNull();
    expect(splitPointRange(points, 1.5, "km")).toBeNull();
    expect(splitPointRange(points, 4, "km")).toBeNull();
  });
});
