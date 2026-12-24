import { describe, it, expect } from "vitest";
import {
  buildSessionMuscleMap,
  sessionMuscleTargets,
  sessionMusclesInWeek,
  sessionWeekState,
  type SessionMuscleExerciseInput,
} from "../sessionMuscleMap";
import { volumeTargetsFor } from "@/features/program/volumeTargets";
import { judgementLandmark } from "@/features/program/volumeModel";
import { workoutExerciseComparisons } from "../workoutBests";
import type { Workout } from "../savedWorkouts";
import type { UserProfile } from "../auth";

const working = (n: number, reps = 8) =>
  Array.from({ length: n }, () => ({ reps, type: "working" }));

const RDL: SessionMuscleExerciseInput = {
  exerciseId: "romanian-deadlift",
  exerciseName: "Romanian Deadlift",
  sets: [{ reps: 10, type: "warmup" }, ...working(4)],
};
const PULLDOWN: SessionMuscleExerciseInput = {
  exerciseId: "lat-pulldown",
  exerciseName: "Lat Pulldown",
  sets: working(3, 10),
};

describe("buildSessionMuscleMap", () => {
  it("splits the session into main work and helping on the plan's muscles", () => {
    const { rows } = buildSessionMuscleMap([RDL, PULLDOWN]);
    const by = new Map(rows.map((r) => [r.muscle, r]));

    // A Romanian deadlift is hamstrings' main work; glutes and the lower
    // back help. It no longer lights all of the legs.
    expect(by.get("Hamstrings")).toEqual({
      muscle: "Hamstrings",
      main: 4,
      helping: 0,
    });
    expect(by.get("Glutes")).toMatchObject({ main: 0, helping: 4 });
    expect(by.get("LowerBack")).toMatchObject({ main: 0, helping: 4 });
    expect(by.get("Lats")).toMatchObject({ main: 3, helping: 0 });
    expect(by.get("Biceps")).toMatchObject({ main: 0, helping: 3 });
    expect(by.has("Quads")).toBe(false);
    expect(by.has("Calves")).toBe(false);

    // Main work first, most sets first.
    expect(rows.slice(0, 2).map((r) => r.muscle)).toEqual([
      "Hamstrings",
      "Lats",
    ]);
    expect(rows.slice(2).every((r) => r.main === 0)).toBe(true);
  });

  it("leaves out warm-ups, sets with no reps and exercises it does not know", () => {
    const { rows } = buildSessionMuscleMap([
      {
        exerciseId: "bench-press",
        exerciseName: "Barbell Bench Press",
        sets: [
          { reps: 10, type: "warmup" },
          { reps: 0, type: "working" },
          { reps: 6, type: "working" },
        ],
      },
      { exerciseName: "Something I made up", sets: working(5) },
    ]);
    expect(rows.find((r) => r.muscle === "Chest")).toMatchObject({
      main: 1,
    });
    expect(rows.reduce((n, r) => n + r.main, 0)).toBe(1);
  });

  it("has no rows for a session the model does not recognise", () => {
    expect(
      buildSessionMuscleMap([
        { exerciseName: "Something I made up", sets: working(5) },
        { exerciseId: "bench-press", exerciseName: "Bench", sets: [] },
      ]).rows
    ).toEqual([]);
  });
});

describe("sessionMusclesInWeek", () => {
  const model = buildSessionMuscleMap([RDL]);
  const targets = new Map([
    ["Hamstrings", { mv: 4, low: 10, high: 20 }],
    ["Glutes", { mv: 0, low: 4, high: 12 }],
    ["LowerBack", { mv: 0, low: 2, high: 3 }],
  ] as const);

  it("adds the week's other sessions to this one, never counting it twice", () => {
    const rows = sessionMusclesInWeek({
      model,
      week: [
        { id: "this", exercises: [RDL] },
        { id: "monday", exercises: [RDL] },
      ],
      sessionId: "this",
      targets,
      weekEnded: false,
    });
    const hamstrings = rows.find((r) => r.muscle === "Hamstrings");
    expect(hamstrings).toMatchObject({ main: 4, weekSets: 8 });
    // Under the floor while the week is going: a number to aim for, not short.
    expect(hamstrings?.verdict).toEqual({
      status: "low",
      short: 2,
      text: "aim for 10",
    });
    expect(rows.find((r) => r.muscle === "Glutes")?.verdict.text).toBe(
      "on target"
    );
    expect(rows.find((r) => r.muscle === "LowerBack")?.verdict.text).toMatch(
      /^over \d+$/
    );
  });

  it("calls a muscle short only once the week has ended", () => {
    const rows = sessionMusclesInWeek({
      model,
      week: [],
      targets,
      weekEnded: true,
    });
    expect(rows.find((r) => r.muscle === "Hamstrings")?.verdict.text).toBe(
      "6 short"
    );
  });

  it("leaves out a muscle with no range", () => {
    const rows = sessionMusclesInWeek({
      model,
      week: [],
      targets: new Map([["Hamstrings", { mv: 4, low: 10, high: 20 }]]),
      weekEnded: false,
    });
    expect(rows.map((r) => r.muscle)).toEqual(["Hamstrings"]);
  });
});

