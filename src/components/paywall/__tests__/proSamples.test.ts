/** The example's figures are ones the engine gives, so the picture cannot
 *  promise a week Pro would not. */
import { expect, it } from "vitest";
import { applyWeeklyCap } from "@/lib/adaptiveTarget";
import { predictedRaceTimesFromFitness } from "@/lib/runPaces";
import { SAMPLE_RACE_TIMES, SAMPLE_TARGET } from "../proSamples";

it("the sample target's first week is the engine's own step", () => {
  const { now, personal, weeks } = SAMPLE_TARGET;
  // Steady at what they eat, on a loss of 500 kcal a day.
  expect(personal).toBe(now - 500);
  expect(
    applyWeeklyCap({
      rawLearned: personal!,
      formulaTarget: now,
      prev: null,
      now: new Date(),
    }).applied
  ).toBe(weeks[0]);
});

it("the sample race times are the engine's own, from the 5K beside them", () => {
  const times = predictedRaceTimesFromFitness({
    benchmark: { distanceM: 5000, timeS: SAMPLE_RACE_TIMES[0].seconds },
    vdot: null,
  })!;
  expect(SAMPLE_RACE_TIMES.map((row) => row.seconds)).toEqual([
    times["5k"],
    times["10k"],
    times.half,
    times.marathon,
  ]);
});
