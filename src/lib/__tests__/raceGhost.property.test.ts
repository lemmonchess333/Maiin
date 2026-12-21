import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  createLiveRaceGhost,
  splitCurveOf,
  splitDistanceAtTime,
  splitTimeAtDistance,
} from "../raceGhost";

describe("raceGhost properties", () => {
  it("splitTimeAtDistance is strictly monotonic and exact at every km knot, and inverts via splitDistanceAtTime", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 180, max: 600 }), {
          minLength: 1,
          maxLength: 42,
        }),
        fc.integer({ min: 0, max: 950 }),
        (splits, extraM) => {
          const sum = splits.reduce((a, b) => a + b, 0);
          const extraSec = Math.round(
            (extraM / 1000) * splits[splits.length - 1]
          );
          const distance = splits.length * 1000 + extraM;
          const duration = sum + extraSec;
          const curve = splitCurveOf({
            distance,
            duration,
            kmSplitSeconds: splits,
          })!;
          expect(curve).not.toBeNull();

          let running = 0;
          for (let i = 0; i < splits.length; i += 1) {
            running += splits[i];
            expect(splitTimeAtDistance(curve, (i + 1) * 1000)).toBeCloseTo(
              running,
              6
            );
          }

          let prevT = -1;
          for (let d = 0; d <= distance + 500; d += 250) {
            const t = splitTimeAtDistance(curve, d);
            expect(t).toBeGreaterThan(prevT);
            expect(splitDistanceAtTime(curve, t)).toBeCloseTo(d, 3);
            prevT = t;
          }
        }
      ),
      { numRuns: 50 }
    );
  });

  it("createLiveRaceGhost always returns finite gapSec and onRoute=true for any positive distance", () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 200, max: 500 }), {
          minLength: 1,
          maxLength: 21,
        }),
        fc.double({ min: 1, max: 30_000, noNaN: true }),
        fc.double({ min: 0, max: 15_000, noNaN: true }),
        (splits, coveredMeters, elapsedSec) => {
          const duration = splits.reduce((a, b) => a + b, 0);
          const tracker = createLiveRaceGhost({
            distance: splits.length * 1000,
            duration,
            kmSplitSeconds: splits,
          })!;
          const snap = tracker.evaluate(coveredMeters, elapsedSec);
          expect(snap.onRoute).toBe(true);
          expect(snap.ghostPoint).toBeNull();
          expect(snap.gapSec).not.toBeNull();
          expect(Number.isFinite(snap.gapSec!)).toBe(true);
        }
      ),
      { numRuns: 60 }
    );
  });
});
