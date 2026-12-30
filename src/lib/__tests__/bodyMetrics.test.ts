import { describe, it, expect } from "vitest";
import { formatHeight, WEIGHT_KG, weightRange } from "../bodyMetrics";
import { lbToKg } from "../weightUnits";

describe("formatHeight", () => {
  it("keeps centimetres for a cm user", () => {
    expect(formatHeight(175, "cm")).toBe("175 cm");
    expect(formatHeight(172.72, "cm")).toBe("172.7 cm");
  });

  it("states the weight range in whole pounds the range accepts", () => {
    expect(weightRange("kg")).toBe("30 and 300 kg");
    expect(weightRange("lbs")).toBe("67 and 661 lb");
    for (const lb of [67, 661]) {
      expect(lbToKg(lb)).toBeGreaterThanOrEqual(WEIGHT_KG.min);
      expect(lbToKg(lb)).toBeLessThanOrEqual(WEIGHT_KG.max);
    }
  });

  it("gives feet and inches to a feet user, not centimetres", () => {
    // 175 cm is 68.9 in: 5 ft 9 in.
    expect(formatHeight(175, "ft")).toBe("5 ft 9 in");
    // A whole number of feet says only the feet.
    expect(formatHeight(182.88, "ft")).toBe("6 ft");
  });
});
