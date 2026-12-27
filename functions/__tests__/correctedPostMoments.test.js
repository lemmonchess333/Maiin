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
  buildCroppedRoutePreview,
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

  it("detects trace changes and trims privacy zones and ends from cropped previews", () => {
    const before = { points: makePoints(40) };
    const after = { points: makePoints(25) };
    expect(runRoutePointsChanged(before, after)).toBe(true);
    expect(runRoutePointsChanged(after, after)).toBe(false);

    const preview = buildCroppedRoutePreview(
      after.points,
      [{ lat: 51.5, lon: -0.1, radiusMeters: 300 }],
      false
    );
    expect(preview.length).toBeGreaterThan(1);
    expect(preview.every((p) => p.lat > 51.502)).toBe(true);
  });

  it("updates routePreview, deletes stale routeMap field and Storage files, and preserves withheld posts", async () => {
    const updates = [];
    const deletedPrefixes = [];
    const croppedPoints = makePoints(30, 51.51);
    const postDoc = {
      authorId: "u1",
      type: "run",
      distance: 8000,
      duration: 2400,
      avgPace: 300,
      routePreview: [
        { lat: 51.5, lon: -0.1 },
        { lat: 51.55, lon: -0.1 },
      ],
      routeMap: {
        light: "https://example/l.jpg",
        dark: "https://example/d.jpg",
      },
    };

    const fakeDb = {
      collection(name) {
        if (name === "users") {
          return {
            doc: () => ({
              get: async () => ({
                exists: true,
                data: () => ({ hideSharedRouteEnds: true }),
              }),
              collection(sub) {
                if (sub === "privacyZones") {
                  return { get: async () => ({ docs: [] }) };
                }
                if (sub === "runs") {
                  return {
                    doc: () => ({
                      kind: "runRef",
                    }),
                  };
                }
                return {};
              },
            }),
          };
        }
        if (name === "activities") {
          return {
            doc: (id) => ({ kind: "activityRef", id }),
          };
        }
        return {};
      },
      async runTransaction(fn) {
        const tx = {
          async get(ref) {
            if (ref.kind === "runRef") {
              return {
                exists: true,
                data: () => ({
                  sharedActivityId: "post-1",
                  distance: 5000,
                  duration: 1500,
                  avgPace: 300,
                  points: croppedPoints,
                }),
              };
            }
            return { exists: true, data: () => postDoc };
          },
          update(_ref, patch) {
            updates.push(patch);
          },
        };
        return fn(tx);
      },
    };

    const outcome = await syncSharedRunFigures(fakeDb, "u1", "run-1", {
      fieldValue: FieldValue,
      trackChanged: true,
      getBucket: () => ({
        deleteFiles: async ({ prefix }) => {
          deletedPrefixes.push(prefix);
        },
      }),
    });

    expect(outcome).toBe("updated");
    expect(updates).toHaveLength(1);
    expect(updates[0].distance).toBe(5000);
    expect(Array.isArray(updates[0].routePreview)).toBe(true);
    expect(updates[0].routePreview[0].lat).toBeGreaterThan(51.51);
    expect(updates[0].routeMap.isEqual(FieldValue.delete())).toBe(true);
    expect(deletedPrefixes).toEqual(["route-maps/u1/post-1/"]);

    // Withheld post stays withheld (no routePreview added)
    updates.length = 0;
    postDoc.routePreview = [];
    delete postDoc.routeMap;
    postDoc.distance = 8000;
    await syncSharedRunFigures(fakeDb, "u1", "run-1", {
      fieldValue: FieldValue,
      trackChanged: true,
    });
    expect(updates[0].routePreview).toBeUndefined();
  });

  it("refreshSharedRunRoutesForPrivacy trims existing shared posts when a new privacy zone is drawn and leaves withheld posts untouched", async () => {
    const {
      refreshSharedRunRoutesForPrivacy,
    } = require("../lib/runCorrections");
    const {
      memoryFirestore,
      fieldDelete,
    } = require("./helpers/memoryFirestore.cjs");
    const db = memoryFirestore({
      "users/u1": { hideSharedRouteEnds: false },
      "users/u1/privacyZones/home": {
        lat: 51.5,
        lon: -0.1,
        radiusMeters: 400,
      },
      "users/u1/runs/run-shared": {
        sharedActivityId: "post-shared",
        points: makePoints(40, 51.5),
      },
      "users/u1/runs/run-withheld": {
        sharedActivityId: "post-withheld",
        points: makePoints(40, 51.5),
      },
      "activities/post-shared": {
        authorId: "u1",
        type: "run",
        routePreview: [
          { lat: 51.5, lon: -0.1 },
          { lat: 51.5195, lon: -0.1 },
        ],
        routeMap: {
          light: "https://example/l.jpg",
          dark: "https://example/d.jpg",
        },
      },
      "activities/post-withheld": {
        authorId: "u1",
        type: "run",
        routePreview: [],
      },
    });
    const deletedPrefixes = [];

    const count = await refreshSharedRunRoutesForPrivacy(db, "u1", {
      fieldValue: { delete: fieldDelete },
      getBucket: () => ({
        deleteFiles: async ({ prefix }) => {
          deletedPrefixes.push(prefix);
        },
      }),
    });

    expect(count).toBe(1);
    const updatedPost = db.data.get("activities/post-shared");
    expect(updatedPost.routePreview.length).toBeGreaterThan(1);
    expect(updatedPost.routePreview.every((p) => p.lat > 51.503)).toBe(true);
    expect(updatedPost.routeMap).toBeUndefined();
    expect(deletedPrefixes).toEqual(["route-maps/u1/post-shared/"]);
    expect(db.data.get("activities/post-withheld").routePreview).toEqual([]);
  });
});
