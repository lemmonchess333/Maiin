import { describe, expect, it } from "vitest";
import { buildRaceStrategy } from "../raceStrategy";

describe("raceStrategy", () => {
  it("conserves exact target finish time across distances, strategies, and units", () => {
    for (const distance of ["5k", "10k", "half", "marathon"] as const) {
      for (const strategy of ["negative", "even", "conservative"] as const) {
        for (const unit of ["km", "mi"] as const) {
          const targetTimeS =
            distance === "5k"
              ? 1350
              : distance === "10k"
                ? 2820
                : distance === "half"
                  ? 5700
                  : 12600;
          const plan = buildRaceStrategy({
            distance,
            targetTimeS,
            strategy,
            unit,
          });
          const last = plan.splits[plan.splits.length - 1];
          expect(last.label).toBe("Finish");
          expect(last.cumulativeS).toBe(targetTimeS);
          expect(plan.firstHalfS + plan.secondHalfS).toBe(targetTimeS);
        }
      }
    }
  });

  it("shapes negative and conservative splits slower in first half and faster in second half", () => {
    const even = buildRaceStrategy({
      distance: "half",
      targetTimeS: 6000,
      strategy: "even",
      unit: "km",
    });
    const negative = buildRaceStrategy({
      distance: "half",
      targetTimeS: 6000,
      strategy: "negative",
      unit: "km",
    });
    const conservative = buildRaceStrategy({
      distance: "half",
      targetTimeS: 6000,
      strategy: "conservative",
      unit: "km",
    });

    expect(Math.abs(even.firstHalfS - even.secondHalfS)).toBeLessThanOrEqual(1);
    expect(negative.firstHalfS).toBeGreaterThan(negative.secondHalfS);
    expect(conservative.firstHalfS - conservative.secondHalfS).toBeGreaterThan(
      negative.firstHalfS - negative.secondHalfS
    );
    // Distance-midpoint weighting keeps the short final 1.1 km segment (20 -> 21.1 km)
    // smoothly close to the 15 -> 20 km segment rather than jumping by a full 25% index step.
    const lastTwo = negative.splits.slice(-2);
    expect(
      lastTwo[0].segmentPaceS - lastTwo[1].segmentPaceS
    ).toBeLessThanOrEqual(3);
  });

  it("generates gel and hydration schedule only for efforts clearing 75 min", () => {
    const short5k = buildRaceStrategy({
      distance: "5k",
      targetTimeS: 22 * 60,
      strategy: "negative",
      unit: "km",
    });
    const half = buildRaceStrategy({
      distance: "half",
      targetTimeS: 105 * 60,
      strategy: "negative",
      unit: "mi",
    });
    const marathon = buildRaceStrategy({
      distance: "marathon",
      targetTimeS: 220 * 60,
      strategy: "negative",
      unit: "km",
    });

    expect(short5k.fueling).toBeNull();
    expect(half.fueling).not.toBeNull();
    expect(half.fueling!.carbsPerHourLabel).toBe("30–60 g/hr");
    expect(half.fueling!.checkpoints[0].approxDistanceLabel).toContain("mi");

    expect(marathon.fueling).not.toBeNull();
    expect(marathon.fueling!.carbsPerHourLabel).toBe("60–90 g/hr");
    expect(marathon.fueling!.gelsToPack).toBeGreaterThanOrEqual(6);
  });
});
