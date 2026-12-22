import { describe, it, expect } from "vitest";
import fc from "fast-check";
import type { GPSPoint } from "../gps";
import type { RouteRun } from "../runGhost";
import { createLiveGhost, liveGhostWatchLabel } from "../liveGhost";

const LAT0 = 51.5074;
const LON0 = -0.1278;
const M_PER_LAT = 110_540;
const M_PER_LON = 111_320 * Math.cos((LAT0 * Math.PI) / 180);

function straightGhost(distanceM: number, durationSec: number): RouteRun {
  const n = 25;
  const startMs = 1_700_000_000_000;
  const points: GPSPoint[] = Array.from({ length: n }, (_, i) => {
    const frac = i / (n - 1);
    const lon = LON0 + (distanceM * frac) / M_PER_LON;
    return {
      lat: LAT0,
      lon,
      altitude: null,
      accuracy: 5,
      speed: null,
      timestamp: startMs + durationSec * frac * 1000,
      rawLat: LAT0,
      rawLon: lon,
    };
  });
  return {
    id: "ghost",
    startedAt: new Date(startMs),
    completedAt: new Date(startMs + durationSec * 1000),
    distance: distanceM,
    duration: durationSec,
    avgPace: durationSec / (distanceM / 1000),
    activityType: "easy",
    points,
  };
}

describe("liveGhost property invariants (Run32 step 2)", () => {
  it("starts at 0 gap, ends at the exact duration difference, and matches sign at every point", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1000, max: 15_000 }),
        fc.integer({ min: 240, max: 5400 }),
        fc.integer({ min: -300, max: 300 }),
        (distanceM, ghostSec, finishDiff) => {
          const myTotalSec = Math.max(60, ghostSec + finishDiff);
          const ghost = straightGhost(distanceM, ghostSec);
          const tracker = createLiveGhost(ghost)!;
          expect(tracker).not.toBeNull();

          const startSnap = tracker.evaluate(ghost.points[0], 0);
          expect(startSnap.onRoute).toBe(true);
          expect(Math.abs(startSnap.gapSec!)).toBeLessThan(0.5);

          // Step smoothly through every point along the route.
          for (let i = 1; i < ghost.points.length; i++) {
            const frac = i / (ghost.points.length - 1);
            const myT = myTotalSec * frac;
            const expectedGap = myT - ghostSec * frac;
            const snap = tracker.evaluate(ghost.points[i], myT);
            expect(snap.onRoute).toBe(true);
            expect(Math.abs(snap.gapSec! - expectedGap)).toBeLessThan(0.5);
            expect(snap.ghostPoint).not.toBeNull();
            expect(
              Math.abs(snap.ghostPoint!.lat - LAT0) * M_PER_LAT
            ).toBeLessThan(1);
          }
        }
      ),
      { numRuns: 60 }
    );
  });

  it("always produces a Watch ghost label within the 24-character native limit", () => {
    fc.assert(
      fc.property(fc.integer({ min: -86_400, max: 86_400 }), (gapSec) => {
        const { label, ahead } = liveGhostWatchLabel(gapSec);
        expect(label.length).toBeGreaterThan(0);
        expect(label.length).toBeLessThanOrEqual(24);
        if (Math.abs(gapSec) <= 2) expect(ahead).toBeNull();
        else if (gapSec < -2) expect(ahead).toBe(true);
        else expect(ahead).toBe(false);
      }),
      { numRuns: 100 }
    );
  });
});
