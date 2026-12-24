import { describe, expect, it } from "vitest";
import { METRES_PER_MILE } from "@/lib/distanceUnits";
import { fastestLap, highestPoint, momentsOf } from "../moments";
import { loop, trackOf } from "./flightRoutes";

const laps = (...times: number[]) =>
  times.map((time, i) => ({ km: i + 1, time }));

describe("the fastest kilometre", () => {
  it("is the quickest whole lap of the run's own table", () => {
    expect(fastestLap(laps(310, 300, 281, 305))).toEqual({ km: 3, time: 281 });
  });

  it("is the first of two the same", () => {
    expect(fastestLap(laps(310, 280, 280, 305))?.km).toBe(2);
  });

  it("is not named for two laps, or for an even run", () => {
    expect(fastestLap(laps(310, 250))).toBeNull();
    expect(fastestLap(undefined)).toBeNull();
    expect(fastestLap(laps(300, 299, 298, 300))).toBeNull();
    // 2% quicker than the average lap, and no less.
    expect(fastestLap(laps(303, 303, 294))).toEqual({ km: 3, time: 294 });
    expect(fastestLap(laps(302, 302, 296))).toBeNull();
  });
});

describe("the highest point", () => {
  const hill = (topM: number, heightM = 80) =>
    trackOf(loop(10_000), 10_000, {
      heightAt: (d) => 100 + heightM * Math.exp(-(((d - topM) / 1_200) ** 2)),
    });

  it("is where the hill is, to within the road it is smoothed over", () => {
    const { points, reliefM } = hill(5_000);
    expect(reliefM).toBeGreaterThan(60);
    expect(Math.abs(highestPoint(points, reliefM)! - 5_000)).toBeLessThan(120);
  });

  it("is not named on a flat run, or too near either end", () => {
    const flat = hill(5_000, 40);
    expect(highestPoint(flat.points, flat.reliefM)).toBeNull();
    const early = hill(900);
    expect(highestPoint(early.points, early.reliefM)).toBeNull();
    const late = hill(9_300);
    expect(highestPoint(late.points, late.reliefM)).toBeNull();
  });

  it("is not one stray reading", () => {
    const { points, reliefM } = hill(5_000);
    const stray = points.map((p, i) =>
      i === 300 ? { ...p, altitude: 190 } : p
    );
    expect(Math.abs(highestPoint(stray, reliefM)! - 5_000)).toBeLessThan(120);
  });

  it("does without the heights a phone did not have", () => {
    const { points } = hill(5_000);
    const none = points.map((p) => ({ ...p, altitude: null }));
    expect(highestPoint(none, 0)).toBeNull();
  });
});

describe("a run's moments", () => {
  it("puts the fastest lap first, at its middle, in the reader's unit", () => {
    const track = trackOf(loop(10_000), 10_000, {
      heightAt: (d) => 100 + 80 * Math.exp(-(((d - 6_000) / 1_200) ** 2)),
    });
    const splits = laps(310, 300, 281, 305);
    expect(momentsOf(track, splits, "km")).toEqual([
      { kind: "fastest", distM: 2_500 },
      { kind: "summit", distM: expect.closeTo(6_000, -3) },
    ]);
    expect(momentsOf(track, splits, "mi")[0].distM).toBeCloseTo(
      2.5 * METRES_PER_MILE,
      6
    );
  });
});
