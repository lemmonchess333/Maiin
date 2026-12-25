import { describe, expect, it } from "vitest";
import {
  buildRibbonGeometry,
  placeOnRibbon,
  settleHeights,
  type RibbonGeometry,
  type RibbonPoint,
} from "../ribbonGeometry";

const LAT = 51.5;
const LON = -0.1;
const M_PER_LAT = 111_194.9;
const M_PER_LON = M_PER_LAT * Math.cos((LAT * Math.PI) / 180);

/** A route by metres east and north of its start, its distance measured. */
function route(
  places: [east: number, north: number, breakBefore?: boolean][]
): RibbonPoint[] {
  let distM = 0;
  return places.map(([east, north, breakBefore], i) => {
    const before = places[i - 1];
    if (before && !breakBefore)
      distM += Math.hypot(east - before[0], north - before[1]);
    return {
      lat: LAT + north / M_PER_LAT,
      lon: LON + east / M_PER_LON,
      distM,
      ...(breakBefore ? { breakBefore } : {}),
    };
  });
}

/** One vertex: its place, its distance and the side of the line it is on. */
const vertex = ({ vertices }: RibbonGeometry, i: number) => ({
  x: vertices[i * 4],
  y: vertices[i * 4 + 1],
  distM: vertices[i * 4 + 2],
  side: vertices[i * 4 + 3],
});

/** Degrees the centre line turns at each of its points. */
function turns({ line, pieces }: RibbonGeometry): number[] {
  const out: number[] = [];
  for (const piece of pieces)
    for (let i = piece.from + 1; i < piece.to; i++) {
      const a = Math.atan2(
        line.y[i] - line.y[i - 1],
        line.x[i] - line.x[i - 1]
      );
      const b = Math.atan2(
        line.y[i + 1] - line.y[i],
        line.x[i + 1] - line.x[i]
      );
      const turn = Math.abs(((b - a) * 180) / Math.PI);
      out.push(Math.min(turn, 360 - turn));
    }
  return out;
}

