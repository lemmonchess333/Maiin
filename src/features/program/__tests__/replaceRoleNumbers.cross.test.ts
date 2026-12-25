import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { withinRoleNumbers } from "../represcribe";
import { planWeightOf } from "../fullLoad";
import { replacementLoads, standInLoads } from "../standInLoads";
import type { ProgramExercise } from "../programTypes";

/**
 * Train's Replace gives a lift of the same role its numbers in two places:
 * the phone when it can't reach the server, and `replaceExercise` on it. Both
 * hold the floors a slot's own numbers bend to: three sets of a floor
 * deadlift and a lowering-only pull-up (H5), eight reps of easy bodyweight.
 */
const require = createRequire(import.meta.url);
const { applyProgramCommand } =
  require("../../../../functions/lib/programCommands") as {
    applyProgramCommand: (input: unknown) => {
      state: { workouts: { exercises: ProgramExercise[] }[] };
    };
  };

const bench = {
  name: "Bench Press",
  exerciseId: "bench-press",
  instanceId: "inst-bench",
  movementCategory: "horizontal_push",
  weight: 100,
  progressionType: "double",
} as const;

const SLOTS = [
  { sets: 4, baseSets: 4, reps: 5, baseReps: 5 },
  { sets: 4, reps: 9, baseReps: 8, repRangeMax: 12 },
  { sets: 2, baseSets: 3, reps: 6, baseReps: 6, repRangeMax: 10 },
];
const NUMBERS = [
  "sets",
  "baseSets",
  "reps",
  "baseReps",
  "repRangeMax",
  "progressionType",
] as const;

function onTheServer(
  slot: (typeof SLOTS)[number],
  exerciseId: string,
  over: Partial<ProgramExercise> = {},
  loads: object = { replacementWeight: 0 }
): ProgramExercise {
  return applyProgramCommand({
    state: {
      goal: "recomp",
      primaryGoal: "hypertrophy",
      currentPhase: "progression",
      weekNumber: 3,
      splitType: "upper_lower",
      updatedAt: 1000,
      settings: { autoProgression: true, smallPlates: false },
      weekHistory: [],
      workouts: [
        {
          dayName: "Upper",
          dayType: "upper",
          completed: false,
          skipped: false,
          dayRole: "moderate",
          exercises: [{ ...bench, ...slot, ...over }],
        },
      ],
    },
    profile: { experience: "intermediate" },
    command: {
      commandId: "cmd_rolenumbers0123456",
      dayIndex: 0,
      expectedWeekNumber: 3,
      expectedDaySignature: "Upper|inst-bench",
      kind: "replaceExercise",
      oldInstanceId: "inst-bench",
      replacementExerciseId: exerciseId,
      ...loads,
    },
    now: 2_000_000,
  }).state.workouts[0].exercises[0];
}

describe("Replace on the phone and on the server", () => {
  it.each([
    "pull-up-negative",
    "deadlift",
    "push-ups",
    "pull-ups",
    "incline-db-press",
  ])("gives %s in a lift of its role the same numbers", (exerciseId) => {
    for (const slot of SLOTS) {
      const server = onTheServer(slot, exerciseId);
      const phone = withinRoleNumbers({
        ...bench,
        ...slot,
        exerciseId,
        weight: 0,
      } as unknown as ProgramExercise);
      for (const key of NUMBERS) expect(server[key], key).toBe(phone[key]);
    }
  });

  it("gives a lift put in a lighter slot the plan's weight behind it", () => {
    const squat = {
      exerciseId: "squat",
      movementCategory: "knee_dominant",
    } as const;
    const resting = {
      exerciseId: "squat",
      from: 100,
      unit: "kg",
      target: 5,
      shown: true,
      rested: "race",
    } as const;
    const to = {
      exerciseId: "front-squat",
      reps: 5,
      movementCategory: "knee_dominant",
    } as const;
    for (const over of [
      // The five days after a marathon, the week after, and a plain week.
      { ...squat, weight: 50, preDeloadWeight: 100 },
      { ...squat, weight: 90, lowered: resting },
      // Down from two misses already when the race came.
      { ...squat, weight: 80, lowered: { ...resting, atRace: 90 } },
      { ...squat, weight: 100 },
    ]) {
      const loads = standInLoads(over, to, 80, false, "kg");
      const server = onTheServer(
        SLOTS[0],
        "front-squat",
        over,
        replacementLoads(loads)
      );
      expect(server.weight).toBe(loads.weight);
      expect(server.preDeloadWeight).toBe(loads.preDeloadWeight);
      expect(server.lowered).toEqual(loads.lowered);
      if (over.weight === 80) expect(server.lowered?.atRace).toBe(72);
      expect(planWeightOf(server)).toBe(80);
    }
  });

  it("asks for three sets of 4 to 8 lowering-only pull-ups at most", () => {
    for (const slot of SLOTS)
      expect(onTheServer(slot, "pull-up-negative")).toMatchObject({
        sets: Math.min(slot.sets, 3),
        reps: 4,
        repRangeMax: 8,
      });
  });
});
