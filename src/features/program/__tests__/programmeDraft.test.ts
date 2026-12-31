import { describe, expect, it } from "vitest";
import { computeDraftIdentity } from "@/hooks/useWorkoutDraft";
import { emptyWorkoutDraftIdentity } from "../emptyWorkout";
import { draftScopeForVariant } from "../expressSession";
import { gymDraftScope, programmeDraftPlace } from "../programmeDraft";
import { routineDraftIdentity, type RoutineLayout } from "../routineSession";

const named = (scope: string, dayName = "Lower B") =>
  computeDraftIdentity({
    scope,
    epoch: 12,
    dayIndex: 3,
    dayName,
    layout: [{ id: "squat", sets: 4 }],
  });

describe("programmeDraftPlace", () => {
  it.each(["full", "express30", "easier_today"] as const)(
    "reads the week and the day of one started %s",
    (variant) => {
      expect(programmeDraftPlace(named(draftScopeForVariant(variant)))).toEqual(
        { weekNumber: 12, dayIndex: 3, dayName: "Lower B", gymProfileId: null }
      );
    }
  );

  it("reads one started in another gym, and which", () => {
    expect(programmeDraftPlace(named(gymDraftScope("hotel")))).toEqual({
      weekNumber: 12,
      dayIndex: 3,
      dayName: "Lower B",
      gymProfileId: "hotel",
    });
  });

  it("has no place for a workout that is no day of the plan", () => {
    const routine = { id: "r1", name: "Arms", exercises: [] };
    for (const identity of [
      routineDraftIdentity(routine as unknown as RoutineLayout),
      emptyWorkoutDraftIdentity("s1"),
      named("programmes"),
      named(gymDraftScope("")),
      "v1|programme",
      "v2|programme|e12|d3|Lower B|squatx4",
      "",
    ])
      expect(programmeDraftPlace(identity), identity).toBeNull();
  });
});
