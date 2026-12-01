/**
 * H22: a training block's focus kept at its end ("keep this focus") is
 * still the focus after the next Lift plan save.
 *
 * A Lift plan save builds from the profile's standing focus
 * (`savedLiftPlan` reads `profile.primaryGoal`), and `buildPlan` writes it
 * onto the plan once no block is carried. `endTrainingBlockKeepingFocus`
 * ended the block on the plan alone, so the profile kept the focus from
 * before the block, and the next save, even one that only changed the kit,
 * wrote that back with no dialog. Nutrition's lift phase, read from the
 * plan's focus (`trainingSignals`), went back with it.
 *
 * Run end to end: the server's reducer ends the block and hands back its
 * profile half, which the transaction writes (`PROFILE_EFFECT_KEYS`), and
 * the client builds the save from the profile that leaves.
 */
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { UserProfile } from "@/lib/auth";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { liftPlanInput, savedLiftPlan } from "../liftPlanInput";
import type { ProgramState } from "../programTypes";

const require = createRequire(import.meta.url);
const server = require("../../../../functions/lib/programCommands") as {
  applyProgramCommand: (args: {
    state: unknown;
    profile: unknown;
    command: unknown;
    now: number;
  }) => {
    state: ProgramState;
    effects: { profile?: Partial<UserProfile> };
  };
};
const transaction = require("../../../../functions/lib/programCommandTransaction.js");

const day = "2026-04-15"; // a Wednesday

/** A lifter on hypertrophy, eight weeks into a strength block. */
function inABlock() {
  const input: PlanBuilderInput = {
    primaryGoal: "hypertrophy",
    nutritionPhase: "recomp",
    experience: "intermediate",
    liftDays: 3,
    preferredSplit: "full_body",
    runMode: "freeform",
    weeklyRunDays: 0,
    equipment: "full_gym",
    injuries: [],
    bodyweightKg: 80,
    sex: "male",
    currentDate: "2026-02-18",
  };
  const made = buildPlan(input);
  const programState: ProgramState = {
    ...made.programState,
    primaryGoal: "strength",
    trainingBlock: {
      id: "2026-02-18-1",
      owned: true,
      focus: "strength",
      pace: "full",
      durationWeeks: 8,
      startDate: "2026-02-18",
      goalBefore: "hypertrophy",
      weeklyLiftTarget: 3,
      anchorExerciseIds: [],
      why: "",
      createdAt: 1,
      schemaVersion: 1,
    },
  };
  const profile = {
    uid: "u",
    weightKg: 80,
    sex: "male",
    ...made.profileUpdates,
  } as unknown as UserProfile;
  expect(profile.primaryGoal).toBe("hypertrophy");
  return { programState, profile };
}

/** A Lift plan save that changes the kit and nothing else. */
function kitOnlySave(profile: UserProfile, programState: ProgramState) {
  const saved = savedLiftPlan(profile);
  return buildPlan({
    ...liftPlanInput({
      profile,
      programState,
      saved,
      draft: { ...saved, equipment: "home_gym" },
      recentLayoff: "none",
      recentRuns: null,
    }),
    currentDate: day,
  });
}

describe("keeping a block's focus, then a Lift plan save (H22)", () => {
  it("keeps the block's focus", () => {
    const { programState, profile } = inABlock();
    const { state, effects } = server.applyProgramCommand({
      state: programState,
      profile,
      command: {
        kind: "endTrainingBlockKeepingFocus",
        commandId: "cross-kept-focus-000001",
      },
      now: 1_776_000_000_000,
    });
    expect(state.trainingBlock).toBeUndefined();
    // What the transaction writes onto the profile: the allowed keys of
    // the command's profile half.
    const allowed = Object.fromEntries(
      Object.entries(effects.profile ?? {}).filter(([key]) =>
        transaction.PROFILE_EFFECT_KEYS.includes(key)
      )
    );
    const after = { ...profile, ...allowed } as UserProfile;

    const saved = kitOnlySave(after, state);
    expect(saved.programState.primaryGoal).toBe("strength");
    expect(saved.profileUpdates.primaryGoal).toBe("strength");
  });
});
