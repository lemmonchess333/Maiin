/**
 * A run the app was killed during and nobody came back to in time is
 * reviewed as a finished one. Its finish is worked out from what the phone
 * kept, so the figures must be the run's own up to its last write.
 */
import { describe, expect, it } from "vitest";
import { finishOfCutOffRun } from "../cutOffRun";
import { calculateSplits, totalDistance, type GPSPoint } from "../gps";
import { METRES_PER_MILE } from "../distanceUnits";
import { freeformPlanMetadata } from "../runPlanMetadata";
import { RUN_RESUME_SCHEMA_VERSION, type StoredRun } from "../runResumeStorage";

const START = Date.UTC(2026, 9, 1, 18, 0);

/** Fifty minutes at 3 m/s, a fix a second. */
const TRAIL: GPSPoint[] = Array.from({ length: 3001 }, (_, i) => ({
  lat: 51.5 + (i * 3) / 111_195,
  lon: -0.12,
  rawLat: 51.5 + (i * 3) / 111_195,
  rawLon: -0.12,
  timestamp: START + i * 1000,
  altitude: 10,
  accuracy: 5,
  speed: 3,
}));

function cutOff(extra: Partial<StoredRun> = {}): StoredRun {
  return {
    v: RUN_RESUME_SCHEMA_VERSION,
    config: {
      activityType: "easy",
      autoPause: true,
      audioCues: true,
      audioCueFrequency: "every_km",
      paceAlerts: true,
      voiceRate: 0.9,
      displayStats: ["pace", "distance", "time"],
      target: { type: "none" },
      planMetadata: freeformPlanMetadata("freeform"),
    },
    startedAt: START - 5000,
    recordingStartedAt: START,
    accumulatedSeconds: 3000.4,
    isRunning: false,
    points: TRAIL,
    lastWriteAt: START + 3_000_400,
    phase: "finished",
    cutOff: "moving",
    ...extra,
  };
}

describe("finishOfCutOffRun", () => {
  it("ends the run at its last write, with the figures its trail gives", () => {
    const finish = finishOfCutOffRun(cutOff());
    expect(finish.finishedAt).toBe(START + 3_000_400);
    expect(finish.elapsed).toBe(3000);
    expect(finish.distance).toBeCloseTo(totalDistance(TRAIL), 6);
    expect(finish.distance).toBeGreaterThan(8950);
    expect(finish.splits).toHaveLength(8);
    expect(finish.mileSplits).toEqual(calculateSplits(TRAIL, METRES_PER_MILE));
    expect(finish.routeQuality?.confidence).toBe("good");
    // What only the live page knew is not guessed at.
    expect(finish.workPortion).toBeNull();
  });

  it("ends a paused run where its clock stopped, not where the phone died", () => {
    // Paused at 50 minutes, then left on a table for three hours, written
    // every five seconds all the while.
    const finish = finishOfCutOffRun(
      cutOff({ cutOff: "paused", lastWriteAt: START + 4 * 3_600_000 })
    );
    expect(finish.finishedAt).toBe(START + 3_000_400 - 400);
  });

  it("takes a treadmill run's distance as it was being typed", () => {
    const config = { ...cutOff().config, place: "treadmill" as const };
    const typed = finishOfCutOffRun(
      cutOff({
        config,
        points: [],
        manualDistanceDraft: { version: 1, raw: "5,2", unit: "km" },
      })
    );
    expect(typed).toMatchObject({
      distance: 5200,
      splits: [],
      mileSplits: [],
      routeQuality: null,
    });
    // Nothing typed yet: the review asks for it.
    expect(finishOfCutOffRun(cutOff({ config, points: [] })).distance).toBe(0);
  });

  it("keeps the laps pressed before the app closed", () => {
    const { lapSplits } = finishOfCutOffRun(
      cutOff({ manualLapAnchors: [{ elapsed: 1500, distance: 4500 }] })
    );
    expect(lapSplits?.map((lap) => lap.durationSeconds)).toEqual([1500, 1500]);
  });
});
