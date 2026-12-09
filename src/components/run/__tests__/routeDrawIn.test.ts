/**
 * The finish screen's route draws itself in (owner, 29 November 2026): an
 * SVG copy of the map's line, in the map's colours, uncovered by one dash
 * along the whole route, with each lap's marker timed to the moment the
 * line reaches it.
 */
import { describe, expect, it } from "vitest";
import type { GPSPoint } from "@/lib/gps";
import { lapShares, routeDrawing } from "../routeDrawIn";

const fix = (east: number, extra: Partial<GPSPoint> = {}): GPSPoint => ({
  lat: 0,
  lon: east,
  rawLat: 0,
  rawLon: east,
  altitude: null,
  accuracy: 5,
  speed: null,
  timestamp: 1_700_000_000_000 + east * 1000,
  ...extra,
});

/** The screen as a straight line: 1 px a unit of longitude. */
const project = (p: GPSPoint) => ({ x: p.lon, y: 10 });
/** One metre a unit of longitude. */
const metres = (a: GPSPoint, b: GPSPoint) => Math.abs(b.lon - a.lon);

describe("routeDrawing", () => {
  it("traces the whole route as one line, a gap's jump included, and knows its length", () => {
    const points = [fix(0), fix(10), fix(30, { breakBefore: true }), fix(40)];
    const drawing = routeDrawing(points, [], [], project);
    expect(drawing.trace).toBe("M0 10L10 10L30 10L40 10");
    expect(drawing.length).toBe(40);
    // The casing, as the map draws it, leaves the gap open.
    expect(drawing.casing).toBe("M0 10L10 10M30 10L40 10");
  });

  it("joins stretches of one colour that follow on into one path", () => {
    const p = [fix(0), fix(1), fix(2), fix(3), fix(4)];
    const drawing = routeDrawing(
      p,
      [
        { from: p[0], to: p[1], color: "deep" },
        { from: p[1], to: p[2], color: "deep" },
        { from: p[2], to: p[3], color: "coral" },
        // Not following on from the stretch before: a new path.
        { from: p[4], to: p[4], color: "coral" },
      ],
      [{ from: p[3], to: p[4] }],
      project
    );
    expect(drawing.strokes).toEqual([
      { d: "M0 10L1 10L2 10", color: "deep" },
      { d: "M2 10L3 10", color: "coral" },
      { d: "M4 10L4 10", color: "coral" },
    ]);
    expect(drawing.gaps).toBe("M3 10L4 10");
  });
});

describe("lapShares", () => {
  it("times each lap's marker to the share of the line drawn when it gets there", () => {
    const points = Array.from({ length: 11 }, (_, i) => fix(i * 300));
    // 3 km: laps at 1000, 2000 and 3000 m of 3000.
    const shares = lapShares(points, 1000, project, metres);
    expect(shares.map((s) => Math.round(s * 1000) / 1000)).toEqual([
      0.333, 0.667, 1,
    ]);
  });

  it("counts no metres across a gap, though the line takes time to cross it", () => {
    const points = [
      fix(0),
      fix(1000),
      fix(3000, { breakBefore: true }),
      fix(4000),
    ];
    // The second lap ends 1000 m after the gap, at the route's end. The
    // line spends half its length before the gap, and its jump across it.
    const shares = lapShares(points, 1000, project, metres);
    expect(shares).toEqual([0.25, 1]);
  });

  it("leaves out a lap the route does not reach, and has none for no route", () => {
    expect(lapShares([fix(0), fix(900)], 1000, project, metres)).toEqual([]);
    expect(lapShares([fix(0)], 1000, project, metres)).toEqual([]);
  });
});
