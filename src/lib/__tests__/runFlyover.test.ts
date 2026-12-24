import { describe, expect, it } from "vitest";
import type { GPSPoint } from "../gps";
import {
  buildFlyoverCamera,
  buildFlyoverTrack,
  completedLapsAt,
  finishFlightMs,
  flightFigureScale,
  flightTiming,
  lerpAngleDeg,
  sampleFlyover,
  shortestAngleDelta,
  trailTo,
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
    expect(trailTo(track!, 0.5).at(-1)?.at(-1)).toEqual([mid.lon, mid.lat]);

    const end = sampleFlyover(track!, 1);
    expect(end.distM).toBeCloseTo(track!.totalDistM, 1);
    expect(end.elapsedSec).toBeCloseTo(120, 1);
    expect(end.altitude).toBeCloseTo(105, 1);
    // Respects the breakBefore discontinuity → 2 separate trail polylines
    expect(trailTo(track!, 1)).toHaveLength(2);
  });

  it("counts completed laps in km and miles accurately", () => {
    expect(completedLapsAt(999, "km")).toBe(0);
    expect(completedLapsAt(1000, "km")).toBe(1);
    expect(completedLapsAt(3250, "km")).toBe(3);
    expect(completedLapsAt(1609, "mi")).toBe(0);
    expect(completedLapsAt(1610, "mi")).toBe(1);
  });
});

describe("the flight that opens a run's finish", () => {
  /** North for a kilometre and a half, with a corner every 50 m, then east. */
  const zigzag = (): GPSPoint[] => [
    ...Array.from({ length: 31 }, (_, i) =>
      pt(51.5 + i * 0.00045, -0.1 + (i % 2) * 0.0007, i * 15_000, 50 + i)
    ),
    ...Array.from({ length: 30 }, (_, i) =>
      pt(51.5135, -0.099 + i * 0.0007, (31 + i) * 15_000, 80)
    ),
  ];

  it("counts to the run's distance, not to what is left of its line", () => {
    const track = buildFlyoverTrack(zigzag(), 1500, 300, 5000)!;
    expect(track.totalDistM).toBe(5000);
    expect(sampleFlyover(track, 1).distM).toBe(5000);
    expect(sampleFlyover(track, 0.5).distM).toBeCloseTo(2500, 6);
    expect(sampleFlyover(track, 1).lon).toBeCloseTo(-0.099 + 29 * 0.0007, 9);
  });

  it("knows the climb by each point, and how hilly the route is", () => {
    const track = buildFlyoverTrack(zigzag(), 1500)!;
    expect(track.reliefM).toBe(30);
    expect(sampleFlyover(track, 0).climbShare).toBe(0);
    expect(sampleFlyover(track, 1).climbShare).toBe(1);
    // All the climbing is on the way north.
    expect(sampleFlyover(track, 0.9).climbShare).toBe(1);
  });

  it("holds the camera steady over the corners the runner takes", () => {
    const track = buildFlyoverTrack(zigzag(), 1500)!;
    const camera = buildFlyoverCamera(track);
    let sharpest = 0;
    for (let p = 0.01; p <= 1; p += 0.01) {
      const turn = Math.abs(camera(p).bearing - camera(p - 0.01).bearing);
      sharpest = Math.max(sharpest, turn);
    }
    // The line itself turns more than 100 degrees at every corner.
    expect(sharpest).toBeLessThan(6);
    // It starts looking north and ends looking east.
    expect(Math.abs(shortestAngleDelta(camera(0).bearing, 0))).toBeLessThan(30);
    expect(Math.abs(shortestAngleDelta(camera(1).bearing, 90))).toBeLessThan(
      45
    );
  });

  it("leaves and lands gently, and always lands", () => {
    const { durationMs, progressAt, msAt } = flightTiming(8_000);
    const covers = (ms: number) => progressAt(ms + 100) - progressAt(ms);
    const cruising = covers(durationMs / 2);
    expect(cruising).toBeCloseTo(100 / 8_000, 6);
    expect(covers(0)).toBeLessThan(cruising / 3);
    expect(covers(durationMs - 100)).toBeCloseTo(covers(0), 9);
    expect(progressAt(0)).toBe(0);
    expect(progressAt(durationMs)).toBe(1);
    expect(progressAt(durationMs + 500)).toBe(1);
    // The timeline goes to a place by its time, and has to land on it.
    for (const share of [0, 0.03, 0.08, 0.4, 0.92, 0.99, 1])
      expect(progressAt(msAt(share))).toBeCloseTo(share, 9);
    expect(finishFlightMs(1_000)).toBe(6_500);
    expect(finishFlightMs(42_195)).toBe(10_500);
  });

  it("gives a long distance a size that fits from its first figure", () => {
    expect(flightFigureScale("9.77")).toBe(1);
    expect(flightFigureScale("42.20")).toBeLessThan(1);
    expect(flightFigureScale("100.00")).toBeLessThan(
      flightFigureScale("42.20")
    );
  });
});
