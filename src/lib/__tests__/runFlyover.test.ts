import { describe, expect, it } from "vitest";
import type { GPSPoint } from "../gps";
import {
  buildFlyoverTrack,
  completedLapsAt,
  flightFigureScale,
  sampleFlyover,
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

  it("flies a run over the 180th meridian in one piece", () => {
    // Taveuni, in Fiji, which the line goes through: 640 m from side to side.
    const lons = [179.998, 179.999, -180, -179.999, -179.998, 179.999];
    const track = buildFlyoverTrack(
      lons.map((lon, i) => pt(-16.8, lon, i * 30_000)),
      150,
      300
    )!;
    const seen = track.points.map(({ lon }) => lon);
    seen
      .slice(1)
      .forEach((lon, i) => expect(Math.abs(lon - seen[i])).toBeLessThan(0.01));
    expect(sampleFlyover(track, 0.4).lon).toBeCloseTo(180, 2);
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

  it("gives a long distance a size that fits from its first figure", () => {
    expect(flightFigureScale("9.77")).toBe(1);
    expect(flightFigureScale("42.20")).toBeLessThan(1);
    expect(flightFigureScale("100.00")).toBeLessThan(
      flightFigureScale("42.20")
    );
  });
});
