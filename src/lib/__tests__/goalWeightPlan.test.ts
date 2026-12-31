import { describe, it, expect } from "vitest";
import { offsetFromWeeklyRate, KCAL_PER_KG } from "@/lib/macroConstants";
import {
  directionForTarget,
  fitnessGoalForDirection,
  resolveGoalWeightPlan,
  buildGoalWeightPersistPayload,
  buildMaintenancePayload,
  buildActivityLevelPersistPayload,
  buildKeptGoalPayload,
  goalReachedOffer,
  learnedTargetForGoal,
  MAINTAIN_DEADBAND_KG,
} from "@/lib/goalWeightPlan";

describe("offsetFromWeeklyRate", () => {
  it("converts kg/week → daily kcal offset via 7700/kg, rounded to 10", () => {
    // -0.5 kg/wk × 7700 / 7 = -550
    expect(offsetFromWeeklyRate(-0.5)).toBe(-550);
    // +0.3 kg/wk × 7700 / 7 ≈ 330
    expect(offsetFromWeeklyRate(0.3)).toBe(330);
    expect(offsetFromWeeklyRate(0)).toBe(0);
  });

  it("reproduces the legacy cut/lean-bulk bands within rounding", () => {
    // Legacy cut was -500; the rate that produces it:
    expect(offsetFromWeeklyRate(-500 / (KCAL_PER_KG / 7))).toBeCloseTo(
      -500,
      -1
    );
  });

  it("is sign-symmetric", () => {
    expect(offsetFromWeeklyRate(0.5)).toBe(-offsetFromWeeklyRate(-0.5));
  });
});

describe("directionForTarget — deadband", () => {
  it("below current by > deadband → lose", () => {
    expect(directionForTarget(80, 75)).toBe("lose");
  });
  it("above current by > deadband → gain", () => {
    expect(directionForTarget(70, 76)).toBe("gain");
  });
  it("within deadband → maintain (no flip on a tiny nudge)", () => {
    expect(directionForTarget(80, 80)).toBe("maintain");
    expect(directionForTarget(80, 80 - MAINTAIN_DEADBAND_KG)).toBe("maintain");
    expect(directionForTarget(80, 80 + MAINTAIN_DEADBAND_KG)).toBe("maintain");
  });
});

describe("fitnessGoalForDirection", () => {
  it("maps direction → engine FitnessGoal", () => {
    expect(fitnessGoalForDirection("lose")).toBe("cut");
    expect(fitnessGoalForDirection("gain")).toBe("lean bulk");
    expect(fitnessGoalForDirection("maintain")).toBe("recomp");
  });
});

