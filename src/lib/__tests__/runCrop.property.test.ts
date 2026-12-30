/**
 * What holds for every crop: with nothing trimmed the run is the run that
 * was saved, whatever is trimmed no figure grows, and trimming more never
 * gives anything back.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import { cropRun, type CroppedRunStats, type RunToCrop } from "../runCrop";
import { METRES_PER_MILE } from "../distanceUnits";
import {
  calculateSplits,
  detectBestEfforts,
  totalDistance,
  type GPSPoint,
} from "../gps";
import { KEPT_ROUTE_POINTS, sampleRoute } from "../routeSegments";

const START = 1_700_000_000_000;

/** A figure spread evenly between two, in thousandths of the way: a plain
 *  `fc.double` from 0 is nearly always next to 0. */
const between = (low: number, high: number) =>
  fc
    .integer({ min: 0, max: 1000 })
    .map((part) => low + ((high - low) * part) / 1000);

/** A run of `legs`, each some seconds at a speed on a heading, a fix every
 *  other second; then its route with a stretch cut out, and thinned. */
const savedRun: fc.Arbitrary<RunToCrop> = fc
  .record({
    legs: fc.array(
      fc.record({
        seconds: fc.integer({ min: 60, max: 900 }),
        speed: between(1.2, 5.5),
        heading: between(0, 2 * Math.PI),
        pausedMs: fc.constantFrom(0, 0, 45_000),
      }),
      { minLength: 1, maxLength: 8 }
    ),
    /** The share of the route a zone takes, and where it starts. */
    zone: fc.option(
      fc.record({
        from: between(0, 0.9),
        share: between(0.01, 0.4),
      }),
      { nil: null }
    ),
    waitSeconds: fc.constantFrom(0, 0, 40),
  })
  .map(({ legs, zone, waitSeconds }) => {
    const points: GPSPoint[] = [];
    let north = 0;
    let east = 0;
    let at = START + waitSeconds * 1000;
    let pausedMs = 0;
    for (const leg of legs) {
      pausedMs += leg.pausedMs;
      at += leg.pausedMs;
      for (let s = 0; s < leg.seconds; s += 2) {
        const lat = 51.5 + north / 111_195;
        const lon = -0.12 + east / 69_220;
        points.push({
          lat,
          lon,
          rawLat: lat,
          rawLon: lon,
          altitude: 20 + 10 * Math.sin((north + east) / 300),
          accuracy: 5,
          speed: leg.speed,
          timestamp: at,
          pausedMs,
        });
        at += 2000;
        north += Math.cos(leg.heading) * leg.speed * 2;
        east += Math.sin(leg.heading) * leg.speed * 2;
      }
    }
    const distance = Math.round(totalDistance(points));
    const last = points[points.length - 1];
    let route = points;
    if (zone) {
      const from = Math.floor(points.length * zone.from);
      const to = Math.ceil(points.length * (zone.from + zone.share));
      const after = points.slice(to);
      route = [
        ...points.slice(0, from),
        ...after.map((p, i) =>
          i === 0 && from > 0 ? { ...p, breakBefore: true } : p
        ),
      ];
      if (route.length < 10) route = points;
    }
    const splits = calculateSplits(points);
    return {
      points: sampleRoute(route, KEPT_ROUTE_POINTS),
      distance,
      duration: Math.round((last.timestamp - START - pausedMs) / 1000),
      elevationGain: 30,
      calories: Math.round(distance * 0.07),
      splits,
      mileSplits: calculateSplits(points, METRES_PER_MILE),
      bestEfforts: detectBestEfforts(points, distance),
      lapSplits: splits.map((split, i) => ({
        index: i + 1,
        label: `Lap ${i + 1}`,
        kind: "manual" as const,
        distanceMeters: 1000,
        durationSeconds: Math.round(split.time),
        paceSecondsPerKm: split.paceSeconds,
      })),
      recordingStartedAtMs: START,
      recordingEndedAtMs: last.timestamp + 2000,
    };
  });

const share = between(0, 1);

/** Two ends as shares of the route, the first before the second. */
function ends(run: RunToCrop, a: number, b: number): [number, number] {
  const last = run.points.length - 1;
  const [from, to] = [Math.round(a * last), Math.round(b * last)];
  return from <= to ? [from, to] : [to, from];
}

function crop(
  run: RunToCrop,
  [from, to]: [number, number]
): CroppedRunStats | null {
  const result = cropRun(run, from, to, 70);
  return result.ok ? result.data : null;
}

