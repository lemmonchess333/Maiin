import { describe, it, expect } from "vitest";
import { resolveAthleteMicroTargets } from "../microTargets";
import {
  estimateFoodMicros,
  summarizeDayAthleteMicros,
  type MicroMealLike,
} from "../foodMicros";
import { offProductToPortion } from "../offNutrition";
import { formatNutrientAmount } from "@/utils/formatNutrition";

describe("resolveAthleteMicroTargets", () => {
  it("varies potassium, iron, magnesium, and vitamin C by sex and scales saturated fat to calories", () => {
    const male = resolveAthleteMicroTargets("male", 2700);
    const female = resolveAthleteMicroTargets("female", 1800);
    const unknown = resolveAthleteMicroTargets(undefined, 2000);

    expect(male.find((m) => m.key === "iron")?.target).toBe(8);
    expect(female.find((m) => m.key === "iron")?.target).toBe(18);
    expect(unknown.find((m) => m.key === "iron")?.target).toBe(13);

    expect(male.find((m) => m.key === "potassium")?.target).toBe(3400);
    expect(female.find((m) => m.key === "potassium")?.target).toBe(2600);

    // 10% of 2700 kcal ÷ 9 kcal/g = 30 g; 10% of 1800 ÷ 9 = 20 g
    expect(male.find((m) => m.key === "saturatedFat")?.target).toBe(30);
    expect(female.find((m) => m.key === "saturatedFat")?.target).toBe(20);

    expect(male.find((m) => m.key === "vitaminD")).toMatchObject({
      target: 15,
      unit: "mcg",
      kind: "goal",
    });
    expect(male.find((m) => m.key === "caffeine")).toMatchObject({
      target: 400,
      unit: "mg",
      kind: "limit",
    });
  });

  it("raises vitamin D's goal at 71, for both sexes", () => {
    const goal = (sex: "male" | "female", age?: number) =>
      resolveAthleteMicroTargets(sex, 2000, age).find(
        (m) => m.key === "vitaminD"
      )?.target;
    for (const sex of ["male", "female"] as const) {
      expect(goal(sex)).toBe(15);
      expect(goal(sex, 70)).toBe(15);
      expect(goal(sex, 71)).toBe(20);
    }
  });

  it("formats mcg amounts with a space", () => {
    expect(formatNutrientAmount(15, "mcg")).toBe("15 mcg");
    expect(formatNutrientAmount(22, "g")).toBe("22g");
  });
});

describe("estimateFoodMicros and summarizeDayAthleteMicros", () => {
  it("estimates whole-food micronutrients scaled by calories and keeps zero-cal drinks at 1x", () => {
    const salmon = estimateFoodMicros("Grilled salmon fillet", 280);
    expect(salmon?.vitaminD).toBe(12);
    expect(salmon?.potassium).toBe(560);

    const coffee = estimateFoodMicros("Double espresso", 0);
    expect(coffee?.caffeine).toBe(95);

    expect(estimateFoodMicros("Mystery snack", 200)).toBeUndefined();
  });

  it("prefers explicit label micros over estimates and ignores soft-deleted meals", () => {
    const meals: MicroMealLike[] = [
      {
        foodName: "Electrolyte drink",
        totalCalories: 10,
        totalMicros: { potassium: 400, magnesium: 60 },
      },
      {
        foodName: "Breakfast",
        totalCalories: 335,
        items: [
          { name: "Oats", calories: 230 },
          { name: "Banana", calories: 105 },
        ],
      },
      {
        foodName: "Deleted coffee",
        totalCalories: 5,
        totalMicros: { caffeine: 200 },
        deletedAt: Date.now(),
      },
    ];

    const summary = summarizeDayAthleteMicros(meals);
    expect(summary.hasAnyData).toBe(true);
    expect(summary.labelledCount).toBe(1);
    expect(summary.estimatedCount).toBe(2);
    expect(summary.totals.potassium).toBe(400 + 220 + 422);
    expect(summary.totals.magnesium).toBe(60 + 85 + 32);
    expect(summary.totals.caffeine).toBe(0);
  });

  it("distinguishes plant milks from dairy and excludes non-potato chips", () => {
    const oatMilk = estimateFoodMicros("Oat milk", 100);
    const dairyMilk = estimateFoodMicros("Whole milk", 120);
    const coconutMilk = estimateFoodMicros("Coconut milk", 150);

    expect(oatMilk?.saturatedFat).toBe(0.3);
    expect(dairyMilk?.saturatedFat).toBe(2.4);
    expect(coconutMilk?.saturatedFat).toBe(12);

    expect(estimateFoodMicros("Chocolate chips", 150)).toBeUndefined();
    expect(estimateFoodMicros("Corn chips", 150)).toBeUndefined();
    expect(
      estimateFoodMicros("Tortilla chips", 150)?.potassium ?? 0
    ).toBeLessThan(200);
    expect(estimateFoodMicros("Potato chips", 200)?.potassium).toBe(760);
  });

  it("does not read a biscuit as a cup of tea or a chocolate bar as milk", () => {
    expect(estimateFoodMicros("Green tea", 2)?.caffeine).toBe(45);
    for (const name of ["Rich tea biscuits", "Tea cakes"])
      expect(estimateFoodMicros(name, 168)?.caffeine).toBeUndefined();
    expect(estimateFoodMicros("Monster", 110)?.caffeine).toBeGreaterThan(0);
    expect(estimateFoodMicros("Monster munch", 105)?.caffeine).toBeUndefined();
    for (const name of ["Dairy milk", "Milk chocolate"])
      expect(estimateFoodMicros(name, 240)?.calcium).toBeUndefined();
  });

  it("supplements saturatedFat-only UK/EU labels with whole-food mineral estimates", () => {
    const summary = summarizeDayAthleteMicros([
      {
        foodName: "Grilled salmon fillet",
        totalCalories: 280,
        totalMicros: { saturatedFat: 2.8 },
      },
    ]);

    expect(summary.totals.saturatedFat).toBe(2.8);
    expect(summary.totals.vitaminD).toBe(12);
    expect(summary.totals.potassium).toBe(560);
    expect(summary.labelledCount).toBe(1);
    expect(summary.estimatedCount).toBe(1);
  });
});

describe("offProductToPortion micronutrient extraction", () => {
  it("converts OpenFoodFacts gram-based nutriments to mg/mcg and scales to the stated serving", () => {
    const portion = offProductToPortion({
      product_name: "Fortified oat milk",
      brands: "Nordic",
      serving_size: "200 g",
      nutriments: {
        "energy-kcal_100g": 45,
        proteins_100g: 1,
        carbohydrates_100g: 7,
        fat_100g: 1.5,
        fiber_100g: 0.8,
        sugars_100g: 4,
        sodium_100g: 0.04, // 40 mg / 100g → 80 mg / 200g
        "saturated-fat_100g": 0.2,
        calcium_100g: 0.12, // 120 mg / 100g → 240 mg / 200g
        "vitamin-d_100g": 0.0000015, // 1.5 mcg / 100g → 3 mcg / 200g
      },
    });

    expect(portion.fiber).toBe(1.6);
    expect(portion.sugar).toBe(8);
    expect(portion.sodium).toBe(80);
    expect(portion.micros).toEqual({
      saturatedFat: 0.4,
      calcium: 240,
      vitaminD: 3,
    });
  });
});
