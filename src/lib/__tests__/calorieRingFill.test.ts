import { describe, it, expect } from "vitest";
import { overshootFill, ringFill } from "../calorieRingFill";

/**
 * The one rule for how full the calorie wheel's first lap and the macro
 * bars are drawn: both views fill 0 → 100% as food is logged, while the
 * centre number follows the left/logged switch ("kcal left" by default).
 * What is past the target is the second lap, drawn over the full first
 * lap in the deeper shade in both views.
 */
describe("ringFill — fills with what is logged in both views", () => {
  it("is empty with nothing logged", () => {
    expect(ringFill(0, 2200, "eaten")).toBe(0);
    expect(ringFill(0, 2200, "left")).toBe(0);
  });

  it("grows with what is logged in both views", () => {
    expect(ringFill(550, 2200, "eaten")).toBe(0.25);
    expect(ringFill(550, 2200, "left")).toBe(0.25);
    expect(ringFill(1790, 2200, "eaten")).toBeCloseTo(0.8136, 4);
    expect(ringFill(1790, 2200, "left")).toBeCloseTo(0.8136, 4);
  });

  it("is full at the target and stays full past it in both views", () => {
    expect(ringFill(2200, 2200, "eaten")).toBe(1);
    expect(ringFill(2200, 2200, "left")).toBe(1);
    expect(ringFill(2900, 2200, "eaten")).toBe(1);
    expect(ringFill(2900, 2200, "left")).toBe(1);
  });

  it("matches between left and logged views across the whole range", () => {
    for (const consumed of [0, 1, 550, 1100, 2199, 2200, 2900]) {
      expect(ringFill(consumed, 2200, "left")).toBeCloseTo(
        ringFill(consumed, 2200, "eaten"),
        10
      );
    }
  });
});

describe("ringFill — amounts it cannot fill against", () => {
  it("is empty in both views when there is no target", () => {
    for (const target of [0, -1, Number.NaN]) {
      expect(ringFill(500, target, "eaten")).toBe(0);
      expect(ringFill(500, target, "left")).toBe(0);
    }
  });

  it("reads a negative or a missing amount as nothing logged", () => {
    for (const consumed of [-40, Number.NaN]) {
      expect(ringFill(consumed, 2200, "eaten")).toBe(0);
      expect(ringFill(consumed, 2200, "left")).toBe(0);
    }
  });
});

describe("overshootFill — the second lap, in both views", () => {
  it("is nothing at or under the target", () => {
    expect(overshootFill(0, 2200)).toBe(0);
    expect(overshootFill(2200, 2200)).toBe(0);
  });

  it("is what is over, as a share of the target", () => {
    expect(overshootFill(2750, 2200)).toBe(0.25);
  });

  it("is one lap at most", () => {
    expect(overshootFill(9000, 2200)).toBe(1);
  });

  it("is nothing when there is no target", () => {
    expect(overshootFill(500, 0)).toBe(0);
    expect(overshootFill(500, Number.NaN)).toBe(0);
  });
});
