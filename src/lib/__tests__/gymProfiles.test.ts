// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BUILT_IN_GYM_PROFILES,
  adaptWorkoutDayForGymProfile,
  addCustomGymProfile,
  getAllGymProfiles,
  matchingGymProfileId,
  readCustomGymProfiles,
  removeCustomGymProfile,
} from "../gymProfiles";
import type {
  ProgramExercise,
  WorkoutDay,
} from "@/features/program/programTypes";

function makeEx(
  overrides: Pick<
    ProgramExercise,
    "exerciseId" | "name" | "movementCategory" | "instanceId"
  >
): ProgramExercise {
  return {
    sets: 3,
    reps: 8,
    weight: 60,
    restSeconds: 120,
    progressionType: "double",
    lastSuccessfulWeight: 60,
    lastAttemptedWeight: 60,
    consecutiveFailures: 0,
    plateauCount: 0,
    performanceHistory: [],
    lastPerformance: null,
    ...overrides,
  };
}

const SAMPLE_COMMERCIAL_DAY: WorkoutDay = {
  dayName: "Upper A",
  dayType: "upper",
  completed: false,
  exercises: [
    makeEx({
      exerciseId: "bench-press",
      name: "Bench Press",
      movementCategory: "horizontal_push",
      instanceId: "slot-1",
    }),
    makeEx({
      exerciseId: "lat-pulldown",
      name: "Lat Pulldown",
      movementCategory: "vertical_pull",
      instanceId: "slot-2",
    }),
    makeEx({
      exerciseId: "seated-row",
      name: "Seated Cable Row",
      movementCategory: "horizontal_pull",
      instanceId: "slot-3",
    }),
  ],
};