describe("resolveGoalWeightPlan — target weight owns nutrition", () => {
  it("lose: caller passes positive magnitude, plan applies the deficit", () => {
    const p = resolveGoalWeightPlan({
      currentKg: 85,
      targetKg: 78,
      rateKgPerWeek: 0.5,
    });
    expect(p).toEqual({
      direction: "lose",
      fitnessGoal: "cut",
      dailyOffset: -550,
      effectiveRateKgPerWeek: -0.5,
    });
  });

  it("gain → lean bulk surplus", () => {
    const p = resolveGoalWeightPlan({
      currentKg: 70,
      targetKg: 75,
      rateKgPerWeek: 0.3,
    });
    expect(p.fitnessGoal).toBe("lean bulk");
    expect(p.dailyOffset).toBe(330);
    expect(p.effectiveRateKgPerWeek).toBe(0.3);
  });

  it("maintain forces rate + offset to zero regardless of input rate", () => {
    const p = resolveGoalWeightPlan({
      currentKg: 80,
      targetKg: 80,
      rateKgPerWeek: 0.5,
    });
    expect(p).toEqual({
      direction: "maintain",
      fitnessGoal: "recomp",
      dailyOffset: 0,
      effectiveRateKgPerWeek: 0,
    });
  });

  it("the locked contradiction case: 'build muscle' but target below current → deficit, NOT surplus", () => {
    // primaryGoal would have mapped hypertrophy → lean bulk → +surplus.
    // Target-weight ownership makes it an honest slight deficit instead.
    const p = resolveGoalWeightPlan({
      currentKg: 82,
      targetKg: 77,
      rateKgPerWeek: 0.25,
    });
    expect(p.direction).toBe("lose");
    expect(p.fitnessGoal).toBe("cut");
    expect(p.dailyOffset).toBeLessThan(0);
  });

  it("blocks a deficit when current or target BMI is below 18.5 (legal audit 6.4)", () => {
    // Current BMI ~17.6 (54 kg at 175 cm) aiming lower → clamped to maintenance
    const currentUnder = resolveGoalWeightPlan({
      currentKg: 54,
      targetKg: 50,
      rateKgPerWeek: 0.5,
      heightCm: 175,
    });
    expect(currentUnder).toEqual({
      direction: "maintain",
      fitnessGoal: "recomp",
      dailyOffset: 0,
      effectiveRateKgPerWeek: 0,
      deficitBlockedByBmi: true,
    });

    // Current BMI ~19.6 (60 kg at 175 cm) aiming to target BMI ~17.0 (52 kg) → clamped
    const targetUnder = resolveGoalWeightPlan({
      currentKg: 60,
      targetKg: 52,
      rateKgPerWeek: 0.5,
      heightCm: 175,
    });
    expect(targetUnder).toEqual({
      direction: "maintain",
      fitnessGoal: "recomp",
      dailyOffset: 0,
      effectiveRateKgPerWeek: 0,
      deficitBlockedByBmi: true,
    });

    // Underweight user aiming to GAIN still gets their surplus
    const underweightGain = resolveGoalWeightPlan({
      currentKg: 52,
      targetKg: 60,
      rateKgPerWeek: 0.25,
      heightCm: 175,
    });
    expect(underweightGain.direction).toBe("gain");
    expect(underweightGain.dailyOffset).toBeGreaterThan(0);
    expect(underweightGain.deficitBlockedByBmi).toBeUndefined();

    // Healthy current and target BMI (>= 18.5) keeps the requested deficit
    const healthyLose = resolveGoalWeightPlan({
      currentKg: 70,
      targetKg: 62,
      rateKgPerWeek: 0.5,
      heightCm: 175,
    });
    expect(healthyLose.direction).toBe("lose");
    expect(healthyLose.dailyOffset).toBe(-550);
    expect(healthyLose.deficitBlockedByBmi).toBeUndefined();
  });
});

