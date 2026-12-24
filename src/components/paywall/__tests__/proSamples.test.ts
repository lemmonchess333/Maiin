/** The example's figures are ones the engine gives, so the picture cannot
 *  promise a week Pro would not. */
import { expect, it } from "vitest";
import { applyWeeklyCap } from "@/lib/adaptiveTarget";
import { SAMPLE_TARGET } from "../proSamples";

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
