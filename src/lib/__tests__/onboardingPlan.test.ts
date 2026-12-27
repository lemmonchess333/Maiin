import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const {
  sanitizeProfileData,
} = require("../../../functions/profileSanitizer.js");
const {
  sanitizeProgramState,
} = require("../../../functions/lib/programStateSanitizer.js");
const {
  validatePlanPayload,
} = require("../../../functions/lib/validatePlanPayload.js");
import {
  buildOnboardingPlan,
  onboardingActivity,
  onboardingFlow,
  resumeStepIn,
  savedPastStep,
} from "../onboardingPlan";
import { ONBOARDING_STEP_IDS, type OnboardingDraft } from "../onboardingDraft";
import { getRaceGoalPlannerState, undatedRaceLine } from "../raceGoalPlanner";
import { rollingGoalForRace } from "@/features/program/rollingPlan";

const draft: OnboardingDraft = {
  step: 7,
  primaryGoal: "hypertrophy",
  daysPerWeek: 4,
  equipment: "full_gym",
  runFrequency: "regular",
  runMode: "freeform",
  weeklyRunDays: 3,
  raceDistance: "10k",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "male",
  heightCm: 175,
  weightKg: 81.5,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};
const today = "2026-09-07";

describe("onboarding preview and commit plan", () => {
  it.each(["regular", "occasional", "none"] as const)(
    "never prescribes freeform runs for %s",
    (runFrequency) => {
      const plan = buildOnboardingPlan(
        { ...draft, runFrequency },
        "recomp",
        today
      );
      expect(plan.profileUpdates.runMode).toBe("freeform");
      expect(plan.profileUpdates.weeklyRunDaysTarget).toBe(0);
      expect(
        plan.weekSchedule.filter(
          (day) => day.type === "run" || day.type === "both"
        )
      ).toHaveLength(0);
      expect(
        plan.weekSchedule.filter((day) => day.type === "lift")
      ).toHaveLength(4);
    }
  );
  it.each(["", "2026-09-01"])(
    "resolves race prep with unusable date %s to free running, with the distance's plan with no race date (Eng1 call 18)",
    (raceTargetDate) => {
      const plan = buildOnboardingPlan(
        { ...draft, runMode: "race_prep", raceTargetDate },
        "recomp",
        today
      );
      expect(plan.profileUpdates.runMode).toBe("freeform");
      expect(plan.profileUpdates).not.toHaveProperty("raceGoal");
      expect(plan.programState.runPlan).toMatchObject({
        mode: "rolling",
        rollingGoal: rollingGoalForRace(draft.raceDistance),
      });
      expect(plan.profileUpdates.weeklyRunsTarget).toBeGreaterThanOrEqual(2);
    }
  );
  it.each([
    ["5k", "build_5k"],
    ["10k", "build_10k"],
    ["half", "build_10k"],
    ["marathon", "build_10k"],
    ["50k", "build_10k"],
  ] as const)(
    "gives a %s with no date the plan %s until a date is set (Eng1 call 18)",
    (raceDistance, goal) => {
      const plan = buildOnboardingPlan(
        { ...draft, runMode: "race_prep", raceDistance, raceTargetDate: "" },
        "recomp",
        today
      );
      expect(plan.programState.runPlan).toMatchObject({
        mode: "rolling",
        rollingGoal: goal,
      });
    }
  );
  it("says what a race with no date gets until there is one", () => {
    expect(undatedRaceLine("5k")).toBe(
      "No date yet? Until you set one, your plan is Build to 5K. Add the date in Run plan when you have it."
    );
    expect(undatedRaceLine("half")).toBe(
      "No date yet? Until you set one, your plan is Build to 10K, a base for the half marathon. Add the date in Run plan when you have it."
    );
    expect(undatedRaceLine("50k")).toBe(
      "No date yet? Until you set one, your plan is Build to 10K, a base for the 50K. Add the date in Run plan when you have it."
    );
  });
  it("plans a race on at least two run days, whatever an older draft held (A7)", () => {
    const plan = buildOnboardingPlan(
      {
        ...draft,
        runFrequency: "new",
        runMode: "race_prep",
        weeklyRunDays: 1,
        raceTargetDate: "2026-12-06",
      },
      "recomp",
      today
    );
    expect(plan.profileUpdates.runMode).toBe("race_prep");
    expect(plan.profileUpdates.weeklyRunDaysTarget).toBe(2);
    expect(
      plan.weekSchedule.filter(
        (day) => day.type === "run" || day.type === "both"
      )
    ).toHaveLength(2);
  });
  it.each([
    "hypertrophy",
    "fat_loss",
    "strength",
    "general",
    "running",
  ] as const)(
    "retains the training goal %s without changing nutrition phase",
    (primaryGoal) => {
      const plan = buildOnboardingPlan(
        { ...draft, primaryGoal },
        "recomp",
        today
      );
      expect(plan.programState.primaryGoal).toBe(primaryGoal);
      expect(plan.programState.goal).toBe("recomp");
      expect(plan.programState.workouts).toHaveLength(4);
    }
  );
  it("shows the same race weekly counts as the existing race planner", () => {
    const raceTargetDate = "2026-12-13";
    const plan = buildOnboardingPlan(
      { ...draft, runMode: "race_prep", raceTargetDate },
      "recomp",
      today
    );
    const preview = getRaceGoalPlannerState({
      distance: "10k",
      targetDate: raceTargetDate,
      currentDate: today,
      liftDays: 4,
      weeklyRunDays: 3,
    });
    expect(plan.profileUpdates.runMode).toBe("race_prep");
    expect(plan.profileUpdates.raceGoal?.targetDate).toBe(raceTargetDate);
    expect(
      plan.weekSchedule.filter(
        (day) => day.type === "run" || day.type === "both"
      )
    ).toHaveLength(preview.recommendedRunDays);
    expect(plan.profileUpdates.weekSchedule).toEqual(plan.weekSchedule);
  });
});