describe("buildGoalWeightPersistPayload — the ONE persist recipe", () => {
  // Extracted from SettingsNutrition's reactive-save effect so the Home
  // goal-reached prompt cannot drift from what Settings writes.
  const profile = {
    weightKg: 90,
    heightCm: 180,
    age: 30,
    activityLevel: "moderate" as const,
    sex: "male" as const,
    customCalorieTarget: null,
    program: { goal: "cut", currentPhase: "build" },
  };

  it("persists the SIGNED rate and the derived phase", () => {
    const { payload, plan } = buildGoalWeightPersistPayload({
      profile,
      currentKg: 90,
      targetKg: 80,
      rateKgPerWeek: 0.5,
    });
    expect(plan.direction).toBe("lose");
    expect(payload.weeklyRateKg).toBe(-0.5);
    expect(payload.program.goal).toBe("cut");
    // Carried, not re-seeded — the block position survives a goal tweak.
    expect(payload.program.currentPhase).toBe("build");
    expect(payload.goalWeightKg).toBe(80);
  });

  it("stores only what is read: no formula baseline, carbs, fat or start weight", () => {
    // App1 Q21, Q24: the day's carbs and fat are worked out from the
    // calorie target, `tdeeBase` and `program.startWeight` had no reader,
    // and an older profile still carrying a start weight does not pass it on.
    const older = {
      ...profile,
      program: { goal: "cut", startWeight: 92, currentPhase: "build" },
    } as typeof profile;
    const { payload } = buildGoalWeightPersistPayload({
      profile: older,
      currentKg: 90,
      targetKg: 80,
      rateKgPerWeek: 0.5,
    });
    expect(Object.keys(payload).sort()).toEqual([
      "goalWeightKg",
      "program",
      "targetCalories",
      "targetProtein",
      "weeklyRateKg",
    ]);
    expect(payload.program).toEqual({ goal: "cut", currentPhase: "build" });
  });

  it("a manual calorie override survives as targetCalories", () => {
    const { payload, formulaTdee } = buildGoalWeightPersistPayload({
      profile: { ...profile, customCalorieTarget: 2000 },
      currentKg: 90,
      targetKg: 80,
      rateKgPerWeek: 0.5,
    });
    expect(payload.targetCalories).toBe(2000);
    expect(formulaTdee.targetCalories).not.toBe(2000);
  });

  it("maintain forces rate 0 and recomp", () => {
    const { payload, plan } = buildGoalWeightPersistPayload({
      profile,
      currentKg: 80,
      targetKg: 80,
      rateKgPerWeek: 0.5,
    });
    expect(plan.direction).toBe("maintain");
    expect(payload.weeklyRateKg).toBe(0);
    expect(payload.program.goal).toBe("recomp");
  });

  it("seeds program fields only when absent", () => {
    const { payload } = buildGoalWeightPersistPayload({
      profile: { ...profile, program: undefined },
      currentKg: 90,
      targetKg: 80,
      rateKgPerWeek: 0.5,
    });
    expect(payload.program).toEqual({ goal: "cut", currentPhase: "base" });
  });

  it("takes the midpoint BMR with no sex stored, never a man's", () => {
    const at = (sex: "male" | "female" | undefined) =>
      buildGoalWeightPersistPayload({
        profile: { ...profile, sex },
        currentKg: 90,
        targetKg: 80,
        rateKgPerWeek: 0.5,
      });
    const none = at(undefined);
    // 10*90 + 6.25*180 - 5*30 - 78 = 1797
    expect(none.tdee.bmr).toBe(1797);
    expect(none.tdee.bmr).toBe(
      (at("male").tdee.bmr + at("female").tdee.bmr) / 2
    );
    expect(none.payload.targetCalories).toBeLessThan(
      at("male").payload.targetCalories
    );
    expect(none.payload.targetCalories).toBeGreaterThan(
      at("female").payload.targetCalories
    );
  });
});

describe("buildActivityLevelPersistPayload — the activity level offer's save", () => {
  // Whole-app grill Q31: the offer saves through the same recipe
  // Settings → Nutrition does, seeded the way that page seeds it.
  const cutter = {
    weightKg: 90,
    heightCm: 180,
    age: 30,
    activityLevel: "light" as const,
    sex: "male" as const,
    goalWeightKg: 82,
    weeklyRateKg: -0.5,
    customCalorieTarget: null,
    program: { goal: "cut", startWeight: 92, currentPhase: "build" },
  };

  it("is the level plus Settings' payload worked out at that level", () => {
    const { payload, targetCalories, keepsPhase } =
      buildActivityLevelPersistPayload(cutter, "active", "plan");
    const settings = buildGoalWeightPersistPayload({
      profile: { ...cutter, activityLevel: "active" },
      currentKg: 90,
      targetKg: 82,
      rateKgPerWeek: 0.5,
    }).payload;
    expect(payload).toEqual({
      activityLevel: "active",
      activityLevelSource: "plan",
      ...settings,
    });
    expect(targetCalories).toBe(settings.targetCalories);
    expect(keepsPhase).toBe(true);
    // The pace and the phase are the person's, untouched; the retired
    // start weight is not passed on (App1 Q24).
    expect(payload.weeklyRateKg).toBe(-0.5);
    expect(payload.program).toEqual({
      goal: "cut",
      currentPhase: "build",
    });
  });

  it("moves the target with the level", () => {
    const light = buildActivityLevelPersistPayload(cutter, "light", "plan");
    const active = buildActivityLevelPersistPayload(cutter, "active", "plan");
    const sedentary = buildActivityLevelPersistPayload(
      cutter,
      "sedentary",
      "plan"
    );
    expect(active.targetCalories).toBeGreaterThan(light.targetCalories);
    expect(sedentary.targetCalories).toBeLessThan(light.targetCalories);
  });

  it("seeds what Settings seeds when the profile has no goal or rate", () => {
    const { payload } = buildActivityLevelPersistPayload(
      {
        weightKg: 0,
        heightCm: 175,
        activityLevel: "moderate",
      },
      "light",
      "plan"
    );
    // `|| 70`, and the goal at today's weight: maintain.
    expect(payload.goalWeightKg).toBe(70);
    expect(payload.weeklyRateKg).toBe(0);
    expect(payload.program.goal).toBe("recomp");
  });

  it("says when the save would also move the phase", () => {
    // Weight has reached the goal since the last save: re-deriving would
    // switch a cutter to maintenance, which is the goal-reached prompt's
    // question, not this one's.
    const arrived = buildActivityLevelPersistPayload(
      { ...cutter, weightKg: 82.4 },
      "active",
      "plan"
    );
    expect(arrived.keepsPhase).toBe(false);
  });
});

