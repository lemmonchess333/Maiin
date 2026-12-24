/** The one-rep max calculator gives the app's own range. */
import { describe, expect, it } from "vitest";
import {
  MAX_ADDRESS,
  MOST_REPS,
  liftedWeight,
  maxRange,
} from "@/website/tools/oneRepMax";

describe("the one-rep max calculator", () => {
  it.each([
    [80, 5, 89, 98, 5],
    [80, 10, 96, 117, 10],
    [80, 15, 96, 144, 20],
  ])("answers %i kg for %i", (weight, reps, low, high, percent) => {
    expect(maxRange(weight, reps)).toMatchObject({ low, high, percent });
  });

  it("gives no estimate past 15 reps", () => {
    for (let reps = 16; reps <= MOST_REPS; reps++)
      expect(maxRange(80, reps)).toBeNull();
  });

  it("takes one rep as the max it is, to the half kilo", () => {
    expect(maxRange(82.5, 1)).toEqual({
      low: 82.5,
      high: 82.5,
      point: 82.5,
      percent: 0,
    });
  });

  it("reads a weight somebody could lift", () => {
    expect(liftedWeight("82,5", "kg")).toBe(82.5);
    expect(liftedWeight("0", "kg")).toBeNull();
    expect(liftedWeight("900", "kg")).toBeNull();
    expect(liftedWeight("900", "lbs")).toBe(900);
  });

  it("keeps what was typed in its address", () => {
    const { read, write } = MAX_ADDRESS;
    const other = { weight: "185", unit: "lbs", reps: 8 } as const;
    expect(write(other)).toBe("lb=185&reps=8");
    expect(read(new URLSearchParams(write(other)))).toEqual(other);
    expect(read(new URLSearchParams("reps=99&kg=60")).reps).toBe(MOST_REPS);
  });
});
