/**
 * The line for a target under what the body uses at rest (batch 5, E): who
 * it is about, who it is not, and the slower pace it offers.
 */
import { describe, expect, it } from "vitest";
import type { UserProfile } from "../auth";
import {
  buildGoalWeightPersistPayload,
  type GoalWeightProfileInputs,
} from "../goalWeightPlan";
import {
  knownRestingBurn,
  lowTargetOffer,
  lowTargetWords,
  targetUnderRest,
} from "../lowTarget";
import { MIN_TARGET_CALORIES } from "../macroConstants";
import type { ActivityLevel } from "../tdee";

/** Someone losing `rate` kg a week at `level`, as Settings saves them. */
function losing(
  rate: number,
  level: ActivityLevel = "light",
  over: Partial<UserProfile> = {}
): UserProfile {
  const body = {
    weightKg: 62,
    heightCm: 165,
    age: 33,
    sex: "female" as const,
    activityLevel: level,
    ...over,
  };
  const { payload } = buildGoalWeightPersistPayload({
    profile: body as GoalWeightProfileInputs,
    currentKg: body.weightKg!,
    targetKg: rate > 0 ? body.weightKg! - 5 : body.weightKg!,
    rateKgPerWeek: rate,
  });
  return { ...body, ...payload } as unknown as UserProfile;
}
const offer = (profile: UserProfile, learned = false) =>
  lowTargetOffer({ profile, target: profile.targetCalories!, learned });

describe("who the line is about", () => {
  it("a woman of 62 kg losing 0.5 kg a week who trains little", () => {
    const profile = losing(0.5);
    expect(knownRestingBurn(profile)).toBe(1325);
    // 1,822 less 550.
    expect(profile.targetCalories).toBe(1272);
    expect(offer(profile)).toMatchObject({ from: 0.5, to: 0.25 });
    expect(offer(profile)!.nextTarget).toBeGreaterThan(1325);
  });

  it("not someone whose training leaves the target above rest", () => {
    expect(offer(losing(0.5, "moderate"))).toBeNull();
    expect(offer(losing(0.25))).toBeNull();
  });

  it("not someone holding or gaining weight, or with a target they typed", () => {
    expect(offer(losing(0))).toBeNull();
    expect(
      lowTargetOffer({
        profile: {
          ...losing(0.5),
          weeklyRateKg: 0.25,
          program: { goal: "lean bulk", currentPhase: "base" },
        } as UserProfile,
        target: 1200,
        learned: false,
      })
    ).toBeNull();
    expect(
      offer({
        ...losing(0.5),
        customCalorieTarget: 1250,
        targetCalories: 1250,
      } as UserProfile)
    ).toBeNull();
  });

  it("says nothing it cannot know: no height, weight or age", () => {
    for (const missing of ["heightCm", "weightKg", "age"] as const) {
      const profile = { ...losing(0.5), [missing]: undefined };
      expect(targetUnderRest(profile as never, 900)).toBe(false);
    }
  });

  it("with no sex given, only where it is true of either", () => {
    const profile = { ...losing(0.5), sex: undefined } as UserProfile;
    // The midpoint, 1,408, would call 1,350 low; the lower sum does not.
    expect(targetUnderRest(profile, 1350)).toBe(false);
    expect(targetUnderRest(profile, 1300)).toBe(true);
  });

  it("not at a BMI of 35 and over", () => {
    const at = (weightKg: number) =>
      offer(losing(0.75, "sedentary", { weightKg }));
    expect(at(94)).not.toBeNull();
    expect(at(96)).toBeNull();
  });

  it("the target exactly at resting burn is not under it", () => {
    const profile = losing(0.5);
    expect(targetUnderRest(profile, 1325)).toBe(false);
    expect(targetUnderRest(profile, 1324)).toBe(true);
  });
});

describe("the pace it offers", () => {
  it("is the nearest one that clears resting burn", () => {
    // A man of 80 kg who sits: 0.75 a week is under, 0.5 is not far off.
    const profile = losing(0.75, "light", {
      weightKg: 80,
      heightCm: 180,
      age: 35,
      sex: "male",
    });
    const made = offer(profile)!;
    expect(made.to).toBe(0.5);
    expect(targetUnderRest(profile, made.nextTarget)).toBe(false);
  });

  it("is the slowest there is where none clears it, and nothing slower than that", () => {
    const profile = losing(0.75, "sedentary");
    const made = offer(profile)!;
    expect(made.to).toBe(0.25);
    expect(targetUnderRest(profile, made.nextTarget)).toBe(true);
    expect(offer(losing(0.25, "sedentary"))).toBeNull();
  });

  it("always gives more to eat, never less than the floor", () => {
    for (const weightKg of [45, 52, 62, 75, 90])
      for (const level of ["sedentary", "light", "moderate"] as const)
        for (const rate of [0.5, 0.75])
          for (const sex of ["female", "male"] as const) {
            const profile = losing(rate, level, { weightKg, sex });
            const made = offer(profile);
            if (!made) continue;
            expect(made.nextTarget).toBeGreaterThan(profile.targetCalories!);
            expect(made.nextTarget).toBeGreaterThanOrEqual(MIN_TARGET_CALORIES);
            expect(made.payload.program.goal).toBe("cut");
          }
  });

  it("moves a learned target by the change of pace", () => {
    const profile = {
      ...losing(0.5),
      adaptiveCapState: {
        lastApplied: 1250,
        lastAppliedAt: "2026-12-01T00:00:00.000Z",
        maintenance: 1800,
      },
    } as UserProfile;
    const made = lowTargetOffer({ profile, target: 1250, learned: true })!;
    expect(made.nextTarget).toBe(1530); // 1,800 less 275
    expect(made.payload.adaptiveCapState?.lastApplied).toBe(1530);
  });
});

it("the words carry no calorie figure, in any unit of weight", () => {
  for (const unit of ["kg", "lbs", "st"] as const) {
    const words = lowTargetWords({ to: 0.25 }, unit);
    expect(words.line).not.toMatch(/\d/);
    expect(words.accept.length).toBeLessThanOrEqual(20);
  }
});