describe("the ribbon's shape", () => {
  it("measures in metres from the first point, east and south", () => {
    const g = buildRibbonGeometry(
      route([
        [0, 0],
        [0, 100],
        [80, 100],
      ])
    );
    const last = g.line.count - 1;
    expect(g.line.x[0]).toBeCloseTo(0, 6);
    expect(g.line.y[0]).toBeCloseTo(0, 6);
    expect(g.line.x[last]).toBeCloseTo(80, 0);
    expect(g.line.y[last]).toBeCloseTo(-100, 0);
    expect(g.line.distM[last]).toBeCloseTo(180, 0);
    expect(g.line.lat[last]).toBeCloseTo(LAT + 100 / M_PER_LAT, 7);
    expect(g.line.lon[last]).toBeCloseTo(LON + 80 / M_PER_LON, 7);
  });

  it("gives each point of the line its two edges, at its own distance", () => {
    const g = buildRibbonGeometry(
      route([
        [0, 0],
        [12, 0],
        [24, 0],
      ])
    );
    const [piece] = g.pieces;
    // Two edges a point, a round end each way, and a neighbour beyond each.
    expect(g.vertices).toHaveLength((g.line.count + 4) * 2 * 4);
    expect(piece.count).toBe((g.line.count + 2) * 2);
    for (let i = 0; i < g.line.count; i++) {
      const left = vertex(g, piece.first + 4 + i * 2);
      const right = vertex(g, piece.first + 5 + i * 2);
      expect([left.side, right.side]).toEqual([-1, 1]);
      for (const v of [left, right]) {
        expect(v.distM).toBeCloseTo(g.line.distM[i], 3);
        expect(v.x).toBeCloseTo(g.line.x[i], 3);
      }
    }
    // The two ends are marked, so the shader can round them.
    expect(vertex(g, piece.first + 2).side).toBe(-2);
    expect(vertex(g, piece.first + piece.count + 1).side).toBe(3);
  });

  it("leaves a break of any size open", () => {
    for (const gap of [2, 40, 3_000]) {
      const g = buildRibbonGeometry(
        route([
          [0, 0],
          [50, 0],
          [50 + gap, 0, true],
          [100 + gap, 0],
        ])
      );
      expect(g.pieces).toHaveLength(2);
      const [a, b] = g.pieces;
      expect(g.line.x[a.to]).toBeCloseTo(50, 1);
      expect(g.line.x[b.from]).toBeCloseTo(50 + gap, 1);
      // The distance does not move across it, and no strip draws both.
      expect(a.toM).toBeCloseTo(50, 1);
      expect(b.fromM).toBeCloseTo(50, 1);
      expect(b.toM).toBeCloseTo(100, 1);
      expect(b.first).toBeGreaterThanOrEqual(a.first + a.count);
    }
  });

  it("rounds a sharp corner, and leaves a gentle one alone", () => {
    const sharp = buildRibbonGeometry(
      route([
        [0, 0],
        [60, 0],
        [60, 60],
      ])
    );
    expect(Math.max(...turns(sharp))).toBeLessThan(35);
    // Rounded at the corner, not across it.
    for (let i = 0; i < sharp.line.count; i++) {
      const off = Math.min(
        Math.abs(sharp.line.y[i]),
        Math.abs(sharp.line.x[i] - 60)
      );
      expect(off).toBeLessThan(1.6);
    }
    const gentle = route([
      [0, 0],
      [14, 0],
      [28, 5],
    ]);
    expect(buildRibbonGeometry(gentle).line.count).toBe(3);
  });

  it("turns round at a hairpin instead of folding over itself", () => {
    const g = buildRibbonGeometry(
      route([
        [0, 0],
        [60, 0],
        [0, 0.001],
      ])
    );
    expect(Math.max(...turns(g))).toBeLessThan(40);
    expect(Math.max(...g.line.x)).toBeLessThan(61);
  });

  it("follows the ground closely, however far apart the fixes are", () => {
    const g = buildRibbonGeometry(
      route([
        [0, 0],
        [400, 0],
        [400, 90],
      ])
    );
    for (let i = 1; i < g.line.count; i++) {
      const step = Math.hypot(
        g.line.x[i] - g.line.x[i - 1],
        g.line.y[i] - g.line.y[i - 1]
      );
      expect(step).toBeLessThanOrEqual(15.01);
      expect(g.line.distM[i]).toBeGreaterThanOrEqual(g.line.distM[i - 1]);
    }
  });

  it("drops the fixes that say nothing, and keeps the shape of the rest", () => {
    // A fix a second at an easy pace, wandering half a metre either side.
    const wander = Array.from({ length: 400 }, (_, i): [number, number] => [
      i * 3,
      Math.sin(i * 2.4) * 0.5,
    ]);
    const g = buildRibbonGeometry(route(wander));
    expect(g.line.count).toBeLessThan(130);
    // A real bend among them stays within a metre or two.
    const bend = Array.from({ length: 200 }, (_, i): [number, number] => {
      const angle = i / 60;
      return [80 * Math.sin(angle), 80 - 80 * Math.cos(angle)];
    });
    const round = buildRibbonGeometry(route(bend));
    for (let i = 0; i < round.line.count; i++) {
      const radius = Math.hypot(round.line.x[i], round.line.y[i] + 80);
      expect(Math.abs(radius - 80)).toBeLessThan(1.5);
    }
  });

  it("is made of finite numbers whatever stands still in the route", () => {
    const g = buildRibbonGeometry(
      route([
        [0, 0],
        [0, 0],
        [30, 0],
        [30, 0],
        [30, 0],
        [30, 40],
        [500, 500, true],
        [500, 500],
        [900, 900, true],
        [900, 940],
      ])
    );
    expect([...g.vertices].every(Number.isFinite)).toBe(true);
    // A piece with no length is not a line.
    expect(g.pieces).toHaveLength(2);
  });

  it("goes on over the 180th meridian as over any other", () => {
    const across = [179.998, 179.999, -180, -179.999].map((lon, i) => ({
      lat: -16.8,
      lon,
      distM: i * 106,
    }));
    const { line } = buildRibbonGeometry(across);
    const easts = [...line.x].slice(0, line.count);
    // 320 m of road, and not once round the world.
    expect(Math.max(...easts)).toBeCloseTo(319.3, 0);
    expect(Math.min(...easts)).toBe(0);
  });

  it("finds the runner's place on the line it drew", () => {
    const g = buildRibbonGeometry(
      route([
        [0, 0],
        [100, 0],
        [300, 0, true],
        [400, 0],
      ])
    );
    const at = (distM: number) => {
      const { i, t } = placeOnRibbon(g, distM);
      return g.line.x[i] + (g.line.x[i + 1] - g.line.x[i]) * t;
    };
    expect(at(-5)).toBeCloseTo(0, 3);
    expect(at(37)).toBeCloseTo(37, 0);
    // Across a break the runner is on one side or the other, never between.
    expect(at(99.9)).toBeCloseTo(99.9, 0);
    expect(at(100.1)).toBeCloseTo(300.1, 0);
    expect(at(9_999)).toBeCloseTo(400, 0);
  });
});

describe("the ribbon's height", () => {
  it("keeps what it knew where a height has not arrived", () => {
    const known = new Float32Array([80, 82, 90, 0, 0]);
    const heights = settleHeights([81, 0, 0, 0, 120], known);
    expect([...heights]).toEqual([81, 82, 90, 105, 120]);
  });

  it("takes a height from its neighbours where it never knew one", () => {
    expect([
      ...settleHeights([0, 0, 40, 0, 0, 0, 80, 0], new Float32Array(8)),
    ]).toEqual([40, 40, 40, 50, 60, 70, 80, 80]);
    expect([...settleHeights([0, 0], new Float32Array(2))]).toEqual([0, 0]);
  });
});
