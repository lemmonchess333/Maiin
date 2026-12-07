import { describe, expect, it } from "vitest";
import type { GPSPoint } from "../gps";
import {
  buildFlyoverTrack,
  completedLapsAt,
  lerpAngleDeg,
  sampleFlyover,
  shortestAngleDelta,
  smoothBearing,
} from "../runFlyover";

function pt(
  lat: number,
  lon: number,
  timestamp: number,
  altitude: number | null = 50,
  breakBefore?: boolean
): GPSPoint {
  return {
    lat,
    lon,
    rawLat: lat,
    rawLon: lon,
    altitude,
    accuracy: 5,
    speed: 3.3,
    timestamp,
    ...(breakBefore ? { breakBefore: true } : {}),
  };
}

describe("runFlyover kinematics & sampling", () => {
  it("handles circular angle wrapping cleanly across 350° → 10°", () => {
    expect(shortestAngleDelta(350, 10)).toBeCloseTo(20, 5);
    expect(shortestAngleDelta(10, 350)).toBeCloseTo(-20, 5);
    expect(lerpAngleDeg(350, 10, 0.5)).toBeCloseTo(0, 5);
    const smoothed = smoothBearing(350, 10, 0.1, 5);
    expect(smoothed > 350 || smoothed < 10).toBe(true);
  });

  it("returns null for degenerate or sub-15m traces", () => {
    expect(buildFlyoverTrack([])).toBeNull();
    expect(buildFlyoverTrack([pt(51.5, -0.1, 1000)])).toBeNull();
    expect(
      buildFlyoverTrack([pt(51.5, -0.1, 1000), pt(51.50001, -0.1, 2000)])
    ).toBeNull();
  });

  it("builds a distance-indexed track, interpolates midpoint smoothly, and honors breakBefore gaps", () => {
    // 5 points heading north (~111 m per 0.001 deg) then turning east after a pause break
    const points: GPSPoint[] = [
      pt(51.5, -0.1, 0, 100),
      pt(51.501, -0.1, 30_000, 110),
      pt(51.502, -0.1, 60_000, 120),
      pt(51.502, -0.098, 90_000, 115, true),
      pt(51.502, -0.096, 120_000, 105),
    ];

    const track = buildFlyoverTrack(points, 120, 300);
    expect(track).not.toBeNull();
    expect(track!.hasAltitude).toBe(true);
    expect(track!.totalDistM).toBeGreaterThan(300);
    expect(track!.totalDurationSec).toBe(120);

    const start = sampleFlyover(track!, 0);
    expect(start.distM).toBeCloseTo(0, 3);
    expect(start.elapsedSec).toBeCloseTo(0, 3);
    expect(start.altitude).toBeCloseTo(100, 3);

    const mid = sampleFlyover(track!, 0.5);
    expect(mid.distM).toBeCloseTo(track!.totalDistM / 2, 1);
    expect(mid.elapsedSec).toBeGreaterThan(0);
    expect(mid.elapsedSec).toBeLessThan(120);
    expect(mid.trailLines.length).toBeGreaterThanOrEqual(1);

    const end = sampleFlyover(track!, 1);
    expect(end.distM).toBeCloseTo(track!.totalDistM, 1);
    expect(end.elapsedSec).toBeCloseTo(120, 1);
    expect(end.altitude).toBeCloseTo(105, 1);
    // Respects the breakBefore discontinuity → 2 separate trail polylines
    expect(end.trailLines).toHaveLength(2);
  });

  it("counts completed laps in km and miles accurately", () => {
    expect(completedLapsAt(999, "km")).toBe(0);
    expect(completedLapsAt(1000, "km")).toBe(1);
    expect(completedLapsAt(3250, "km")).toBe(3);
    expect(completedLapsAt(1609, "mi")).toBe(0);
    expect(completedLapsAt(1610, "mi")).toBe(1);
  });
});