describe("a crop", () => {
  it("leaves the run as it was saved when nothing is trimmed", () => {
    assertProperty(
      fc.property(savedRun, (run) => {
        fc.pre(run.distance >= 50);
        const cropped = crop(run, [0, run.points.length - 1]);
        expect(cropped).toMatchObject({
          distance: run.distance,
          duration: run.duration,
          elevationGain: run.elevationGain,
          calories: run.calories,
          splits: run.splits,
          mileSplits: run.mileSplits,
          bestEfforts: run.bestEfforts,
          points: run.points,
        });
      })
    );
  });

  it("never makes a run longer, higher or faster than it was", () => {
    assertProperty(
      fc.property(savedRun, share, share, (run, a, b) => {
        const cropped = crop(run, ends(run, a, b));
        if (!cropped) return;
        expect(cropped.distance).toBeLessThanOrEqual(run.distance);
        expect(cropped.duration).toBeLessThanOrEqual(run.duration);
        expect(cropped.duration).toBeGreaterThan(0);
        expect(cropped.elevationGain).toBeLessThanOrEqual(run.elevationGain!);
        expect(cropped.elevationGain).toBeGreaterThanOrEqual(0);
        expect(cropped.calories).toBeLessThanOrEqual(run.calories!);
        // No more whole kilometres or miles than the distance holds.
        expect(cropped.splits.length * 1000).toBeLessThanOrEqual(
          cropped.distance
        );
        expect(
          cropped.mileSplits!.length * METRES_PER_MILE
        ).toBeLessThanOrEqual(cropped.distance);
        expect(cropped.splits.map((s) => s.km)).toEqual(
          cropped.splits.map((_, i) => i + 1)
        );
        for (const effort of cropped.bestEfforts) {
          const before = run.bestEfforts!.find(
            (e) => e.distance === effort.distance
          );
          expect(before).toBeDefined();
          expect(effort.time).toBeGreaterThanOrEqual(before!.time - 1e-6);
          expect(effort.distance).toBeLessThanOrEqual(cropped.distance);
        }
      })
    );
  });

  it("takes no more than the trimmed ends could have held", () => {
    assertProperty(
      fc.property(savedRun, share, share, (run, a, b) => {
        const [from, to] = ends(run, a, b);
        const cropped = crop(run, [from, to]);
        if (!cropped) return;
        const { points } = run;
        const clock = (i: number) =>
          points[i].timestamp - (points[i].pausedMs ?? 0);
        const trimmed =
          (clock(from) - clock(0) + clock(points.length - 1) - clock(to)) /
          1000;
        expect(
          Math.abs(run.duration - cropped.duration - trimmed)
        ).toBeLessThanOrEqual(1);
        // No leg is faster than 5.5 m/s, and a thinned corner is cut by
        // half at most.
        expect(run.distance - cropped.distance).toBeLessThanOrEqual(
          trimmed * 5.5 * 1.6 + 5
        );
      })
    );
  });

  it("comes to the same trimmed in two goes as in one", () => {
    assertProperty(
      fc.property(savedRun, share, share, (run, a, b) => {
        const [from, to] = ends(run, a, b);
        const once = crop(run, [from, to]);
        const start = crop(run, [from, run.points.length - 1]);
        if (!once || !start) return;
        const twice = crop({ ...run, ...start }, [0, to - from]);
        if (!twice) return;
        // What a zone hides is counted at the average pace of the run it is
        // cropped from, which the first go changes. All of the route seen,
        // each go rounds to the metre.
        if (totalDistance([...run.points]) > run.distance * 0.995)
          expect(Math.abs(twice.distance - once.distance)).toBeLessThanOrEqual(
            10
          );
        // Each go rounds to the second.
        expect(Math.abs(twice.duration - once.duration)).toBeLessThanOrEqual(1);
        expect(twice.recordingStartedAtMs).toBe(once.recordingStartedAtMs);
        expect(twice.recordingEndedAtMs).toBe(once.recordingEndedAtMs);
        expect(twice.lapSplits.length).toBe(once.lapSplits.length);
        twice.lapSplits.forEach((lap, i) => {
          const same = once.lapSplits[i];
          expect(
            Math.abs(lap.durationSeconds - same.durationSeconds)
          ).toBeLessThanOrEqual(2);
        });
      })
    );
  });

  it("never gives anything back for trimming more", () => {
    assertProperty(
      fc.property(savedRun, share, share, share, share, (run, a, b, c, d) => {
        const [from, to] = ends(run, a, b);
        const inner = (part: number) => from + Math.round(part * (to - from));
        const [low, high] = [Math.min(c, d), Math.max(c, d)];
        const outer = crop(run, [from, to]);
        const tighter = crop(run, [inner(low), inner(high)]);
        if (!outer || !tighter) return;
        expect(tighter.distance).toBeLessThanOrEqual(outer.distance);
        expect(tighter.duration).toBeLessThanOrEqual(outer.duration);
      })
    );
  });
});
