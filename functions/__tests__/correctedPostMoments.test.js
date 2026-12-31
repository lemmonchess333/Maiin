/**
 * A corrected lift's post and its moments (Soc15). The PRs on a post were
 * judged as the session finished, against records that live with the app;
 * once the sets are corrected the server cannot judge them again, so the
 * post stops claiming them. What a correction cannot change stays.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { FieldValue } = require("firebase-admin/firestore");
const { correctedPostMoments } = require("../lib/workoutCorrections");

const PR = { kind: "pr", exercise: "Bench press", weightKg: 90, reps: 5 };
const STREAK = { kind: "streak", days: 30 };
const WEEK = { kind: "planWeek", week: 4, weeks: 12 };

describe("correctedPostMoments", () => {
  it("drops the PR moments and the PR count, keeping the rest in order", () => {
    const update = correctedPostMoments({
      prCount: 2,
      moments: [STREAK, PR, WEEK],
    });
    expect(update.moments).toEqual([STREAK, WEEK]);
    expect(update.prCount.isEqual(FieldValue.delete())).toBe(true);
  });

  it("deletes the moments field when only PRs were on it", () => {
    const update = correctedPostMoments({ prCount: 1, moments: [PR] });
    expect(update.moments.isEqual(FieldValue.delete())).toBe(true);
    expect(update.prCount.isEqual(FieldValue.delete())).toBe(true);
  });

  it("leaves a post that claims no PR as it is", () => {
    expect(correctedPostMoments({ moments: [STREAK, WEEK] })).toEqual({});
    // A post from before moments, and a run's.
    expect(correctedPostMoments({ totalVolume: 4200 })).toEqual({});
    expect(correctedPostMoments(undefined)).toEqual({});
  });
});

const { formatCorrectedExerciseSummary } = require("../lib/workoutCorrections");
const {
  memoryFirestore,
  fieldDelete,
} = require("./helpers/memoryFirestore.cjs");
const {
  runRoutePointsChanged,
  syncSharedRunFigures,
} = require("../lib/runCorrections");

describe("formatCorrectedExerciseSummary", () => {
  it("formats bodyweight, uncalibrated 0 kg, and weighted holds matching client summary rules", () => {
    expect(
      formatCorrectedExerciseSummary({
        exerciseId: "pull-ups",
        sets: [
          { reps: 10, weightKg: 0 },
          { reps: 10, weightKg: 0 },
          { reps: 10, weightKg: 0 },
        ],
      })
    ).toBe("3 × 10 BW");

    expect(
      formatCorrectedExerciseSummary({
        exerciseId: "barbell-squat",
        sets: [
          { reps: 8, weightKg: 0 },
          { reps: 8, weightKg: 0 },
        ],
      })
    ).toBe("2 × 8");

    expect(
      formatCorrectedExerciseSummary({
        exerciseId: "weighted-plank",
        repUnit: "seconds",
        sets: [
          { reps: 45, weightKg: 20 },
          { reps: 45, weightKg: 20 },
        ],
      })
    ).toBe("2 × 20 kg × 45 s");

    expect(
      formatCorrectedExerciseSummary({
        exerciseId: "plank",
        repUnit: "seconds",
        sets: [{ reps: 60, weightKg: 0 }],
      })
    ).toBe("1 × 60 s");
  });
});

describe("syncSharedRunFigures — cropped route privacy", () => {
  const makePoints = (n, startLat = 51.5) =>
    Array.from({ length: n }, (_, i) => ({
      lat: startLat + i * 0.0005,
      lon: -0.1,
      timestamp: 1_700_000_000_000 + i * 10_000,
    }));

  /** A run cropped on its page, and the post it was shared in. */
  const cropped = (post = {}, settings = {}) =>
    memoryFirestore({
      "users/u1": settings,
      "users/u1/runs/run-1": {
        sharedActivityId: "post-1",
        distance: 5000,
        duration: 1500,
        avgPace: 300,
        points: makePoints(30, 51.51),
      },
      "activities/post-1": {
        authorId: "u1",
        type: "run",
        distance: 8000,
        duration: 2400,
        avgPace: 300,
        routePreview: [
          { lat: 51.5, lon: -0.1 },
          { lat: 51.55, lon: -0.1 },
        ],
        routeEnds: "hidden",
        routeMap: {
          light: "https://example/l.jpg",
          dark: "https://example/d.jpg",
        },
        ...post,
      },
    });
  const sync = async (db) => {
    const deletedPrefixes = [];
    const outcome = await syncSharedRunFigures(db, "u1", "run-1", {
      fieldValue: { delete: fieldDelete },
      trackChanged: true,
      getBucket: () => ({
        deleteFiles: async ({ prefix }) => {
          deletedPrefixes.push(prefix);
        },
      }),
    });
    return { outcome, deletedPrefixes, post: db.data.get("activities/post-1") };
  };

  it("knows a changed trace from the same one", () => {
    const before = { points: makePoints(40) };
    const after = { points: makePoints(25) };
    expect(runRoutePointsChanged(before, after)).toBe(true);
    expect(runRoutePointsChanged(after, after)).toBe(false);
  });

  it("gives the post the cropped route and takes its old map image away for good", async () => {
    const db = cropped();
    const { outcome, deletedPrefixes, post } = await sync(db);
    expect(outcome).toBe("updated");
    expect(post.distance).toBe(5000);
    expect(post.routePreview.length).toBeGreaterThan(1);
    // Its new start is hidden, as the old one was.
    expect(post.routePreview[0].lat).toBeGreaterThan(51.51);
    expect(post).not.toHaveProperty("routeMap");
    expect(post.routeMapOff).toBe(true);
    expect(deletedPrefixes).toEqual(["route-maps/u1/post-1/"]);

    // Delivered again, it finds nothing to write.
    const writes = db.operations.length;
    expect((await sync(db)).outcome).toBe("unchanged");
    expect(db.operations).toHaveLength(writes);
  });

  it("cuts the zones out of the cropped route", async () => {
    const db = cropped();
    db.data.set("users/u1/privacyZones/z", {
      lat: 51.516,
      lon: -0.1,
      radiusMeters: 200,
    });
    const { post } = await sync(db);
    expect(post.routePreview.length).toBeGreaterThan(1);
    expect(
      post.routePreview.some((p) => Math.abs(p.lat - 51.516) < 0.0018)
    ).toBe(false);
  });

  it.each([
    // The setting now, how the post went out, whether its start shows.
    [{ hideSharedRouteEnds: false }, "shown", true],
    [{ hideSharedRouteEnds: false }, "hidden", false],
    [{ hideSharedRouteEnds: false }, undefined, false],
    [{}, "shown", false],
  ])(
    "shows the cropped run's ends only if both allow it (%o, %s)",
    async (settings, routeEnds, shown) => {
      const { post } = await sync(cropped({ routeEnds }, settings));
      expect(post.routePreview[0].lat === 51.51).toBe(shown);
      expect(post.routeEnds).toBe(shown ? "shown" : "hidden");
    }
  );

  it("leaves a post whose route was withheld without one", async () => {
    const { post, deletedPrefixes } = await sync(
      cropped({ routePreview: [], routeMap: undefined })
    );
    expect(post.distance).toBe(5000);
    expect(post.routePreview).toEqual([]);
    expect(deletedPrefixes).toEqual([]);
  });

  it("writes nothing when the settings cannot be read, so the event is retried", async () => {
    const db = cropped();
    db.failures.set("query:users/u1/privacyZones", new Error("unavailable"));
    await expect(sync(db)).rejects.toThrow("unavailable");
    expect(db.operations).toEqual([]);
  });
});