describe("gymProfiles", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());

  it("adds, lists, removes, and uid-isolates custom gym profiles", () => {
    addCustomGymProfile("u1", {
      name: "Office gym",
      equipment: "minimal",
      barbellAtHome: false,
      pullUpBar: true,
    });

    const u1Custom = readCustomGymProfiles("u1");
    expect(u1Custom).toHaveLength(1);
    expect(u1Custom[0].name).toBe("Office gym");
    expect(u1Custom[0].summary).toContain("Dumbbells");
    expect(u1Custom[0].summary).toContain("pull-up bar");

    expect(readCustomGymProfiles("u2")).toHaveLength(0);
    expect(getAllGymProfiles("u1").length).toBe(
      BUILT_IN_GYM_PROFILES.length + 1
    );

    removeCustomGymProfile("u1", u1Custom[0].id);
    expect(readCustomGymProfiles("u1")).toHaveLength(0);
  });

  it("matches the user's current default gym profile from equipment settings", () => {
    expect(
      matchingGymProfileId(BUILT_IN_GYM_PROFILES, "full_gym", false, true)
    ).toBe("commercial-gym");
    expect(
      matchingGymProfileId(BUILT_IN_GYM_PROFILES, "home_gym", true, true)
    ).toBe("home-barbell");
    expect(
      matchingGymProfileId(BUILT_IN_GYM_PROFILES, "no_equipment", false, false)
    ).toBe("travel-bodyweight");
  });

  it("non-destructively adapts barbell and cable lifts for travel/bodyweight", () => {
    const travel = BUILT_IN_GYM_PROFILES.find(
      (p) => p.id === "travel-bodyweight"
    )!;
    const beforeSnapshot = JSON.stringify(SAMPLE_COMMERCIAL_DAY);

    const adaptation = adaptWorkoutDayForGymProfile(
      SAMPLE_COMMERCIAL_DAY,
      travel,
      [],
      "intermediate"
    );

    // Original programme day is untouched
    expect(JSON.stringify(SAMPLE_COMMERCIAL_DAY)).toBe(beforeSnapshot);
    expect(adaptation.changedCount).toBeGreaterThan(0);
    expect(adaptation.swaps.length).toBe(adaptation.changedCount);
    expect(
      adaptation.adaptedDay.exercises.some(
        (ex) => ex.exerciseId === "bench-press"
      )
    ).toBe(false);
    // Slot identities preserved for downstream progression
    expect(adaptation.adaptedDay.exercises.map((e) => e.instanceId)).toEqual([
      "slot-1",
      "slot-2",
      "slot-3",
    ]);
  });

  it("keeps every exercise unchanged when training at a commercial gym", () => {
    const commercial = BUILT_IN_GYM_PROFILES.find(
      (p) => p.id === "commercial-gym"
    )!;
    const adaptation = adaptWorkoutDayForGymProfile(
      SAMPLE_COMMERCIAL_DAY,
      commercial
    );

    expect(adaptation.changedCount).toBe(0);
    expect(adaptation.swaps).toEqual([]);
  });

  it("re-prescribes swapped exercises for role floors and seeds weights when goal and loadContext are provided", () => {
    const strengthDay: typeof SAMPLE_COMMERCIAL_DAY = {
      ...SAMPLE_COMMERCIAL_DAY,
      exercises: SAMPLE_COMMERCIAL_DAY.exercises.map((ex, idx) =>
        idx === 0
          ? {
              ...ex,
              sets: 4,
              reps: 5,
              baseReps: 5,
              progressionType: "linear" as const,
            }
          : ex
      ),
    };
    const hotel = BUILT_IN_GYM_PROFILES.find(
      (p) => p.id === "hotel-dumbbells"
    )!;
    const hotelAdapted = adaptWorkoutDayForGymProfile(
      strengthDay,
      hotel,
      [],
      "intermediate",
      {
        primaryGoal: "strength",
        loadContext: {
          bodyweightKg: 80,
          experience: "intermediate",
          sex: "male",
        },
        loadUnit: "kg",
      }
    );
    const dbPress = hotelAdapted.adaptedDay.exercises[0];
    expect(dbPress.exerciseId).not.toBe("bench-press");
    expect(dbPress.reps).toBeGreaterThanOrEqual(6);
    expect(dbPress.weight).toBeGreaterThan(0);

    const travel = BUILT_IN_GYM_PROFILES.find(
      (p) => p.id === "travel-bodyweight"
    )!;
    const travelAdapted = adaptWorkoutDayForGymProfile(
      strengthDay,
      travel,
      [],
      "intermediate",
      { primaryGoal: "strength" }
    );
    expect(travelAdapted.adaptedDay.exercises[0].reps).toBeGreaterThanOrEqual(
      8
    );
  });

  it("recognizes gym-adapted workout drafts as resumable for the active week", async () => {
    const { computeDraftIdentity, draftLayout } =
      await import("@/hooks/useWorkoutDraft");
    const { resumableLift } = await import("@/lib/sessionsInFlight");
    const { sessionDayContext } = await import("@/features/program/sessionDay");

    const travel = BUILT_IN_GYM_PROFILES.find(
      (p) => p.id === "travel-bodyweight"
    )!;
    const { adaptedDay } = adaptWorkoutDayForGymProfile(
      SAMPLE_COMMERCIAL_DAY,
      travel
    );
    const identity = computeDraftIdentity({
      scope: `gym:${travel.id}`,
      epoch: 3,
      dayIndex: 0,
      dayName: adaptedDay.dayName,
      layout: draftLayout(adaptedDay.exercises),
    });

    const draft = {
      dayIndex: 0,
      dayName: "Upper A",
      identity,
      completionId: "c1",
      completionCommandId: "c1",
      setLogs: [
        [{ type: "working" as const, weight: 0, reps: 12, completed: true }],
      ],
      exerciseNotes: {},
      elapsedSeconds: 420,
      currentExIndex: 0,
      savedAt: Date.now(),
    };

    const resumable = resumableLift(
      [draft],
      { weekNumber: 3, workouts: [SAMPLE_COMMERCIAL_DAY] },
      sessionDayContext(null, null)
    );
    expect(resumable).toEqual({
      dayIndex: 0,
      variant: "full",
      gymProfileId: "travel-bodyweight",
      sets: 1,
      totalSets: 1,
      elapsedSeconds: 420,
    });

    // Stale week draft is ignored
    expect(
      resumableLift(
        [draft],
        { weekNumber: 4, workouts: [SAMPLE_COMMERCIAL_DAY] },
        sessionDayContext(null, null)
      )
    ).toBeNull();
  });
});
