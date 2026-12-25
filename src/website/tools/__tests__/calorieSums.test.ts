/** The calorie calculator gives the app's own numbers, inside its limits. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MIN_DEFICIT_BMI, resolveGoalWeightPlan } from "@/lib/goalWeightPlan";
import { ACTIVITY_LABELS, calculateTDEE } from "@/lib/tdee";
import { EXAMPLE } from "@/website/data/example";
import { FOOD_TARGET } from "@/website/data/week";
import {
  ACTIVITY,
  CALORIE_ADDRESS,
  KG_A_WEEK,
  LOWEST_BMI_FOR_LESS,
  calorieAnswer,
  calorieProblems,
  inUnits,
  sumInWords,
  type CalorieInputs,
} from "@/website/tools/calories";

const { example } = CALORIE_ADDRESS;
const answer = (part: Partial<CalorieInputs>) =>
  calorieAnswer({ ...example, ...part });

describe("the calorie calculator", () => {
  it("answers a man of 30, 175 cm and 70 kg who trains regularly", () => {
    expect(answer({ sex: "male" })).toMatchObject({
      targetCalories: 2556,
      protein: 140,
      carbs: 339,
      fat: 71,
    });
  });

  it("gives the site's example runner the target the site prints", () => {
    expect(
      answer({
        sex: "female",
        age: String(EXAMPLE.age),
        cm: String(EXAMPLE.heightCm),
        weight: String(EXAMPLE.weightKg),
        activity: EXAMPLE.activityLevel,
      })
    ).toMatchObject({
      targetCalories: FOOD_TARGET.kcal,
      protein: FOOD_TARGET.protein,
      carbs: FOOD_TARGET.carbs,
      fat: FOOD_TARGET.fat,
    });
  });

  it("loses and gains at the pace setup starts from, by setup's own plan", () => {
    const setup = readFileSync("src/pages/Onboarding.tsx", "utf8");
    expect(setup).toContain(`draft?.paceKgPerWeek ?? ${String(KG_A_WEEK)}`);
    for (const [goal, targetKg] of [
      ["lose", 65],
      ["hold", 70],
      ["gain", 75],
    ] as const) {
      const plan = resolveGoalWeightPlan({
        currentKg: 70,
        targetKg,
        rateKgPerWeek: KG_A_WEEK,
        heightCm: 175,
      });
      const app = calculateTDEE(
        70,
        175,
        30,
        "moderate",
        plan.fitnessGoal,
        null,
        plan.dailyOffset
      );
      const { targetCalories, protein, carbs, fat, deficit } = app;
      expect(answer({ goal })).toMatchObject({
        targetCalories,
        protein,
        carbs,
        fat,
        deficit,
      });
    }
  });

  it("takes the middle of the two for someone who does not say", () => {
    const kcal = (sex: CalorieInputs["sex"]) => {
      const got = answer({ sex });
      return "none" in got ? 0 : got.bmr;
    };
    expect(kcal(null)).toBeCloseTo((kcal("male") + kcal("female")) / 2, -1);
  });

  it("is for adults", () => {
    expect(answer({ age: "17" })).toEqual({ none: "input" });
    expect(calorieProblems({ ...example, age: "17" }).age).toMatch(/18/);
  });

  it("writes the sum it did, with the activity the app multiplies by", () => {
    for (const { value, factor } of ACTIVITY) {
      const got = answer({ activity: value });
      expect("none" in got ? 0 : Math.round(got.bmr * factor)).toBe(
        "none" in got ? 1 : got.tdee
      );
    }
    const got = answer({});
    expect("none" in got ? "" : sumInWords(got, example)).toBe(
      "10 × 70 + 6.25 × 175 − 5 × 30 − 78"
    );
  });

  it("never prints under 1,200 kcal, whoever asks", () => {
    for (const sex of ["male", "female", null] as const)
      for (let kg = 30; kg <= 120; kg += 5)
        for (let cm = 120; cm <= 210; cm += 10)
          for (const age of ["18", "50", "85", "100"])
            for (const goal of ["lose", "hold", "gain"] as const) {
              const got = answer({
                sex,
                age,
                goal,
                weight: String(kg),
                cm: String(cm),
                activity: "sedentary",
              });
              if (!("none" in got))
                expect(got.targetCalories).toBeGreaterThanOrEqual(1200);
            }
  });

  it("sets no less food for a BMI under 18.5, as the app does", () => {
    expect(LOWEST_BMI_FOR_LESS).toBe(MIN_DEFICIT_BMI);
    const thin = answer({ goal: "lose", weight: "56" });
    expect(thin).toMatchObject({ held: "bmi", deficit: 0 });
    expect(answer({ goal: "lose", weight: "57" })).toMatchObject({
      held: null,
      deficit: -550,
    });
  });

  it("says when a target is held at 1,200", () => {
    expect(
      answer({
        goal: "lose",
        sex: "female",
        age: "60",
        cm: "160",
        weight: "55",
        activity: "sedentary",
      })
    ).toMatchObject({ held: "floor", targetCalories: 1200 });
  });

  it("names training as the app does", () => {
    for (const { value, title, line } of ACTIVITY)
      expect(`${title} (${line})`.toLowerCase()).toBe(
        ACTIVITY_LABELS[value].toLowerCase()
      );
  });

  it("is the same person in feet and pounds", () => {
    const other = { ...example, ...inUnits(example, "imperial") };
    expect(other).toMatchObject({ ft: "5", inch: "9", weight: "154" });
    const [here, there] = [answer({}), calorieAnswer(other)];
    if ("none" in here || "none" in there) throw new Error("no answer");
    expect(Math.abs(here.targetCalories - there.targetCalories)).toBeLessThan(
      15
    );
  });
});