describe("supported running-only plans", () => {
  it.each(["freeform", "race_prep"] as const)(
    "creates %s with zero lifts using the existing builder",
    (runMode) => {
      const plan = buildOnboardingPlan(
        {
          ...draft,
          primaryGoal: "running",
          daysPerWeek: 0,
          runMode,
          raceTargetDate: "2026-12-13",
        },
        "recomp",
        today
      );
      expect(plan.programState.workouts).toEqual([]);
      const profileData = sanitizeProfileData({
        ...plan.profileUpdates,
        daysPerWeek: 0,
      });
      const programState = sanitizeProgramState(plan.programState).value;
      expect(profileData.daysPerWeek).toBe(0);
      expect(profileData.weeklyWorkoutsTarget).toBe(0);
      expect(programState.workouts).toEqual([]);
      expect(
        validatePlanPayload({
          profileData,
          programState,
          weekSchedule: plan.weekSchedule,
        })
      ).toEqual([]);
      expect(
        plan.weekSchedule.some(
          (day) => day.type === "lift" || day.type === "both"
        )
      ).toBe(false);
      expect(plan.profileUpdates.weeklyWorkoutsTarget).toBe(0);
      expect(plan.profileUpdates.weeklyRunDaysTarget).toBe(
        runMode === "freeform" ? 0 : 3
      );
      expect(plan.programState.runDays?.length ?? 0).toBe(
        runMode === "freeform" ? 0 : 3
      );
    }
  );
  /* Run20 (2): setup's week gives the runs a weekend day and the long run
     takes it. Mon, Wed, Fri put a runner-only plan's long run on Monday. */
  it("puts a runner-only race plan's long run on Sunday", () => {
    const plan = buildOnboardingPlan(
      {
        ...draft,
        primaryGoal: "running",
        daysPerWeek: 0,
        runMode: "race_prep",
        raceTargetDate: "2026-12-13",
      },
      "recomp",
      today
    );
    expect(plan.weekSchedule[0].type).toBe("run");
    const long = plan.programState.runDays?.find((rd) => rd.type === "long");
    expect(long?.dayIndex).toBe(0);
  });

  it("derives activity from older drafts without changing their week", () => {
    expect(onboardingActivity(draft)).toBe("both");
    expect(onboardingActivity({ ...draft, runFrequency: "none" })).toBe(
      "lifting"
    );
    expect(onboardingActivity({ ...draft, daysPerWeek: 0 })).toBe("running");
    // DS12 call 2: the sport first (9); Running first asks no lifting
    // goal (0) or lifting week (1).
    expect(onboardingFlow("running")).toEqual([9, 3, 8, 5, 7]);
    expect(onboardingFlow("lifting")).toEqual([9, 0, 1, 2, 8, 4, 5, 7]);
    expect(onboardingFlow("both")).toEqual([9, 0, 1, 3, 2, 8, 4, 5, 7]);
    // A race or an ongoing plan has a screen of its own after the runs.
    expect(onboardingFlow("running", true)).toEqual([9, 3, 10, 8, 5, 7]);
    expect(onboardingFlow("both", true)).toEqual([
      9, 0, 1, 3, 10, 2, 8, 4, 5, 7,
    ]);
    expect(onboardingFlow("lifting", true)).toEqual(onboardingFlow("lifting"));
  });

  it("opens a draft on its step, or the last of this flow before it", () => {
    // A lifting week saved before the sport became Running first.
    expect(resumeStepIn(onboardingFlow("running"), 1)).toBe(9);
    expect(resumeStepIn(onboardingFlow("running"), 2)).toBe(3);
    expect(resumeStepIn(onboardingFlow("lifting"), 3)).toBe(1);
    expect(resumeStepIn(onboardingFlow("both"), 4)).toBe(4);
    // Saved on the race's screen, opened with no race chosen any more.
    expect(resumeStepIn(onboardingFlow("both"), 10)).toBe(3);
  });

  it("places a saved step by where setup reaches it, not by its number", () => {
    // Every older step keeps the order its number gave against About you.
    for (const saved of [0, 1, 2, 3, 4, 5, 6, 7])
      expect(savedPastStep(saved, 5)).toBe(saved > 5);
    // The agreement's number is higher, and it comes first.
    expect(savedPastStep(ONBOARDING_STEP_IDS.indexOf("health"), 5)).toBe(false);
    expect(savedPastStep(5, ONBOARDING_STEP_IDS.indexOf("health"))).toBe(true);
    // The sport's is the highest, and it comes before every step.
    const sport = ONBOARDING_STEP_IDS.indexOf("sport");
    for (const step of [0, 1, 2, 3, 4, 5, 6, 7, 8])
      expect(savedPastStep(sport, step)).toBe(false);
  });

  /* Priv1 call 1: the agreement to store health details comes before the
     first body question, which is the limitations a lifter is asked (4)
     and, for a runner, About you's numbers (5). Setup stays within eight
     screens, nine for a plan with both sports, whose sport and lifting
     goal are each a screen of their own (DESIGN_GUIDE §14n rule 49, owner
     2026-11-30). */
  it.each(["running", "lifting", "both"] as const)(
    "asks a %s plan for the agreement before any body question",
    (activity) => {
      const flow = onboardingFlow(activity);
      const consent = flow.indexOf(ONBOARDING_STEP_IDS.indexOf("health"));
      expect(consent).toBeGreaterThan(-1);
      for (const body of ["injuries", "about"] as const) {
        const at = flow.indexOf(ONBOARDING_STEP_IDS.indexOf(body));
        if (at !== -1) expect(at).toBeGreaterThan(consent);
      }
      expect(flow.length).toBeLessThanOrEqual(activity === "both" ? 9 : 8);
    }
  );
});

