import { describe, it, expect } from "vitest";
import { freeRunOffer } from "../freeRunOffer";

const base = {
  starterOffered: false,
  starterDoneShowing: false,
  raceGoalDismissed: false,
  rollingDismissed: false,
  hasNonRaceGoal: false,
  newToRunning: false,
};

describe("freeRunOffer: one offer at a time on free running", () => {
  it("leads with a race goal for someone with no race", () => {
    expect(freeRunOffer(base)).toBe("race-goal");
  });

  it("brings the plan with no race date once the race goal is dismissed, then nothing", () => {
    expect(freeRunOffer({ ...base, raceGoalDismissed: true })).toBe("rolling");
    expect(
      freeRunOffer({ ...base, raceGoalDismissed: true, rollingDismissed: true })
    ).toBeNull();
  });

  it("leads with the plan with no race date when the plan says so", () => {
    expect(freeRunOffer({ ...base, hasNonRaceGoal: true })).toBe("rolling");
    expect(freeRunOffer({ ...base, newToRunning: true })).toBe("rolling");
    expect(
      freeRunOffer({ ...base, newToRunning: true, rollingDismissed: true })
    ).toBe("race-goal");
  });

  it("offers the 30-minute goal alone while it is on offer", () => {
    expect(
      freeRunOffer({ ...base, starterOffered: true, newToRunning: true })
    ).toBe("starter");
  });

  it("offers nothing while the starter goal's Done offers the next goal", () => {
    expect(
      freeRunOffer({ ...base, starterDoneShowing: true, starterOffered: true })
    ).toBeNull();
  });
});
