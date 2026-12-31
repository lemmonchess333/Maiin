import { describe, expect, it } from "vitest";
import { buildGoalWeightPersistPayload } from "../goalWeightPlan";
import {
  flooredPaceLabel,
  flooredPaceLine,
  paceAtFloor,
  savedPaceAtFloor,
} from "../paceAtFloor";
import { formatCalories } from "@/utils/formatNutrition";

/** 155 cm, 55 kg and 45, aiming for 50 kg. */
const plan = (rateKgPerWeek: number, activityLevel: "light" | "sedentary") => {
  const { plan, tdee } = buildGoalWeightPersistPayload({
    profile: { heightCm: 155, age: 45, sex: "female", activityLevel },
    currentKg: 55,
    targetKg: 50,
    rateKgPerWeek,
  });
  return { calories: tdee.targetCalories, pace: paceAtFloor(plan, tdee) };
};
const floor = formatCalories(1200);

describe("paceAtFloor", () => {
  it("is what 1,200 kcal loses, whichever pace was picked", () => {
    for (const rate of [0.5, 0.75]) {
      const { calories, pace } = plan(rate, "light");
      expect(calories).toBe(1200);
      expect(flooredPaceLabel(pace!, "kg")).toBe("0.3 kg");
      expect(flooredPaceLabel(pace!, "st")).toBe("0.7 lb");
    }
    expect(flooredPaceLabel(plan(0.5, "sedentary").pace!, "kg")).toBe("0.1 kg");
  });

  it("is null where the pace picked is the pace given", () => {
    expect(plan(0.25, "light").pace).toBeNull();
    expect(paceAtFloor({ dailyOffset: 0 }, { deficit: 0 })).toBeNull();
    expect(paceAtFloor({ dailyOffset: 550 }, { deficit: 550 })).toBeNull();
  });

  it("reads a saved plan as Settings does", () => {
    const saved = {
      weightKg: 55,
      heightCm: 155,
      age: 45,
      sex: "female" as const,
      activityLevel: "light" as const,
      goalWeightKg: 50,
      weeklyRateKg: -0.5,
      program: { goal: "cut" },
      adaptiveCapState: { maintenance: 1300 },
    };
    expect(savedPaceAtFloor(saved, false)).toBe(plan(0.5, "light").pace);
    // 100 kcal under the burn she has learned.
    expect(savedPaceAtFloor(saved, true)).toBeCloseTo(0.09, 2);
    expect(
      savedPaceAtFloor(
        { ...saved, adaptiveCapState: { maintenance: 2000 } },
        true
      )
    ).toBeNull();
    expect(
      savedPaceAtFloor({ ...saved, customCalorieTarget: 1900 }, false)
    ).toBeNull();
  });

  it("says the floor and the pace, or that the weight holds", () => {
    expect(flooredPaceLine(0.33, "kg")).toBe(
      `${floor} kcal is the lowest target Tropos sets, so expect about 0.3 kg a week.`
    );
    // Someone whose whole burn is under the floor.
    const none = paceAtFloor({ dailyOffset: -550 }, { deficit: 0 })!;
    expect(none).toBe(0);
    expect(flooredPaceLabel(none, "kg")).toBeNull();
    expect(flooredPaceLine(none, "kg")).toBe(
      `Tropos sets no deficit below ${floor} kcal, so this holds your weight steady.`
    );
  });
});
