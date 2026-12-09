import { describe, expect, it } from "vitest";
import {
  FORM_SCALE,
  FUSE_MS,
  GATHER_MS,
  TOTAL_MS,
  sizeAt,
  dotAt,
  fuseAt,
  sampleMark,
  seeded,
  turnAt,
} from "../launchDots";

/** The mark's two shapes, as boxes: near enough for the sampler's rules. */
const inside = (x: number, y: number): 0 | 1 | null =>
  x >= 250 && x <= 774 && y >= 256 && y <= 406
    ? 0
    : x >= 437 && x <= 587 && y >= 417 && y <= 774
      ? 1
      : null;

describe("the cloud", () => {
  const points = sampleMark(inside);

  it("fills both shapes, the same way every time", () => {
    expect(points.some((p) => p.part === 0)).toBe(true);
    expect(points.some((p) => p.part === 1)).toBe(true);
    expect(sampleMark(inside)).toEqual(points);
  });

  it("starts away from the mark and lands on it", () => {
    const away = points.map((p) => {
      const start = dotAt(p, 0);
      return Math.hypot(start.x - p.x, start.y - p.y);
    });
    // Out around the mark: a few pass near their place in the turn.
    expect(away.reduce((sum, d) => sum + d, 0) / away.length).toBeGreaterThan(
      300
    );
    for (const p of points) {
      const end = dotAt(p, GATHER_MS);
      expect(end.x).toBeCloseTo(p.x, 6);
      expect(end.y).toBeCloseTo(p.y, 6);
      expect(end.scale).toBeCloseTo(1, 6);
      expect(end.alpha).toBeCloseTo(1, 6);
    }
  });

  it("gathers the bar before the stem, so the stem still rises into it", () => {
    const mean = (part: 0 | 1) => {
      const own = points.filter((p) => p.part === part);
      return own.reduce((sum, p) => sum + p.delay, 0) / own.length;
    };
    expect(mean(0)).toBeLessThan(mean(1));
    const stem = points.filter((p) => p.part === 1);
    expect(stem.every((p) => p.sy > 0)).toBe(true);
  });
});

describe("the timeline", () => {
  it("turns from side-on to face-on as it gathers", () => {
    expect(turnAt(0).yaw).toBeGreaterThan(1);
    expect(turnAt(GATHER_MS)).toEqual({ yaw: 0, pitch: 0 });
  });

  it("fuses into the drawn mark only once the dots are in place", () => {
    expect(fuseAt(GATHER_MS)).toBeCloseTo(0, 9);
    expect(fuseAt(GATHER_MS + FUSE_MS / 2)).toBeCloseTo(0.5, 6);
    expect(fuseAt(TOTAL_MS)).toBe(1);
  });

  it("forms large and settles to the launch image's size", () => {
    expect(sizeAt(0)).toBe(FORM_SCALE);
    expect(sizeAt(GATHER_MS)).toBe(FORM_SCALE);
    expect(sizeAt(TOTAL_MS)).toBe(1);
  });

  it("draws from a seed, so a rendered clip matches the lab", () => {
    const a = seeded(3);
    const b = seeded(3);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
