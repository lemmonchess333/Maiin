/**
 * The ghost's race (Run32), for any two runs along the same line at any
 * changing paces: level at the start, apart by the difference in their
 * times at the finish, and the dot on the map always on the side the
 * words say ("12 s ahead" never draws the ghost in front).
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { movingClockMs, totalDistance, type GPSPoint } from "@/lib/gps";
import { mulberry32 } from "@/test/prng";
import { assertProperty } from "@/test/property";
import { ghostRace, pointAtClock, type RouteRun } from "../runGhost";

const M_PER_LAT = 110_540;
const M_PER_LON = 111_320 * Math.cos((51.5 * Math.PI) / 180);
const T0 = Date.UTC(2026, 9, 1, 7, 0, 0);

/** A run along `corners` (metres east and north), a point every `every`
 *  metres, each stretch at its own pace around `pace` seconds a km. */
function runAlong(
  id: string,
  corners: [number, number][],
  every: number,
  pace: number,
  seed: number
): RouteRun {
  const random = mulberry32(seed);
  const points: GPSPoint[] = [];
  let ms = T0;
  const push = (x: number, y: number) => {
    const lat = 51.5 + y / M_PER_LAT;
    const lon = -0.1 + x / M_PER_LON;
    points.push({
      lat,
      lon,
      rawLat: lat,
      rawLon: lon,
      altitude: null,
      accuracy: 5,
      speed: null,
      timestamp: Math.round(ms),
    });
  };
  push(...corners[0]);
  for (let i = 1; i < corners.length; i++) {
    const [ax, ay] = corners[i - 1];
    const [bx, by] = corners[i];
    const length = Math.hypot(bx - ax, by - ay);
    const steps = Math.max(1, Math.ceil(length / every));
    for (let s = 1; s <= steps; s++) {
      // Each stretch between 0.7 and 1.3 of the pace, never standing.
      ms += (length / steps / 1000) * pace * (0.7 + 0.6 * random()) * 1000;
      push(ax + ((bx - ax) * s) / steps, ay + ((by - ay) * s) / steps);
    }
  }
  const duration = Math.round(
    (movingClockMs(points[points.length - 1]) - movingClockMs(points[0])) / 1000
  );
  const distance = totalDistance(points);
  return {
    id,
    completedAt: new Date(T0),
    distance,
    duration,
    avgPace: duration / (distance / 1000),
    activityType: "freerun",
    isInvalid: false,
    savedAnyway: false,
    points,
  };
}

const corner = fc.tuple(
  fc.integer({ min: 0, max: 800 }),
  fc.integer({ min: 0, max: 800 })
);
const ride = fc.record({
  every: fc.integer({ min: 8, max: 30 }),
  pace: fc.integer({ min: 220, max: 520 }),
  seed: fc.integer({ min: 1, max: 1_000_000 }),
});

/** A line of three to six corners at least 300 m long, and two runs. */
const races = fc
  .record({
    corners: fc.array(corner, { minLength: 3, maxLength: 6 }),
    mine: ride,
    theirs: ride,
  })
  .filter(({ corners }) => {
    let length = 0;
    for (let i = 1; i < corners.length; i++)
      length += Math.hypot(
        corners[i][0] - corners[i - 1][0],
        corners[i][1] - corners[i - 1][1]
      );
    return length >= 300;
  });

describe("ghostRace (property)", () => {
  it("starts level, and ends apart by the two runs' times", () => {
    assertProperty(
      fc.property(races, ({ corners, mine, theirs }) => {
        const run = runAlong("this", corners, mine.every, mine.pace, mine.seed);
        const ghost = runAlong(
          "past",
          corners,
          theirs.every,
          theirs.pace,
          theirs.seed
        );
        const race = ghostRace(run, ghost);
        expect(race).not.toBeNull();
        const start = movingClockMs(run.points[0]);
        const end = movingClockMs(run.points[run.points.length - 1]);
        expect(race!.at(start).gapSec).toBeCloseTo(0, 6);
        expect(race!.at(end).gapSec).toBeCloseTo(
          run.duration - ghost.duration,
          6
        );
      })
    );
  });

  it("draws the ghost on the side of the runner the gap says", () => {
    assertProperty(
      fc.property(
        races,
        fc.array(fc.double({ min: 0, max: 1, noNaN: true }), {
          minLength: 1,
          maxLength: 8,
        }),
        ({ corners, mine, theirs }, moments) => {
          const run = runAlong(
            "this",
            corners,
            mine.every,
            mine.pace,
            mine.seed
          );
          const ghost = runAlong(
            "past",
            corners,
            theirs.every,
            theirs.pace,
            theirs.seed
          );
          const race = ghostRace(run, ghost)!;
          const start = movingClockMs(run.points[0]);
          const end = movingClockMs(run.points[run.points.length - 1]);
          for (const m of moments) {
            const clockMs = start + (end - start) * m;
            const { gapSec, ghostClockMs } = race.at(clockMs);
            expect(Number.isFinite(gapSec)).toBe(true);
            // Always somewhere on the run's own line.
            expect(ghostClockMs).toBeGreaterThanOrEqual(start);
            expect(ghostClockMs).toBeLessThanOrEqual(end);
            expect(pointAtClock(run.points, ghostClockMs)).not.toBeNull();
            // Ahead of your best: the ghost is not in front of you, and
            // behind it: the ghost is not behind you.
            if (gapSec < -0.01) expect(ghostClockMs).toBeLessThan(clockMs + 1);
            if (gapSec > 0.01)
              expect(ghostClockMs).toBeGreaterThan(clockMs - 1);
          }
        }
      ),
      { numRuns: 60 }
    );
  });
});
