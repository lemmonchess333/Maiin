/**
 * H22: ending a training block keeping its focus makes that focus the
 * person's own, on the profile as well as the plan.
 *
 * A Lift plan save builds from the profile's standing focus
 * (`savedLiftPlan` reads `profile.primaryGoal`). The command ended the block
 * on the plan alone, so the next save, even one that only changed the kit,
 * wrote the focus from before the block back, with no dialog, and
 * nutrition's lift phase went back with it. This drives the real
 * transaction against the in-memory Firestore: the profile half is written
 * in the same transaction as the block's end.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { memoryFirestore } = require("./helpers/memoryFirestore.cjs");
const {
  runProgramCommandTransaction,
} = require("../lib/programCommandTransaction");

const UID = "u1";
const PROGRAM = `users/${UID}/programState/current`;
const PROFILE = `users/${UID}`;
const NOW = Date.parse("2026-12-01T12:00:00Z");

function planWithBlock() {
  return {
    goal: "recomp",
    currentPhase: "progression",
    weekNumber: 9,
    splitType: "upper_lower",
    updatedAt: 1000,
    settings: { autoProgression: true, smallPlates: false },
    weekHistory: [],
    primaryGoal: "strength",
    workouts: [
      {
        dayName: "Upper",
        dayType: "upper",
        completed: false,
        skipped: false,
        exercises: [
          {
            name: "Bench",
            exerciseId: "bench-press",
            instanceId: "inst-a",
            movementCategory: "horizontal_push",
            sets: 4,
            reps: 5,
            weight: 90,
          },
        ],
      },
    ],
    runDays: [],
    programSchemaVersion: 6,
    trainingBlock: {
      id: "2026-10-05-1",
      owned: true,
      focus: "strength",
      pace: "standard",
      durationWeeks: 8,
      startDate: "2026-10-05",
      goalBefore: "hypertrophy",
      weeklyLiftTarget: 3,
      anchorExerciseIds: [],
      why: "",
      createdAt: 1,
      schemaVersion: 1,
    },
  };
}

describe("ending a block keeping its focus (H22)", () => {
  it("writes the focus onto the profile in the same transaction", async () => {
    const fs = memoryFirestore({
      [PROGRAM]: planWithBlock(),
      [PROFILE]: { primaryGoal: "hypertrophy", experience: "intermediate" },
    });
    await runProgramCommandTransaction({
      firestore: fs,
      uid: UID,
      command: {
        kind: "endTrainingBlockKeepingFocus",
        commandId: "cmd_keepfocus0123456789",
      },
      now: NOW,
    });
    const plan = fs.data.get(PROGRAM);
    expect("trainingBlock" in plan).toBe(false);
    expect(plan.primaryGoal).toBe("strength");
    const profile = fs.data.get(PROFILE);
    expect(profile.primaryGoal).toBe("strength");
    // Nothing else on the profile moves.
    expect(profile.experience).toBe("intermediate");
  });

  it("leaves the profile alone when the block is refused", async () => {
    const { trainingBlock: _none, ...noBlock } = planWithBlock();
    const fs = memoryFirestore({
      [PROGRAM]: noBlock,
      [PROFILE]: { primaryGoal: "hypertrophy" },
    });
    await expect(
      runProgramCommandTransaction({
        firestore: fs,
        uid: UID,
        command: {
          kind: "endTrainingBlockKeepingFocus",
          commandId: "cmd_keepfocus0123456780",
        },
        now: NOW,
      })
    ).rejects.toThrow("There is no active training block.");
    expect(fs.data.get(PROFILE).primaryGoal).toBe("hypertrophy");
  });
});
