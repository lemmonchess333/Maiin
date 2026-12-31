import { describe, expect, it } from "vitest";
import type { RaceDistanceKey } from "../runPaces";
import { isPredictionOpen, overviewPrediction } from "../racePredictionAccess";

const ALL: RaceDistanceKey[] = ["5k", "10k", "half", "marathon"];

describe("which predicted times an account sees", () => {
  it("a free account sees its 5K, and Pro every distance", () => {
    expect(ALL.filter((d) => isPredictionOpen(d, false))).toEqual(["5k"]);
    expect(ALL.filter((d) => isPredictionOpen(d, true))).toEqual(ALL);
  });

  it("Progress's front page never shows one the card has locked", () => {
    for (const isPro of [false, true])
      expect(isPredictionOpen(overviewPrediction(isPro), isPro)).toBe(true);
    expect(overviewPrediction(true)).toBe("10k");
  });
});
