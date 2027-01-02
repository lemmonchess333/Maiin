// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase/firestore";
import {
  flushSnapshots,
  resetFirestore,
  seedFirestore,
  setSnapshotMetadata,
} from "@/test/firestoreHarness";
import { writeFeel } from "@/lib/readinessFeel";
import type { LighterThan } from "@/features/program/fullLoad";
import {
  isScheduledHardRun,
  savedWorkoutLoadsLegs,
  useTodayReadiness,
} from "../useTodayReadiness";

vi.mock("firebase/firestore");
const owner = vi.hoisted(() => ({ currentUser: { uid: "athlete-1" } }));
vi.mock("@/lib/firebase", () => ({ db: {}, auth: owner }));
vi.mock("@/lib/auth", () => ({
  useUid: () => owner.currentUser.uid,
}));

const YESTERDAY = "2026-09-12";
const TODAY_NOON = new Date(2026, 8, 13, 12, 0, 0);

beforeEach(() => {
  localStorage.clear();
  resetFirestore();
  owner.currentUser = { uid: "athlete-1" };
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(TODAY_NOON);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("savedWorkoutLoadsLegs", () => {
  it("detects knee- and hip-dominant working sets", () => {
    expect(
      savedWorkoutLoadsLegs({
        exercises: [
          {
            exerciseId: "barbell-squat",
            exerciseName: "Barbell Back Squat",
            category: "Legs",
            caloriesBurned: 120,
            sets: [{ setNumber: 1, reps: 5, weightKg: 100, type: "working" }],
          },
        ],
      })
    ).toBe(true);
  });

  it("ignores upper-body-only workouts and warmup-only leg entries", () => {
    expect(
      savedWorkoutLoadsLegs({
        exercises: [
          {
            exerciseId: "bench-press",
            exerciseName: "Barbell Bench Press",
            category: "Chest",
            caloriesBurned: 90,
            sets: [{ setNumber: 1, reps: 8, weightKg: 80, type: "working" }],
          },
        ],
      })
    ).toBe(false);

    expect(
      savedWorkoutLoadsLegs({
        exercises: [
          {
            exerciseId: "barbell-squat",
            exerciseName: "Barbell Back Squat",
            category: "Legs",
            caloriesBurned: 10,
            sets: [{ setNumber: 1, reps: 5, weightKg: 40, type: "warmup" }],
          },
        ],
      })
    ).toBe(false);
  });

  it("ignores leg lifts the plan had at about half weight, and no others", () => {
    const loads = (weightKg: number, lighterThan?: LighterThan) =>
      savedWorkoutLoadsLegs({
        exercises: [
          {
            exerciseId: "barbell-squat",
            exerciseName: "Barbell Back Squat",
            category: "Legs",
            caloriesBurned: 120,
            sets: [{ setNumber: 1, reps: 8, weightKg, type: "working" }],
            lighterThan,
          },
        ],
      });
    const own = { weightKg: 100, reps: 8 };
    expect(loads(50, own)).toBe(false);
    // Lifted heavier than asked, a lighter week's 90%, or the way back up.
    expect(loads(80, own)).toBe(true);
    expect(loads(90, own)).toBe(true);
    expect(loads(50, { ...own, climbing: true })).toBe(true);
    expect(loads(50, { ...own, easier: true })).toBe(true);
  });
});

describe("isScheduledHardRun", () => {
  it("classifies tempo, intervals, long, and race as hard and easy as not hard", () => {
    expect(isScheduledHardRun({ type: "tempo" })).toBe(true);
    expect(isScheduledHardRun({ type: "intervals" })).toBe(true);
    expect(isScheduledHardRun({ type: "long" })).toBe(true);
    expect(isScheduledHardRun({ type: "race" })).toBe(true);
    expect(isScheduledHardRun({ type: "easy" })).toBe(false);
    expect(isScheduledHardRun(null)).toBe(false);
  });
});

describe("useTodayReadiness — bidirectional leg interference and feel sync", () => {
  it("flags leg day yesterday before today's hard run from caller-supplied workouts", () => {
    const { result } = renderHook(() =>
      useTodayReadiness(undefined, null, {
        todayHardRun: true,
        recentWorkouts: [
          {
            date: YESTERDAY,
            exercises: [
              {
                exerciseId: "romanian-deadlift",
                exerciseName: "Romanian Deadlift",
                category: "Legs",
                caloriesBurned: 100,
                sets: [
                  { setNumber: 1, reps: 8, weightKg: 90, type: "working" },
                ],
              },
            ],
          },
        ],
      })
    );

    expect(result.current.readiness.word).toBe("Steady");
    expect(result.current.readiness.line).toBe(
      "Leg day yesterday, before today’s hard run"
    );
    expect(result.current.readiness.offerEasier).toBe(true);
  });

  it("queries yesterday's workouts from Firestore when todayHardRun is true and recentWorkouts is omitted", async () => {
    seedFirestore({
      "users/athlete-1/workouts/w1": {
        date: YESTERDAY,
        createdAt: Timestamp.fromDate(new Date(2026, 8, 12, 18, 0, 0)),
        totalCalories: 250,
        durationMinutes: 50,
        notes: "Lower",
        exercises: [
          {
            exerciseId: "barbell-squat",
            exerciseName: "Barbell Back Squat",
            category: "Legs",
            caloriesBurned: 120,
            sets: [{ setNumber: 1, reps: 6, weightKg: 100, type: "working" }],
          },
        ],
      },
    });

    const { result } = renderHook(() =>
      useTodayReadiness(undefined, null, { todayHardRun: true })
    );
    await flushSnapshots();

    await waitFor(() => expect(result.current.readiness.word).toBe("Steady"));
    expect(result.current.readiness.line).toBe(
      "Leg day yesterday, before today’s hard run"
    );

    // Combining leg day yesterday with a tired morning answer elevates to Go easy.
    act(() => {
      writeFeel("athlete-1", "2026-09-13", "tired");
    });
    expect(result.current.readiness.word).toBe("Go easy");
    expect(result.current.readiness.reasons.map((r) => r.kind)).toEqual([
      "feel",
      "leg_day_yesterday",
    ]);
  });

  it("says yesterday's hard run once the server confirms it, as Train does", async () => {
    seedFirestore({
      "users/athlete-1/runs/r1": {
        date: YESTERDAY,
        completedAt: Timestamp.fromDate(new Date(2026, 8, 12, 18, 0, 0)),
        distance: 8000,
        duration: 2400,
        activityType: "tempo",
        source: "gps",
      },
    });
    setSnapshotMetadata("users/athlete-1/runs", { fromCache: true });
    const squats = {
      exercises: [{ name: "Barbell Squat", movementCategory: "knee_dominant" }],
    } as unknown as Parameters<typeof useTodayReadiness>[0];

    const { result } = renderHook(() => useTodayReadiness(squats));
    await flushSnapshots();
    expect(result.current.lift?.reasons ?? []).toEqual([]);

    act(() =>
      setSnapshotMetadata("users/athlete-1/runs", { fromCache: false })
    );
    await flushSnapshots();
    expect(result.current.lift?.reasons.map((r) => r.kind)).toEqual([
      "hard_run_yesterday",
    ]);
  });

  it("finds no run a reason to ease leg lifts that are light for one already", async () => {
    seedFirestore({
      "users/athlete-1/runs/r1": {
        date: "2026-09-13",
        completedAt: Timestamp.fromDate(new Date(2026, 8, 13, 9, 0, 0)),
        distance: 16000,
        duration: 5600,
        activityType: "long",
        source: "gps",
      },
    });
    const squats = {
      exercises: [{ name: "Barbell Squat", movementCategory: "knee_dominant" }],
    } as unknown as Parameters<typeof useTodayReadiness>[0];
    const { result } = renderHook(() => [
      useTodayReadiness(squats),
      useTodayReadiness(squats, null, { lightLegs: true }),
    ]);
    await flushSnapshots();
    expect(
      result.current.map((r) => r.lift?.reasons.map((reason) => reason.kind))
    ).toEqual([["hard_run_yesterday"], []]);
  });

  it("stays quiet when yesterday was a leg day but today is an easy run", () => {
    const { result } = renderHook(() =>
      useTodayReadiness(undefined, null, {
        todayHardRun: false,
        recentWorkouts: [
          {
            date: YESTERDAY,
            exercises: [
              {
                exerciseId: "barbell-squat",
                exerciseName: "Barbell Back Squat",
                category: "Legs",
                caloriesBurned: 120,
                sets: [
                  { setNumber: 1, reps: 6, weightKg: 100, type: "working" },
                ],
              },
            ],
          },
        ],
      })
    );

    expect(result.current.readiness.word).toBeNull();
    expect(result.current.readiness.offerEasier).toBe(false);
  });

  it("keeps leg-day-yesterday on run readiness without bleeding onto an upper-body lift on hybrid days", () => {
    const upperDay = {
      exercises: [
        {
          exerciseId: "bench-press",
          name: "Bench Press",
          movementCategory: "horizontal_push" as const,
          sets: 3,
          reps: 8,
          weight: 80,
          restSeconds: 120,
        },
      ],
    } as Parameters<typeof useTodayReadiness>[0];
    const { result } = renderHook(() =>
      useTodayReadiness(upperDay, null, {
        todayHardRun: true,
        recentWorkouts: [
          {
            date: YESTERDAY,
            exercises: [
              {
                exerciseId: "barbell-squat",
                exerciseName: "Barbell Back Squat",
                category: "Legs",
                caloriesBurned: 120,
                sets: [
                  { setNumber: 1, reps: 6, weightKg: 100, type: "working" },
                ],
              },
            ],
          },
        ],
      })
    );

    expect(result.current.run?.word).toBe("Steady");
    expect(result.current.run?.line).toBe(
      "Leg day yesterday, before today’s hard run"
    );
    expect(result.current.lift?.word).toBeNull();
    expect(result.current.lift?.offerEasier).toBe(false);
  });

  it("detects a leg-loading lift completed earlier today before an afternoon hard run", () => {
    const { result } = renderHook(() =>
      useTodayReadiness(undefined, null, {
        todayHardRun: true,
        recentWorkouts: [
          {
            date: "2026-09-13",
            exercises: [
              {
                exerciseId: "barbell-squat",
                exerciseName: "Barbell Back Squat",
                category: "Legs",
                caloriesBurned: 120,
                sets: [
                  { setNumber: 1, reps: 5, weightKg: 100, type: "working" },
                ],
              },
            ],
          },
        ],
      })
    );

    expect(result.current.run?.word).toBe("Steady");
    expect(result.current.run?.line).toBe(
      "Leg day earlier today, before today’s hard run"
    );
  });
});