describe("buildKeptGoalPayload — a save that is not a change of goal", () => {
  /** 178 cm, 30, moderately active; set out for 70 kg from above. */
  const cutter = {
    weightKg: 68.8,
    heightCm: 178,
    age: 30,
    activityLevel: "moderate" as const,
    sex: "male" as const,
    goalWeightKg: 70,
    weeklyRateKg: -0.5,
    program: { goal: "cut", currentPhase: "build" },
  };

  it("is maintenance, not a surplus, 1.2 kg past a loss", () => {
    const { payload, plan } = buildKeptGoalPayload(cutter);
    // 550 kcal more, on a lean bulk, before.
    expect(payload).toMatchObject({
      targetCalories: 2567,
      weeklyRateKg: 0,
      goalWeightKg: 68.8,
      program: { goal: "recomp", currentPhase: "build" },
    });
    expect(plan.direction).toBe("maintain");
    expect(payload).toEqual(buildMaintenancePayload(cutter));
  });

  it("is maintenance, not a deficit, 1.3 kg past a gain", () => {
    const gainer = {
      ...cutter,
      weightKg: 81.3,
      goalWeightKg: 80,
      weeklyRateKg: 0.5,
      program: { goal: "lean bulk" },
    };
    expect(buildKeptGoalPayload(gainer).payload).toEqual(
      buildMaintenancePayload(gainer)
    );
  });

  it("is the same plan at today's weight on the way there", () => {
    const { payload } = buildKeptGoalPayload({ ...cutter, weightKg: 75 });
    expect(payload).toMatchObject({
      goalWeightKg: 70,
      weeklyRateKg: -0.5,
      program: { goal: "cut" },
    });
  });

  it("carries the activity level offer's save too", () => {
    const { payload, keepsPhase } = buildActivityLevelPersistPayload(
      cutter,
      "light",
      "plan"
    );
    expect(payload.program.goal).toBe("recomp");
    expect(keepsPhase).toBe(false);
  });
});

