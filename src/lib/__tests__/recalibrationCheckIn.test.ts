import { describe, it, expect } from "vitest";
import { recalibrationCheckIn } from "../recalibrationCheckIn";

describe("recalibrationCheckIn", () => {
  it("returns null on a normal mid-block week", () => {
    expect(recalibrationCheckIn({ weekNumber: 3 })).toBeNull();
    expect(recalibrationCheckIn({ weekNumber: 5 })).toBeNull();
    expect(recalibrationCheckIn({})).toBeNull();
  });

  it("prompts a block check-in every 4 weeks (with a per-week key)", () => {
    const w4 = recalibrationCheckIn({ weekNumber: 4 });
    expect(w4?.tipKey).toBe("recal-block-w4");
    expect(w4?.title).toMatch(/track/i);
    expect(recalibrationCheckIn({ weekNumber: 8 })?.tipKey).toBe(
      "recal-block-w8"
    );
    // weeks 1–3 / 5–7 don't fire
    for (const w of [1, 2, 3, 5, 6, 7]) {
      expect(recalibrationCheckIn({ weekNumber: w })).toBeNull();
    }
  });

  it("clamps a missing, zero, or negative week to null", () => {
    expect(recalibrationCheckIn({ weekNumber: 0 })).toBeNull();
    expect(recalibrationCheckIn({ weekNumber: -4 })).toBeNull();
    expect(recalibrationCheckIn({ weekNumber: null })).toBeNull();
  });
});