/* Lift18: setup's lifting unit follows the body-weight unit picked there,
   except stone, which lifts in kg. The plan's kit and the profile's unit
   are written together, and both reach the server as sent. */
describe("the lifting unit a new plan starts on", () => {
  it.each([
    ["lbs", "lbs"],
    ["kg", "kg"],
    ["st", "kg"],
  ] as const)("weighed in %s, lifts in %s", (weightDisplayUnit, unit) => {
    const plan = buildOnboardingPlan(
      { ...draft, weightDisplayUnit },
      "recomp",
      today
    );
    expect(plan.programState.settings?.loadUnit).toBe(unit);
    const programState = sanitizeProgramState(plan.programState).value;
    expect(programState.settings.loadUnit).toBe(unit);
    expect(
      sanitizeProfileData({ liftingWeightUnit: unit }).liftingWeightUnit
    ).toBe(unit);
  });

  it("starts an lb lifter's loads on the lb kit", () => {
    const plan = buildOnboardingPlan(
      { ...draft, weightDisplayUnit: "lbs" },
      "recomp",
      today
    );
    const loaded = plan.programState.workouts
      .flatMap((day) => day.exercises)
      .filter((exercise) => exercise.weight > 0);
    expect(loaded.length).toBeGreaterThan(0);
    for (const exercise of loaded) {
      const lb = Math.round(exercise.weight * 2.20462 * 1000) / 1000;
      // On a 5 lb step, or the lb dumbbell rack's 3, 8 or 12.
      expect(lb % 5 === 0 || [3, 8, 12].includes(lb)).toBe(true);
    }
  });
});

/* Run9's starter goal from setup: the plan the server accepts, through the
   same sanitizers and validator completeOnboarding runs. */
