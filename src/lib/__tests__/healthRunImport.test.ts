/**
 * Runs from Apple Health (Run31): which Health workouts become runs, and
 * the run each becomes. Pure rules; reading and saving are in
 * healthRunStore.test.ts.
 */
import { describe, expect, it } from "vitest";
import {
  candidateOf,
  healthRunDocument,
  isTroposWorkout,
  newHealthRuns,
  recordedByDevice,
  typedByHand,
  type HealthRunCandidate,
} from "../healthRunImport";
import {
  healthImportOf,
  healthRunId,
  healthWorkoutIdOf,
  isHealthRunId,
} from "../healthRunRecord";
import { isSharedEligible, isVolumeEligible } from "../runStatsEligibility";
import { parseSavedRun } from "../savedRuns";
import { estimateRunCalories } from "../gps";
import type { HealthRunningWorkout } from "../healthKit";

const WATCH = "com.apple.health.9F1C2A6E-1111-4222-8333-ABCDEFABCDEF";
const id = (n: number) =>
  `5F0C2B1E-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A 5 km, 25 minute run from the watch, starting at `start`. */
function workout(
  n: number,
  start: string,
  over: Partial<HealthRunningWorkout> = {}
): HealthRunningWorkout {
  const startMs = Date.parse(start);
  return {
    platformId: id(n),
    startDate: new Date(startMs).toISOString(),
    endDate: new Date(startMs + 26 * 60_000).toISOString(),
    duration: 1500,
    totalDistance: 5000,
    sourceName: "Ana’s Apple Watch",
    sourceId: WATCH,
    ...over,
  };
}

const MORNING = "2026-12-10T07:00:00Z";
const none = { saved: [], removed: new Set<string>() };

describe("who recorded it", () => {
  it("an Apple Watch or iPhone recorded it, by HealthKit's own source id", () => {
    expect(recordedByDevice(workout(1, MORNING))).toBe(true);
  });

  it("the Health app, where a workout is typed in, is not a device", () => {
    const typed = workout(1, MORNING, {
      sourceName: "Health",
      sourceId: "com.apple.Health",
      metadata: { HKWasUserEntered: "1" },
    });
    expect(typedByHand(typed)).toBe(true);
    expect(recordedByDevice(typed)).toBe(false);
    // The capital alone tells the two apart: no flag, still not a device.
    expect(
      recordedByDevice(workout(1, MORNING, { sourceId: "com.apple.Health" }))
    ).toBe(false);
  });

  it("a workout marked as entered by hand is not a device's, whatever its source", () => {
    expect(
      recordedByDevice(
        workout(1, MORNING, { metadata: { HKWasUserEntered: "1" } })
      )
    ).toBe(false);
  });

  it("another app's workout cannot be told from one typed into it", () => {
    for (const sourceId of [
      "com.strava.stravaride",
      "com.garmin.connect.mobile",
      "com.nike.nikeplus-gps",
      "",
    ])
      expect(recordedByDevice(workout(1, MORNING, { sourceId }))).toBe(false);
    expect(recordedByDevice(workout(1, MORNING, { sourceId: undefined }))).toBe(
      false
    );
  });

  it("knows a workout Tropos wrote itself, by its source or its sync identifier", () => {
    expect(
      isTroposWorkout(workout(1, MORNING, { sourceId: "com.tropos.app" }))
    ).toBe(true);
    expect(
      isTroposWorkout(
        workout(1, MORNING, { sourceId: "com.tropos.app.watchkitapp" })
      )
    ).toBe(true);
    expect(
      isTroposWorkout(
        workout(1, MORNING, {
          metadata: { HKMetadataKeySyncIdentifier: "tropos.run.abc123" },
        })
      )
    ).toBe(true);
    expect(isTroposWorkout(workout(1, MORNING))).toBe(false);
    expect(
      isTroposWorkout(workout(1, MORNING, { sourceId: "com.tropos.apple" }))
    ).toBe(false);
  });
});

describe("a workout as a run", () => {
  it("keeps its times, distance and moving time", () => {
    expect(candidateOf(workout(7, MORNING))).toEqual({
      runId: `health-${id(7).toLowerCase()}`,
      workoutId: id(7).toLowerCase(),
      startedAt: Date.parse(MORNING),
      finishedAt: Date.parse(MORNING) + 26 * 60_000,
      distance: 5000,
      duration: 1500,
      sourceName: "Ana’s Apple Watch",
      sourceId: WATCH,
      recordedByDevice: true,
      typedByHand: false,
      indoor: false,
    });
  });

  it("is not a run without a HealthKit id, readable times or the app's floor", () => {
    expect(
      candidateOf(workout(1, MORNING, { platformId: undefined }))
    ).toBeNull();
    expect(
      candidateOf(workout(1, MORNING, { platformId: "run/1" }))
    ).toBeNull();
    expect(candidateOf(workout(1, MORNING, { startDate: "soon" }))).toBeNull();
    expect(
      candidateOf(
        workout(1, MORNING, { endDate: new Date(MORNING).toISOString() })
      )
    ).toBeNull();
    expect(
      candidateOf(workout(1, MORNING, { totalDistance: undefined }))
    ).toBeNull();
    expect(candidateOf(workout(1, MORNING, { totalDistance: 40 }))).toBeNull();
    expect(
      candidateOf(
        workout(1, MORNING, {
          endDate: new Date(Date.parse(MORNING) + 20_000).toISOString(),
          duration: 20,
        })
      )
    ).toBeNull();
  });

  it("reads a duration Health does not give, or one longer than the workout, as the time it lasted", () => {
    expect(candidateOf(workout(1, MORNING, { duration: 0 }))?.duration).toBe(
      26 * 60
    );
    expect(candidateOf(workout(1, MORNING, { duration: 9000 }))?.duration).toBe(
      26 * 60
    );
  });

  it("is saved under the workout's id, which only such a run has", () => {
    expect(healthRunId(id(3))).toBe(`health-${id(3).toLowerCase()}`);
    expect(healthWorkoutIdOf(healthRunId(id(3)))).toBe(id(3).toLowerCase());
    expect(isHealthRunId(healthRunId(id(3)))).toBe(true);
    for (const other of ["gpx-1a2b3c4d", "health-", "health-nope", "abc"])
      expect(isHealthRunId(other)).toBe(false);
  });
});

describe("never twice", () => {
  it("adds every run Health holds that the app does not, oldest first", () => {
    const runs = newHealthRuns(
      [workout(2, "2026-12-12T07:00:00Z"), workout(1, MORNING)],
      none
    );
    expect(runs.map((run) => run.workoutId)).toEqual([
      id(1).toLowerCase(),
      id(2).toLowerCase(),
    ]);
  });

  it("never reads back a workout Tropos wrote", () => {
    expect(
      newHealthRuns(
        [
          workout(1, MORNING, { sourceId: "com.tropos.app" }),
          workout(2, "2026-12-12T07:00:00Z", {
            metadata: { HKMetadataKeySyncIdentifier: "tropos.run.r1" },
          }),
        ],
        none
      )
    ).toEqual([]);
  });

  it("skips a workout already saved under its own id", () => {
    const start = Date.parse(MORNING);
    expect(
      newHealthRuns([workout(1, MORNING)], {
        // Saved a year off, so only the id can match.
        saved: [{ id: healthRunId(id(1)), start: 0, end: 1 }],
        removed: new Set(),
      })
    ).toEqual([]);
    expect(start).toBeGreaterThan(1);
  });

  it("a workout that overlaps a saved run by more than half the shorter is that run", () => {
    const start = Date.parse(MORNING);
    const savedAt = (fromMin: number, toMin: number) => ({
      saved: [
        {
          id: "phone-run",
          start: start + fromMin * 60_000,
          end: start + toMin * 60_000,
        },
      ],
      removed: new Set<string>(),
    });
    // The phone recorded the same 26 minutes, started a minute later.
    expect(newHealthRuns([workout(1, MORNING)], savedAt(1, 27))).toEqual([]);
    // A second run that began as the first ended is its own run.
    expect(newHealthRuns([workout(1, MORNING)], savedAt(25, 60))).toHaveLength(
      1
    );
    expect(
      newHealthRuns([workout(1, MORNING)], savedAt(120, 150))
    ).toHaveLength(1);
  });

  it("a run the person removed stays removed", () => {
    expect(
      newHealthRuns([workout(1, MORNING), workout(2, "2026-12-12T07:00:00Z")], {
        saved: [],
        removed: new Set([id(1).toLowerCase()]),
      }).map((run) => run.workoutId)
    ).toEqual([id(2).toLowerCase()]);
  });

  it("adds one run when Health holds it twice, and keeps the copy a device recorded", () => {
    const runs = newHealthRuns(
      [
        workout(1, MORNING, {
          sourceName: "Strava",
          sourceId: "com.strava.stravaride",
          duration: 1560,
        }),
        workout(2, MORNING),
      ],
      none
    );
    expect(runs).toHaveLength(1);
    expect(runs[0].workoutId).toBe(id(2).toLowerCase());
    expect(runs[0].recordedByDevice).toBe(true);
  });

  it("of two copies no device recorded, keeps the longer", () => {
    const runs = newHealthRuns(
      [
        workout(1, MORNING, { sourceId: "com.a", duration: 1400 }),
        workout(2, MORNING, { sourceId: "com.b", duration: 1500 }),
      ],
      none
    );
    expect(runs.map((run) => run.workoutId)).toEqual([id(2).toLowerCase()]);
  });
});

describe("the run it is saved as", () => {
  const run = candidateOf(workout(7, MORNING)) as HealthRunCandidate;
  const ADDED = Date.parse("2026-12-11T09:00:00Z");

  it("is a run as any other, with no trace, and what the app kept of the workout", () => {
    const doc = healthRunDocument(run, { weightKg: 80, addedAt: ADDED });
    expect(doc).toMatchObject({
      distance: 5000,
      duration: 1500,
      avgPace: 300,
      points: [],
      splits: [],
      bestEfforts: [],
      type: "run",
      activityType: "freerun",
      place: null,
      isInvalid: false,
      savedAnyway: false,
      visibility: "followers",
      healthImport: {
        workoutId: id(7).toLowerCase(),
        sourceName: "Ana’s Apple Watch",
        sourceId: WATCH,
        recordedByDevice: true,
        addedAt: ADDED,
      },
    });
    expect(doc.startedAt.toMillis()).toBe(run.startedAt);
    // It ended when the workout ended, not when the app added it.
    expect(doc.completedAt.toMillis()).toBe(run.finishedAt);
  });

  it("takes Tropos's own estimate of its energy, never Health's figure", () => {
    const withEnergy = candidateOf({
      ...workout(7, MORNING),
      // Not a field the app reads at all.
      ...({ totalEnergyBurned: 9999 } as object),
    }) as HealthRunCandidate;
    const doc = healthRunDocument(withEnergy, { weightKg: 80, addedAt: ADDED });
    expect(doc.calories).toBe(estimateRunCalories(5000, 80));
    // No weight on the profile: the estimate's own stand-in, as a GPX takes.
    expect(
      healthRunDocument(run, { weightKg: null, addedAt: ADDED }).calories
    ).toBe(estimateRunCalories(5000, 75));
  });

  it("typed by hand it is a manual run, as one typed into Tropos is", () => {
    const typed = candidateOf(
      workout(8, MORNING, {
        sourceId: "com.apple.Health",
        metadata: { HKWasUserEntered: "1", HKIndoorWorkout: "1" },
      })
    ) as HealthRunCandidate;
    const doc = healthRunDocument(typed, { weightKg: 80, addedAt: ADDED });
    expect(doc.activityType).toBe("manual");
    expect(doc.place).toBeNull();
    expect(doc.healthImport.recordedByDevice).toBe(false);
  });

  it("indoors it is a treadmill run", () => {
    const indoor = candidateOf(
      workout(9, MORNING, { metadata: { HKIndoorWorkout: "1" } })
    ) as HealthRunCandidate;
    const doc = healthRunDocument(indoor, { weightKg: 80, addedAt: ADDED });
    expect(doc.place).toBe("treadmill");
    expect(doc.activityType).toBe("freerun");
  });

  it("read back, it counts for its owner, and for other people only when a device recorded it", () => {
    const read = (candidate: HealthRunCandidate) => {
      const doc = healthRunDocument(candidate, {
        weightKg: 80,
        addedAt: ADDED,
      });
      const saved = parseSavedRun(candidate.runId, doc);
      expect(saved).not.toBeNull();
      return saved!;
    };
    const watch = read(run);
    expect(watch.healthImport).toEqual({
      workoutId: id(7).toLowerCase(),
      sourceName: "Ana’s Apple Watch",
      sourceId: WATCH,
      recordedByDevice: true,
      addedAt: ADDED,
    });
    expect(isVolumeEligible(watch)).toBe(true);
    expect(isSharedEligible(watch)).toBe(true);

    const typed = read(
      candidateOf(
        workout(8, MORNING, {
          sourceId: "com.apple.Health",
          metadata: { HKWasUserEntered: "1" },
        })
      ) as HealthRunCandidate
    );
    expect(isVolumeEligible(typed)).toBe(true);
    expect(isSharedEligible(typed)).toBe(false);
  });
});

describe("what a stored run says of its workout", () => {
  it("is nothing for a run that was not added from Health", () => {
    expect(healthImportOf(undefined)).toBeNull();
    expect(healthImportOf(null)).toBeNull();
    expect(
      parseSavedRun("r1", {
        completedAt: new Date(),
        distance: 5000,
        duration: 1500,
      })?.healthImport
    ).toBeUndefined();
  });

  it("a value that is not the app's shape still reads as from Health, by no device", () => {
    for (const bad of ["com.apple.health", true, [], {}, 7]) {
      const read = healthImportOf(bad);
      expect(read).not.toBeNull();
      expect(read?.recordedByDevice).toBe(false);
      // So the app says of it what the server does.
      expect(
        isSharedEligible({ distance: 5000, duration: 1500, healthImport: read })
      ).toBe(false);
    }
  });
});
