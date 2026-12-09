import { expect, it } from "vitest";
import {
  formatWeightInUnit,
  formatStonePounds,
  formatBodyWeight,
  formatBodyWeightValue,
  formatBodyWeightDelta,
  resolveBodyWeightUnit,
  bodyWeightRateUnit,
  kgToStone,
  kgToStonePounds,
  stonePoundsToKg,
  lbToKg,
  kgToLb,
} from "../weightUnits";
import { weighInProfileMirror } from "../bodyweightLogs";
it.each([90, 125.4, 175, 180, 243.8])(
  "round-trips %s lb through kg, stone and the profile mirror",
  (pounds) => {
    const kg = lbToKg(pounds);
    const parts = kgToStonePounds(kg);
    expect(kgToLb(stonePoundsToKg(parts.stone, parts.pounds)).toFixed(1)).toBe(
      pounds.toFixed(1)
    );
    expect(
      formatWeightInUnit(weighInProfileMirror(null, kg)!.weightKg, "lbs")
    ).toBe(pounds.toFixed(1));
  }
);
it("formats stone with the remaining pounds and carries at fourteen", () => {
  expect(formatStonePounds(lbToKg(175))).toBe("12 st 7 lb");
  expect(formatStonePounds(lbToKg(181.96))).toBe("13 st 0 lb");
});

it("resolves body weight units and formats values and deltas for stone", () => {
  expect(resolveBodyWeightUnit("st")).toBe("st");
  expect(resolveBodyWeightUnit("lbs")).toBe("lbs");
  expect(resolveBodyWeightUnit(undefined)).toBe("kg");
  expect(bodyWeightRateUnit("st")).toBe("lb");
  expect(bodyWeightRateUnit("kg")).toBe("kg");
  expect(kgToStone(lbToKg(168))).toBeCloseTo(12, 4);
  expect(formatBodyWeight(lbToKg(175), "st")).toBe("12 st 7 lb");
  expect(formatBodyWeightValue(lbToKg(175), "st")).toBe("12 st 7 lb");
  expect(formatBodyWeightDelta(lbToKg(2.4), "st")).toBe("2.4 lb");
  expect(formatBodyWeightDelta(lbToKg(16.5), "st")).toBe("1 st 2.5 lb");
});
