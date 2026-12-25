/**
 * Fewer lift days, more than once. Three full-body days in the order
 * Deadlift, Posterior, Squat brought down to two gave the deadlift day the
 * Posterior day's Romanian deadlift, and the plan had no deadlift from the
 * floor until the days changed again. The week after a race puts the days in
 * that order by itself (25 December 2026).
 */
import { describe, expect, it } from "vitest";
import {
  buildPlan,
  keepWeekProgress,
  type PlanBuilderInput,
} from "../planBuilder";
import type { ProgramState, WorkoutDay } from "../programTypes";

const input = (over: Partial<PlanBuilderInput>): PlanBuilderInput =>
  ({
    primaryGoal: "general",
    nutritionPhase: "recomp",
    experience: "intermediate",
    liftDays: 3,
    runMode: "freeform",
    weeklyRunDays: 3,
    equipment: "full_gym",
    injuries: [],
    sessionMinutes: 45,
    bodyweightKg: 78,
    currentDate: "2027-03-30",
    ...over,
  }) as PlanBuilderInput;

const week = (liftDays: number, existingState?: ProgramState) =>
  buildPlan(
    input({
      liftDays,
      ...(existingState ? { existingState, preserveHistory: true } : {}),
    })
  ).programState;
const focus = (day: WorkoutDay) => day.dayName.split("— ")[1];
const orders = <T>(list: T[]): T[][] =>
  list.length < 2
    ? [list]
    : list.flatMap((first, i) =>
        orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [
          first,
          ...rest,
        ])
      );

describe("three lift days brought down to two", () => {
  const three = week(3);
  const deadlift = three.workouts
    .flatMap((day) => day.exercises)
    .find((ex) => ex.exerciseId === "deadlift")!;

  it.each(
    orders(three.workouts).map((days) => [days.map(focus).join(", "), days])
  )("keeps the deadlift and the squat from %s", (_, days) => {
    for (const done of [-1, 0, 1, 2]) {
      const two = week(2, {
        ...three,
        workouts: (days as WorkoutDay[]).map((day, i) => ({
          ...day,
          completed: i === done,
          exercises: day.exercises.map((ex) =>
            // One the person has lifted, so its weight is theirs.
            ex.exerciseId === "deadlift"
              ? {
                  ...ex,
                  weight: 97.5,
                  performanceHistory: [
                    {
                      date: "2027-03-22",
                      weight: 97.5,
                      repsCompleted: 5,
                      repsTarget: 5,
                    },
                  ],
                }
              : ex
          ),
        })),
      });
      const leads = Object.fromEntries(
        two.workouts.map((day) => [focus(day), day.exercises[0]])
      );
      expect(leads["Deadlift Focus"].exerciseId).toBe("deadlift");
      expect(leads["Deadlift Focus"].weight).toBe(97.5);
      expect(leads["Deadlift Focus"].instanceId).toBe(deadlift.instanceId);
      expect(leads["Squat Focus"].exerciseId).toBe("squat");
    }
  });
});

describe("a day done, in a week built with other days", () => {
  const done = (state: ProgramState, name: string) =>
    state.workouts.map((day) => ({
      ...day,
      completed: day.dayName.includes(name),
    }));
  const doneIn = (days: WorkoutDay[]) =>
    days.filter((day) => day.completed).map((day) => day.dayName);

  it("is not an upper-body session counted as a leg one", () => {
    const five = week(5);
    const four = week(4);
    for (const name of ["Push", "Pull"]) {
      const kept = keepWeekProgress(done(five, name), four.workouts);
      expect(doneIn(kept)).toHaveLength(1);
      expect(doneIn(kept)[0]).toMatch(/^Upper/);
    }
  });

  it("is the day with the leg lift that was done", () => {
    const three = week(3);
    const four = week(4);
    for (const lift of ["Squat", "Deadlift"]) {
      const kept = keepWeekProgress(
        done(three, `${lift} Focus`),
        four.workouts
      );
      expect(doneIn(kept)).toEqual([`Lower — ${lift} Focus`]);
    }
  });
});