describe("goalReachedOffer — when Tropos asks about maintenance", () => {
  // Probe sweep 2026-08-05, verifier-confirmed: direction was re-resolved
  // only inside a Settings edit session, so a cutter who arrived kept the
  // full deficit indefinitely. The offer asks; it never silently flips.
  const cutter = {
    weightKg: 78,
    goalWeightKg: 78,
    weeklyRateKg: -0.5,
    program: { goal: "cut" },
  };

  it("fires when a cutter arrives (deadband) or overshoots", () => {
    expect(goalReachedOffer(cutter)).toEqual({
      storedDirection: "lose",
      goalWeightKg: 78,
      currentKg: 78,
    });
    // 1.5kg past goal — resolver reads "gain"; still an arrival.
    expect(goalReachedOffer({ ...cutter, weightKg: 76.5 })).not.toBeNull();
  });

  it("fires for a bulker who arrives, with the gain direction", () => {
    const offer = goalReachedOffer({
      weightKg: 85,
      goalWeightKg: 85,
      weeklyRateKg: 0.25,
      program: { goal: "lean bulk" },
    });
    expect(offer?.storedDirection).toBe("gain");
  });

  it("stays silent mid-journey", () => {
    expect(goalReachedOffer({ ...cutter, weightKg: 84 })).toBeNull();
  });

  it("stays silent with no goal, no weight, or a zero rate", () => {
    expect(goalReachedOffer({ ...cutter, goalWeightKg: 0 })).toBeNull();
    expect(goalReachedOffer({ ...cutter, weightKg: 0 })).toBeNull();
    expect(goalReachedOffer({ ...cutter, weeklyRateKg: 0 })).toBeNull();
  });

  it("stays silent on ambiguous legacy data — unsigned rate vs phase", () => {
    // Pre-NUTR-M2 profiles stored the rate UNSIGNED: a legacy cutter reads
    // rate=+0.5. Sign alone would call them a bulker and fire the prompt
    // MID-CUT (their goal is below current, so "direction changed"). The
    // two signals must agree; disagreement is silence, not a guess.
    expect(
      goalReachedOffer({
        weightKg: 84,
        goalWeightKg: 78,
        weeklyRateKg: 0.5, // legacy unsigned
        program: { goal: "cut" },
      })
    ).toBeNull();
  });

  it("stays silent when the phase already says recomp", () => {
    expect(
      goalReachedOffer({
        weightKg: 78,
        goalWeightKg: 78,
        weeklyRateKg: -0.5,
        program: { goal: "recomp" },
      })
    ).toBeNull();
  });
});

describe("buildMaintenancePayload — maintain AT today's weight", () => {
  it("re-anchors the goal to current weight so Settings cannot re-flip it", () => {
    // Leaving the goal 1.5kg away would make the reactive Settings surface
    // resolve "gain" on its next visit — silently undoing the choice the
    // user just made in the prompt.
    const payload = buildMaintenancePayload({
      weightKg: 76.5,
      heightCm: 180,
      age: 30,
      activityLevel: "moderate",
      sex: "male",
      goalWeightKg: 78,
      weeklyRateKg: -0.5,
      program: { goal: "cut", currentPhase: "build" },
    });
    expect(payload).not.toBeNull();
    expect(payload!.goalWeightKg).toBe(76.5);
    expect(payload!.weeklyRateKg).toBe(0);
    expect(payload!.program).toEqual({ goal: "recomp", currentPhase: "build" });
  });

  it("returns null with no usable current weight", () => {
    expect(buildMaintenancePayload({ weightKg: 0 })).toBeNull();
  });

  it("learnedTargetForGoal uses stored cap.maintenance instead of inverting a floored cut target", () => {
    // True learned TDEE = 1760 kcal; aggressive -0.75 kg/wk cut (-825 kcal) was
    // floored to 80% of maintenance = 1408 kcal. Inverting 1408 - (-825) would
    // hallucinate 2233 kcal maintenance (+473 kcal phantom jump).
    const shifted = learnedTargetForGoal(
      {
        adaptiveCapState: {
          lastApplied: 1408,
          lastAppliedAt: "2026-12-01T00:00:00.000Z",
          maintenance: 1760,
        },
        weeklyRateKg: -0.75,
        program: { goal: "cut" },
      },
      { weeklyRateKg: 0, program: { goal: "recomp" } }
    );
    expect(shifted).toEqual({
      lastApplied: 1760,
      lastAppliedAt: "2026-12-01T00:00:00.000Z",
      maintenance: 1760,
    });
  });
});
