// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFirestore } from "@/test/firestoreHarness";

const signedIn = vi.hoisted(() => ({
  currentUser: { uid: "u1" } as { uid: string } | null,
}));
vi.mock("firebase/firestore");
vi.mock("@/lib/firebase", () => ({ db: {}, auth: signedIn }));

import {
  addCrossTrainingSession,
  crossTrainingLoadAU,
  deleteCrossTrainingSession,
  estimateCrossTrainingCalories,
  readCrossTrainingSessions,
  summarizeCrossTrainingRange,
} from "../crossTraining";
import { computeHybridTrainingLoad } from "../hybridTrainingLoad";

describe("crossTraining", () => {
  beforeEach(() => {
    resetFirestore();
    window.localStorage.clear();
    signedIn.currentUser = { uid: "u1" };
  });

  it("computes physiology-scaled aerobic AU and MET calories across sports", () => {
    const easyBike = crossTrainingLoadAU({
      sport: "bike",
      durationMin: 45,
      effort: "easy",
    });
    const hardRow = crossTrainingLoadAU({
      sport: "row",
      durationMin: 45,
      effort: "hard",
    });

    expect(easyBike).toBeCloseTo(28.4, 1);
    expect(hardRow).toBeGreaterThan(easyBike * 1.8);
    expect(
      estimateCrossTrainingCalories(
        { sport: "swim", durationMin: 40, effort: "moderate" },
        75
      )
    ).toBeGreaterThan(350);
  });

  it("stores, summarises, deletes, and uid-isolates cross-training sessions", () => {
    const bike = addCrossTrainingSession("u1", {
      date: "2026-12-08",
      sport: "bike",
      durationMin: 45,
      effort: "easy",
      distanceM: 22000,
    });
    const swim = addCrossTrainingSession("u1", {
      date: "2026-12-07",
      sport: "swim",
      durationMin: 30,
      effort: "moderate",
      distanceM: 1500,
    });
    expect(bike).not.toBeNull();
    expect(swim).not.toBeNull();

    expect(readCrossTrainingSessions("u1")).toHaveLength(2);
    expect(readCrossTrainingSessions("u2")).toHaveLength(0);

    const summary = summarizeCrossTrainingRange(
      readCrossTrainingSessions("u1"),
      "2026-12-07",
      "2026-12-13",
      72
    );
    expect(summary.sessionCount).toBe(2);
    expect(summary.totalMinutes).toBe(75);
    expect(summary.totalLoadAU).toBeGreaterThan(50);

    deleteCrossTrainingSession("u1", bike!.id);
    expect(readCrossTrainingSessions("u1")).toHaveLength(1);
  });

  it("feeds cross-training aerobic load into the hybrid Fitness/Fatigue PMC", () => {
    const dates = [
      "2026-11-20",
      "2026-11-23",
      "2026-11-27",
      "2026-11-30",
      "2026-12-03",
      "2026-12-06",
      "2026-12-08",
    ];
    const sessions = dates.map((date) => ({
      date,
      sport: "bike" as const,
      durationMin: 60,
      effort: "moderate" as const,
    }));

    const withoutXt = computeHybridTrainingLoad({
      workouts: [],
      runs: [],
      todayKey: "2026-12-08",
    });
    const withXt = computeHybridTrainingLoad({
      workouts: [],
      runs: [],
      crossTraining: sessions,
      todayKey: "2026-12-08",
    });

    expect(withoutXt.status).toBe("insufficient");
    expect(withXt.status).not.toBe("insufficient");
    expect(withXt.hasRun).toBe(true);
    expect(withXt.fitness).toBeGreaterThan(0);
    expect(withXt.fatigue).toBeGreaterThan(0);
  });
});
