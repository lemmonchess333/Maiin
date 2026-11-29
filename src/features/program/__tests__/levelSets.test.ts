/**
 * Moving up a level offers once to update the supporting lifts' sets (Eng1
 * call 6, 28 November 2026; deep dive decision 8). Sets only, never a
 * rebuild: the lifts, their order, reps, weights and history stay, the main
 * lifts keep their sets, and no day ends longer than its session.
 */
import { describe, it, expect } from "vitest";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { levelSetsUpdate, raisedSupportingSets } from "../levelSets";
import { sessionFits, supportingSetsForLevel } from "../sessionFit";
import type { ProgramState } from "../programTypes";

const BASE = {
  primaryGoal: "strength",
  nutritionPhase: "recomp",
  liftDays: 4,
  preferredSplit: "auto",
  runMode: "freeform",
  weeklyRunDays: 0,
  equipment: "full_gym",
  injuries: [] as string[],
  sessionMinutes: 60,
  bodyweightKg: 80,
  currentDate: "2026-11-30",
} as const;

/** A beginner's plan as setup builds it. */
function beginnerPlan(over: Partial<PlanBuilderInput> = {}): ProgramState {
  return buildPlan({
    ...BASE,
    experience: "beginner",
    preserveHistory: false,
    ...over,
  } as PlanBuilderInput).programState;
}

/** The lift plan editor's save of the level, with or without the update. */
function save(
  state: ProgramState,
  update: boolean,
  over: Partial<PlanBuilderInput> = {}
): ProgramState {
  return buildPlan({
    ...BASE,
    experience: "intermediate",
    previousExperience: "beginner",
    previousSessionMinutes: 60,
    preserveHistory: true,
    existingState: state,
    ...(update ? { updateSupportingSets: true } : {}),
    ...over,
  } as PlanBuilderInput).programState;
}

const shape = (s: ProgramState) =>
  s.workouts.map((d) => d.exercises.map((e) => e.instanceId));
const sets = (s: ProgramState, accessory: boolean) =>
  s.workouts.flatMap((d) =>
    d.exercises
      .filter((e) => (e.isAccessory === true) === accessory)
      .map((e) => e.sets)
  );

describe("supportingSetsForLevel", () => {
  it("gives supporting lifts the new level's sets where the day has time", () => {
    const plan = beginnerPlan();
    const up = supportingSetsForLevel(
      plan.workouts,
      "beginner",
      "intermediate",
      60
    );
    expect(up).not.toBeNull();
    expect(up!.raised).toBeGreaterThan(0);
    expect(up!.sets).toBe(3);
    for (const [d, day] of up!.workouts.entries()) {
      // Only supporting lifts move, never past three, and never past the
      // day's main lift.
      const main = day.exercises.find((e) => e.isAccessory !== true)!;
      day.exercises.forEach((ex, e) => {
        const before = plan.workouts[d].exercises[e];
        expect(ex.instanceId).toBe(before.instanceId);
        if (ex.isAccessory !== true) expect(ex.sets).toBe(before.sets);
        else {
          expect(ex.sets).toBeGreaterThanOrEqual(before.sets);
          expect(ex.sets).toBeLessThanOrEqual(Math.max(3, before.sets));
          if (ex.sets > before.sets) {
            expect(ex.sets).toBeLessThanOrEqual(main.sets);
            expect(ex.baseSets).toBe(ex.sets);
          }
        }
      });
      // A day that fitted still fits.
      if (sessionFits(plan.workouts[d].exercises, 60)) {
        expect(sessionFits(day.exercises, 60), day.dayName).toBe(true);
      }
    }
  });

  it("offers nothing moving down, nor to a plan built at the level above", () => {
    const plan = beginnerPlan();
    expect(
      supportingSetsForLevel(plan.workouts, "intermediate", "beginner", 60)
    ).toBeNull();
    // An intermediate's own plan already holds an intermediate's sets,
    // which are an advanced lifter's too.
    const own = beginnerPlan({ experience: "intermediate" });
    expect(
      supportingSetsForLevel(own.workouts, "intermediate", "advanced", 60)
    ).toBeNull();
  });

  it("offers nothing at 30 minutes, where every level's supporting lifts take two", () => {
    const plan = beginnerPlan({ sessionMinutes: 30 });
    expect(
      supportingSetsForLevel(plan.workouts, "beginner", "intermediate", 30)
    ).toBeNull();
  });

  it("gives a day that ran over its length no set", () => {
    const plan = beginnerPlan();
    const long = plan.workouts.map((d) => ({
      ...d,
      exercises: [...d.exercises, ...d.exercises.map((e) => ({ ...e }))],
    }));
    expect(
      supportingSetsForLevel(long, "beginner", "intermediate", 60)
    ).toBeNull();
  });
});

describe("levelSetsUpdate — only where the plan's sets are its own", () => {
  it("offers in an ordinary week", () => {
    expect(
      levelSetsUpdate(beginnerPlan(), "beginner", "intermediate")
    ).not.toBeNull();
  });

  it("offers nothing in a lighter week, a race week or a first week back", () => {
    const plan = beginnerPlan();
    for (const week of [
      { currentPhase: "deload" as const },
      { raceWeek: "taper" as const },
      { easingBack: { weeksLeft: 2 } },
    ]) {
      expect(
        levelSetsUpdate({ ...plan, ...week }, "beginner", "intermediate"),
        JSON.stringify(week)
      ).toBeNull();
    }
  });

  it("offers nothing to a plan fitted to no length", () => {
    const plan = { ...beginnerPlan(), sessionMinutes: undefined };
    expect(levelSetsUpdate(plan, "beginner", "intermediate")).toBeNull();
  });
});

describe("the save: sets only, never a rebuild", () => {
  it("a yes moves supporting sets up and nothing else; a no moves no set", () => {
    const plan = beginnerPlan();
    const kept = save(plan, false);
    const updated = save(plan, true);
    expect(shape(updated)).toEqual(shape(plan));
    expect(shape(kept)).toEqual(shape(plan));
    expect(sets(kept, true)).toEqual(sets(plan, true));
    expect(sets(updated, false)).toEqual(sets(kept, false));
    const raised = raisedSupportingSets(kept.workouts, updated.workouts, 60);
    expect(raised).not.toBeNull();
    expect(raised!.raised).toBeGreaterThan(0);
  });

  it("does nothing without a level change, whatever the flag says", () => {
    const plan = beginnerPlan();
    const same = buildPlan({
      ...BASE,
      experience: "beginner",
      previousExperience: "beginner",
      previousSessionMinutes: 60,
      preserveHistory: true,
      existingState: plan,
      updateSupportingSets: true,
    } as PlanBuilderInput).programState;
    expect(sets(same, true)).toEqual(sets(plan, true));
  });
});
