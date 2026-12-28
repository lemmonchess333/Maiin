/**
 * The hills a tempo is judged by (F3): the climb a km over its work blocks,
 * or the whole run, off the run's own smoothed altitude.
 */
import { describe, expect, it } from "vitest";
import { segmentMetres, type GPSPoint } from "../gps";
import { hillsOver } from "../workHills";

const M_PER_DEG = 111_194.93;

/** A straight run north, a fix a second at 5:00 a km, its altitude at each
 *  metre given. */
function track(
  meters: number,
  altitudeAt: ((metre: number) => number) | null
): GPSPoint[] {
  const step = 10 / 3;
  return Array.from({ length: Math.round(meters / step) + 1 }, (_, i) => ({
    lat: (i * step) / M_PER_DEG,
    lon: 0,
    altitude: altitudeAt ? altitudeAt(i * step) : null,
    timestamp: 1_790_000_000_000 + i * 1000,
    accuracy: 5,
    speed: null,
  })) as GPSPoint[];
}

/** Flat, then 16 m up and 16 m down each km from 1 km to 5 km, then flat. */
const hilly = (metre: number) => {
  if (metre < 1000 || metre > 5000) return 100;
  const into = metre % 1000;
  return 100 + (into < 500 ? into : 1000 - into) * 0.064;
};

describe("hillsOver", () => {
  it("reads the climb a km of the work alone, not of the easy running round it", () => {
    const points = track(6000, hilly);
    const work = hillsOver(points, [[1000, 5000]])!;
    expect(work.climbPerKm).toBeGreaterThan(30);
    expect(work.climbPerKm).toBeLessThan(33);
    expect(work.dropPerKm).toBeLessThan(1);
    // Over the whole run, a third of which is flat, it is no hilly run.
    expect(hillsOver(points)!.climbPerKm).toBeLessThan(23);
  });

  it("reads how much more a stretch came down than it climbed", () => {
    const down = hillsOver(track(5000, (metre) => 200 - metre * 0.03))!;
    expect(down.climbPerKm).toBeCloseTo(0, 5);
    expect(down.dropPerKm).toBeGreaterThan(28);
    // A climb the same way has no drop.
    expect(
      hillsOver(track(5000, (metre) => 50 + metre * 0.03))!.dropPerKm
    ).toBe(0);
  });

  it("knows nothing of a trace with no altitude, or too little work", () => {
    expect(hillsOver(track(5000, null))).toBeNull();
    expect(hillsOver(track(5000, hilly), [[1000, 1300]])).toBeNull();
    expect(hillsOver(track(5000, hilly), [])).toBeNull();
    expect(hillsOver([])).toBeNull();
    expect(hillsOver(null)).toBeNull();
  });

  it("leaves out the ground between a pause and where the run went on", () => {
    // Paused at 2 km, driven to the top of a hill, resumed there.
    const points = track(4000, (metre) => (metre < 2000 ? 100 : 180));
    const resumed = points.findIndex((point) => point.altitude === 180);
    points[resumed] = { ...points[resumed], breakBefore: true };
    expect(segmentMetres(points[0], points[1])).toBeGreaterThan(3);
    expect(hillsOver(points)!.climbPerKm).toBeLessThan(1);
  });
});