describe("sessionMuscleTargets", () => {
  const profile = {
    primaryGoal: "hypertrophy",
    experience: "intermediate",
    weeklyWorkoutsTarget: 4,
  } as Partial<UserProfile>;

  it("judges against the ranges Progress uses", () => {
    expect(sessionMuscleTargets(profile, null)).toEqual(
      volumeTargetsFor(profile as Parameters<typeof volumeTargetsFor>[0], null)
    );
  });

  it("takes the goal's band when there are no lift days to fit it to", () => {
    const targets = sessionMuscleTargets(
      { primaryGoal: "hypertrophy", experience: "beginner" },
      null
    );
    expect(targets.get("Quads")).toEqual(
      judgementLandmark("hypertrophy", "Quads", "beginner")
    );
    expect(targets.size).toBe(14);
    expect(sessionMuscleTargets(null, null).size).toBe(14);
  });
});

describe("sessionWeekState", () => {
  const model = buildSessionMuscleMap([RDL]);
  const base = {
    model,
    profile: { primaryGoal: "hypertrophy" } as Partial<UserProfile>,
    // A Wednesday.
    sessionDay: "2026-12-16",
    sessionId: "this",
  };

  it("holds its place while the week is read, and says the session alone when it cannot be", () => {
    expect(
      sessionWeekState({
        ...base,
        read: { status: "loading" },
        today: "2026-12-16",
      })
    ).toEqual({ status: "loading" });
    expect(
      sessionWeekState({
        ...base,
        read: { status: "failed" },
        today: "2026-12-16",
      })
    ).toEqual({ status: "unavailable" });
  });

  it("is still going on the week's Sunday and has ended on the Monday after", () => {
    const read = { status: "ready" as const, lifts: [], plan: null };
    const sunday = sessionWeekState({ ...base, read, today: "2026-12-20" });
    const monday = sessionWeekState({ ...base, read, today: "2026-12-21" });
    expect(sunday).toMatchObject({ status: "ready", ended: false });
    expect(monday).toMatchObject({ status: "ready", ended: true });
    if (sunday.status !== "ready" || monday.status !== "ready") return;
    const ham = (s: typeof sunday) =>
      s.rows.find((r) => r.muscle === "Hamstrings")?.verdict.text ?? "";
    expect(ham(sunday)).toBe("aim for 12");
    expect(ham(monday)).toMatch(/short$/);
  });
});

describe("workoutExerciseComparisons", () => {
  const makeWorkout = (
    id: string,
    date: string,
    exercises: Workout["exercises"]
  ): Workout => ({
    id,
    date,
    notes: "",
    createdAt: null as unknown as Workout["createdAt"],
    durationMinutes: 45,
    totalCalories: 250,
    exercises,
  });

  it("compares each lift against the most recent earlier workout and ignores later ones", () => {
    const earlier = makeWorkout("w1", "2026-10-01", [
      {
        exerciseId: "bench-press",
        exerciseName: "Barbell Bench Press",
        category: "horizontal_push",
        caloriesBurned: 0,
        sets: [{ setNumber: 1, reps: 6, weightKg: 85, type: "working" }],
      },
    ]);
    const current = makeWorkout("w2", "2026-10-08", [
      {
        exerciseId: "bench-press",
        exerciseName: "Barbell Bench Press",
        category: "horizontal_push",
        caloriesBurned: 0,
        sets: [
          { setNumber: 1, reps: 10, weightKg: 40, type: "warmup" },
          { setNumber: 2, reps: 6, weightKg: 90, type: "working" },
        ],
      },
    ]);
    const future = makeWorkout("w3", "2026-10-15", [
      {
        exerciseId: "bench-press",
        exerciseName: "Barbell Bench Press",
        category: "horizontal_push",
        caloriesBurned: 0,
        sets: [{ setNumber: 1, reps: 6, weightKg: 100, type: "working" }],
      },
    ]);

    const comparisons = workoutExerciseComparisons(current, [
      earlier,
      current,
      future,
    ]);
    const bench = comparisons.get(0);
    expect(bench).toBeDefined();
    expect(bench?.weightDeltaKg).toBe(5);
    expect(bench?.repsDelta).toBe(0);
    expect(bench?.currentPct).toBe(100);
    expect(bench?.previousPct).toBeLessThan(100);
  });
});