describe("the 30-minute goal from setup", () => {
  const starterDraft = (
    overrides: Partial<OnboardingDraft> = {}
  ): OnboardingDraft => ({
    ...draft,
    primaryGoal: "running" as const,
    daysPerWeek: 0,
    runFrequency: "new" as const,
    runMode: "starter" as const,
    ...overrides,
  });

  it("begins at the first stage, from today, and passes the server's checks", () => {
    const plan = buildOnboardingPlan(starterDraft(), "recomp", today);
    expect(plan.profileUpdates.runMode).toBe("starter");
    expect(plan.programState.runPlan).toMatchObject({
      mode: "starter",
      stage: 1,
    });
    expect(
      plan.programState.runDays?.every((d) => d.templateId === "run_walk_1")
    ).toBe(true);
    const profileData = sanitizeProfileData({
      ...plan.profileUpdates,
      starterGoal: { startedOn: today },
    });
    expect(profileData.starterGoal).toEqual({ startedOn: today });
    expect(
      validatePlanPayload({
        profileData,
        programState: sanitizeProgramState(plan.programState).value,
        weekSchedule: plan.weekSchedule,
      })
    ).toEqual([]);
  });

  it("plans two or three runs a week, three unless two are asked for", () => {
    for (const [asked, planned] of [
      [7, 3],
      [3, 3],
      [2, 2],
      [1, 2],
    ] as const) {
      const plan = buildOnboardingPlan(
        starterDraft({ weeklyRunDays: asked }),
        "recomp",
        today
      );
      expect(plan.profileUpdates.weeklyRunDaysTarget).toBe(planned);
    }
  });

  it("is free running for someone who does not run", () => {
    const plan = buildOnboardingPlan(
      starterDraft({ runFrequency: "none", daysPerWeek: 3 }),
      "recomp",
      today
    );
    expect(plan.profileUpdates.runMode).toBe("freeform");
  });
});

/* Setup built every plan but a woman's on a man's first weights, "Prefer
   not to say" included (rankings spec, 22 November 2026). With no answer
   the first weights take the midpoint factor (owner, the same day). */
describe("the first weights for each answer to sex", () => {
  const lifts = { ...draft, runFrequency: "none" as const };
  const firstSquat = (gender: OnboardingDraft["gender"]) => {
    const plan = buildOnboardingPlan({ ...lifts, gender }, "recomp", today);
    const squat = plan.programState.workouts
      .flatMap((d) => d.exercises)
      .find((e) => e.exerciseId === "squat");
    expect(squat, "the plan has a squat").toBeTruthy();
    return squat!.weight;
  };

  it("starts Prefer not to say between the man's and the woman's", () => {
    const none = firstSquat("unspecified");
    expect(none).toBeLessThan(firstSquat("male"));
    expect(none).toBeGreaterThan(firstSquat("female"));
  });
});

/* Eng1 call 2: the days that usually suit them, asked at setup. */
describe("the week on the days they pick", () => {
  const race = {
    ...draft,
    runMode: "race_prep" as const,
    raceTargetDate: "2026-12-20",
    daysPerWeek: 3 as const,
    weeklyRunDays: 3,
  };
  const on = (plan: ReturnType<typeof buildOnboardingPlan>) =>
    plan.weekSchedule.filter((d) => d.type !== "rest").map((d) => d.day);

  it("lays every session on the picked days, and the plan's lifts and runs follow", () => {
    // Tue, Thu, Sat, Sun.
    const plan = buildOnboardingPlan(
      { ...race, trainingDays: [2, 4, 6, 0] },
      "recomp",
      today
    );
    expect(on(plan).sort()).toEqual([0, 2, 4, 6]);
    const runDays = (plan.programState.runDays ?? []).filter(
      (r) => r.weekKey === plan.programState.runDays?.[0]?.weekKey
    );
    for (const run of runDays) {
      expect([0, 2, 4, 6]).toContain(new Date(`${run.date}T12:00`).getDay());
    }
    // And it passes the server's checks as any setup's week does.
    expect(
      validatePlanPayload({
        profileData: sanitizeProfileData(plan.profileUpdates),
        programState: sanitizeProgramState(plan.programState).value,
        weekSchedule: plan.weekSchedule,
      })
    ).toEqual([]);
  });

  it("'Lay it out for me' (no days) is the week setup always made", () => {
    const laid = buildOnboardingPlan(race, "recomp", today);
    const empty = buildOnboardingPlan(
      { ...race, trainingDays: [] },
      "recomp",
      today
    );
    expect(empty.weekSchedule).toEqual(laid.weekSchedule);
  });

  it("days that cannot hold the week leave the default one", () => {
    const laid = buildOnboardingPlan(race, "recomp", today);
    const two = buildOnboardingPlan(
      { ...race, trainingDays: [1, 3] },
      "recomp",
      today
    );
    expect(two.weekSchedule).toEqual(laid.weekSchedule);
  });
});
