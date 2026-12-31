/**
 * getNutritionPhase accessor (D2).
 *
 * The nutrition phase lives on `profile.program.goal`. The lifting plan held a
 * copy until 31 December 2026, and a scan here kept the calorie modules from
 * reading it (`e1b0296` shipped from the wrong one). `ProgramState` has no
 * `goal` now, so reading one is a type error, and
 * `programStateKeyParity.test.js` keeps a retired key off it.
 */
import { describe, it, expect } from "vitest";
import { getNutritionPhase } from "../nutritionPhase";
import { GOAL_CALORIE_OFFSET } from "../macroConstants";

describe("getNutritionPhase", () => {
  it("reads profile.program.goal", () => {
    expect(getNutritionPhase({ program: { goal: "cut" } })).toBe("cut");
    expect(getNutritionPhase({ program: { goal: "lean bulk" } })).toBe(
      "lean bulk"
    );
    expect(getNutritionPhase({ program: { goal: "recomp" } })).toBe("recomp");
  });

  it("defaults to recomp for missing / null / unknown / wrong-shaped input", () => {
    expect(getNutritionPhase(null)).toBe("recomp");
    expect(getNutritionPhase(undefined)).toBe("recomp");
    expect(getNutritionPhase({})).toBe("recomp");
    expect(getNutritionPhase({ program: null })).toBe("recomp");
    expect(getNutritionPhase({ program: { goal: null } })).toBe("recomp");
    expect(getNutritionPhase({ program: { goal: "bulk" } })).toBe("recomp"); // not a valid phase
    expect(getNutritionPhase({ program: { goal: "" } })).toBe("recomp");
  });

  it("recomp default is equivalent to the old `?? ''` branch (0 kcal offset)", () => {
    // Documents WHY the migration is behaviour-safe: the missing-goal default
    // landed on a 0 offset both before (GOAL_CALORIE_OFFSET[''] ?? 0) and after
    // (GOAL_CALORIE_OFFSET['recomp'] === 0). Pinned so a future offset change to
    // `recomp` is a conscious decision, not a silent migration regression.
    // (Asserted against the constant directly to avoid coupling to the hook.)
    expect(GOAL_CALORIE_OFFSET.recomp).toBe(0);
  });
});
