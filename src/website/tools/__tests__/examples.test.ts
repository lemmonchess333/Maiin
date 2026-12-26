/** The figures the calculators' hub prints are the calculators' own. */
import { expect, it } from "vitest";
import { CALORIE_ADDRESS, calorieAnswer } from "@/website/tools/calories";
import { EXAMPLES } from "@/website/tools/examples";
import { MAX_ADDRESS } from "@/website/tools/oneRepMax";
import { PACE_ADDRESS, paceAnswer } from "@/website/tools/pace";
import { PLATE_ADDRESS, plateAnswer } from "@/website/tools/plates";

const { pace, max, calories, plates } = EXAMPLES;

it("prints each calculator's own example", () => {
  const { race, time } = PACE_ADDRESS.example;
  expect(time).toBe(pace.time);
  expect(paceAnswer(race, time)).toMatchObject({
    easy: pace.runs[0].band,
    marathon: pace.runs[1].band,
    tempo: pace.runs[2].band,
    interval: pace.runs[3].band,
  });

  expect(MAX_ADDRESS.example).toMatchObject({
    weight: String(max.weight),
    reps: max.reps,
  });

  const [protein, carbs, fat] = calories.macros;
  expect(CALORIE_ADDRESS.example).toMatchObject({
    cm: String(calories.cm),
    weight: String(calories.kg),
  });
  expect(calorieAnswer(CALORIE_ADDRESS.example)).toMatchObject({
    targetCalories: calories.kcal,
    protein: protein.grams,
    carbs: carbs.grams,
    fat: fat.grams,
  });
  expect(calories.macros.map((m) => m.kcal)).toEqual([
    protein.grams * 4,
    carbs.grams * 4,
    fat.grams * 9,
  ]);

  expect(plateAnswer(PLATE_ADDRESS.example)).toMatchObject({
    total: plates.kg,
    perSide: plates.perSide,
  });
});
