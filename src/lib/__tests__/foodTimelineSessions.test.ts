import { describe, it, expect } from "vitest";
import { Timestamp } from "firebase/firestore";
import {
  runToTimelineSession,
  sessionFuelCue,
  sessionsForFoodDate,
  workoutToTimelineSession,
  type TrainingTimelineSession,
} from "../foodTimelineSessions";
import type { Workout } from "../savedWorkouts";
import type { SavedRun } from "../savedRuns";

describe("foodTimelineSessions", () => {
  it("projects workouts and runs into chronological timeline sessions for the selected date", () => {
    const workout: Workout = {
      id: "w1",
      date: "2026-12-08",
      exercises: [
        {
          exerciseId: "bench-press",
          exerciseName: "Bench Press",
          category: "chest",
          sets: [],
          caloriesBurned: 120,
        },
        {
          exerciseId: "pull-up",
          exerciseName: "Pull-Up",
          category: "back",
          sets: [],
          caloriesBurned: 90,
        },
      ],
      totalCalories: 310,
      durationMinutes: 48,
      notes: "",
      createdAt: Timestamp.fromDate(new Date(2026, 11, 8, 8, 30)),
    };

    const run = {
      id: "r1",
      day: "2026-12-08",
      activityType: "tempo",
      distance: 8200,
      duration: 2400,
      calories: 520,
      completedAt: new Date(2026, 11, 8, 17, 45),
    } as SavedRun;

    const otherDayRun = {
      id: "r2",
      day: "2026-12-07",
      activityType: "easy",
      distance: 5000,
      duration: 1600,
      calories: 320,
      completedAt: new Date(2026, 11, 7, 17, 0),
    } as SavedRun;

    const liftSession = workoutToTimelineSession(workout);
    const runSession = runToTimelineSession(run);
    const prevRunSession = runToTimelineSession(otherDayRun);

    expect(liftSession).toMatchObject({
      id: "w1",
      kind: "lift",
      title: "Lift · Bench Press",
      calories: 310,
      durationMinutes: 48,
      exerciseCount: 2,
    });
    expect(runSession).toMatchObject({
      id: "r1",
      kind: "run",
      title: "Tempo run",
      calories: 520,
      durationMinutes: 40,
      distanceM: 8200,
    });

    // The run's own page's title: a free run read "Freerun run" here.
    expect(
      runToTimelineSession({ ...run, activityType: "freerun" }).title
    ).toBe("Free run");

    const todayOnly = sessionsForFoodDate(
      [liftSession, runSession, prevRunSession],
      "2026-12-08"
    );
    expect(todayOnly.map((s) => s.id)).toEqual(["r1", "w1"]);
  });

  it("derives calm post-session fuelling cues without nagging on past days", () => {
    const liftMs = new Date(2026, 11, 8, 9, 0).getTime();
    const lift: TrainingTimelineSession = {
      id: "w1",
      kind: "lift",
      date: "2026-12-08",
      title: "Lift · Squat",
      loggedAtMs: liftMs,
      calories: 300,
    };
    const run: TrainingTimelineSession = {
      id: "r1",
      kind: "run",
      date: "2026-12-08",
      title: "Easy run",
      loggedAtMs: liftMs,
      calories: 450,
    };

    // Today with no post-session meal yet
    expect(sessionFuelCue(lift, [], true)).toBe("Post-lift · aim for protein");
    expect(sessionFuelCue(run, [], true)).toBe(
      "Post-run · top up carbs & fluids"
    );

    // Past day with no matching meal stays silent
    expect(sessionFuelCue(lift, [], false)).toBeNull();

    // Post-session protein shake logged 45 min after the lift
    const shake = {
      createdAt: new Date(liftMs + 45 * 60 * 1000),
      totalProtein: 32,
      totalCarbs: 18,
    };
    expect(sessionFuelCue(lift, [shake], true)).toBe("Refuelled after");

    // Pre-session breakfast does NOT count as post-session refuel
    const breakfast = {
      createdAt: new Date(liftMs - 60 * 60 * 1000),
      totalProtein: 30,
      totalCarbs: 50,
    };
    expect(sessionFuelCue(lift, [breakfast], true)).toBe(
      "Post-lift · aim for protein"
    );
  });
});
