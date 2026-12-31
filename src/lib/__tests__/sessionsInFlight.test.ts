import { describe, expect, it } from "vitest";
import { emptyWorkoutDraftIdentity } from "@/features/program/emptyWorkout";
import type { ProgramState } from "@/features/program/programTypes";
import {
  routineDraftIdentity,
  type RoutineLayout,
} from "@/features/program/routineSession";
import {
  programmeDraftIdentity,
  sessionDayContext,
} from "@/features/program/sessionDay";
import type { WorkoutDraft } from "@/hooks/useWorkoutDraft";
import { resumableWorkout, workoutInProgress } from "@/lib/sessionsInFlight";
import { otherUnfinished, unfinishedWorkout } from "@/lib/unfinishedWorkout";

const context = sessionDayContext(null, null);
const plan = {
  weekNumber: 3,
  workouts: ["Upper A", "Lower A"].map((dayName) => ({
    dayName,
    completed: false,
    skipped: false,
    exercises: [
      { exerciseId: "squat", name: "Squat", sets: 3, reps: 8, weight: 60 },
    ],
  })),
} as unknown as ProgramState;
const routine = {
  id: "arms 2",
  name: "Arms",
  exercises: [{ exerciseId: "curl", name: "Curl", setCount: 3 }],
} as unknown as RoutineLayout;
const routines = new Map([[routine.id, routine]]);

const ofDay = (dayIndex: number, weekNumber = 3) =>
  programmeDraftIdentity(
    plan.workouts[dayIndex],
    dayIndex,
    weekNumber,
    "full",
    context
  );

function kept(
  identity: string,
  dayIndex: number,
  savedAt = 1000
): WorkoutDraft {
  return {
    identity,
    dayIndex,
    dayName: "Upper A",
    elapsedSeconds: 600,
    savedAt,
    setLogs: [
      [true, false].map((completed) => ({
        reps: 8,
        weight: 60,
        completed,
        type: "working",
      })),
    ],
    exerciseNotes: {},
    currentExIndex: 0,
    completionId: identity,
    completionCommandId: identity,
    prescription: { dayName: "Upper A", exercises: [] },
  } as unknown as WorkoutDraft;
}
const day = kept(ofDay(1), 1);
const hotel = kept("v1|gym:hotel|e3|d1|Lower A|goblet-squatx3", 1);
const saved = kept(routineDraftIdentity(routine), -1);
const empty = kept(emptyWorkoutDraftIdentity("s-1"), -2);

const resumed = (
  drafts: WorkoutDraft[],
  programState: ProgramState | null | undefined
) => {
  const workout = resumableWorkout(drafts, programState, context, routines);
  return workout && workoutInProgress(workout, (i) => `Day ${i}`);
};

describe("where a kept workout is opened again", () => {
  it.each([
    ["a day of the plan", day, "Day 1", "/program?day=1&resume=1"],
    ["a day in another gym", hotel, "Day 1", "/program?day=1&resume=1"],
    ["a saved routine", saved, "Arms", "/routine/arms%202?resume=1"],
    [
      "an empty workout",
      empty,
      "Workout",
      "/empty-workout?session=s-1&resume=1",
    ],
  ])("is one address for %s, whoever asks", (_, draft, name, to) => {
    expect(resumed([draft], plan)).toMatchObject({ name, resumeTarget: to });
    // The question about another workout, and the lock screen's tap.
    expect(unfinishedWorkout(draft).resumeTarget).toBe(to);
  });
});

describe("resumableWorkout before the plan has been read", () => {
  const older = { ...empty, savedAt: 500 };

  it("answers nothing for a day of the plan, and offers nothing older", () => {
    for (const draft of [day, hotel]) {
      expect(resumed([draft, older], undefined)).toBeNull();
      // No plan at all is an answer: its days are passed over.
      expect(resumed([draft, older], null)?.name).toBe("Workout");
    }
  });

  it("answers at once for a workout the plan has no say in", () => {
    expect(resumed([{ ...saved, savedAt: 2000 }, day], undefined)?.name).toBe(
      "Arms"
    );
  });
});

describe("otherUnfinished", () => {
  it("counts a day of the plan in the week it was started in", () => {
    const other = (drafts: WorkoutDraft[], identity = ofDay(0)) =>
      otherUnfinished("u1", identity, drafts)?.draft ?? null;
    expect(other([day])).toBe(day);
    expect(other([hotel])).toBe(hotel);
    expect(other([day], day.identity)).toBeNull();
    expect(other([kept(ofDay(1, 2), 1)])).toBeNull();
    expect(
      other([kept("v1|gym:hotel|e2|d1|Lower A|goblet-squatx3", 1)])
    ).toBeNull();
    // A routine and an empty workout belong to no week.
    expect(other([saved])).toBe(saved);
    expect(other([day], empty.identity)).toBe(day);
  });
});
