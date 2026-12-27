import { describe, it, expect } from "vitest";
import {
  platesPerSide,
  platesInKit,
  nearestPlatesInKit,
  plateKitDenominations,
  addPlatePerSide,
  removePlatePerSide,
  barbellTotalFromPlates,
  plateChange,
  plateChangeText,
  DEFAULT_BAR_KG,
  LIGHT_BAR_KG,
  LIGHT_BAR_LB,
} from "../plateMath";
import { lbToKg } from "../weightUnits";

describe("platesPerSide", () => {
  it("decomposes a standard weight exactly", () => {
    // 100kg = bar 20 + 2×40 → per side: 25 + 15
    expect(platesPerSide(100)).toEqual({
      bar: 20,
      perSide: [
        { plate: 25, count: 1 },
        { plate: 15, count: 1 },
      ],
      remainder: 0,
      loadable: 100,
    });
  });

  it("handles small increments (62.5 → 20 + 1.25 per side ... )", () => {
    // 62.5kg = bar 20 + 42.5 total → 21.25/side = 20 + 1.25
    expect(platesPerSide(62.5)).toEqual({
      bar: 20,
      perSide: [
        { plate: 20, count: 1 },
        { plate: 1.25, count: 1 },
      ],
      remainder: 0,
      loadable: 62.5,
    });
  });

  it("bar-only weight → empty perSide, zero remainder", () => {
    expect(platesPerSide(20)).toEqual({
      bar: DEFAULT_BAR_KG,
      perSide: [],
      remainder: 0,
      loadable: 20,
    });
  });

  it("reports the unloadable remainder and nearest loadable weight", () => {
    // 61kg → 20.5/side; greedy: 20 → 0.5/side left → remainder 1kg total.
    const b = platesPerSide(61)!;
    expect(b.remainder).toBe(1);
    expect(b.loadable).toBe(60);
  });

  it("null below the bar", () => {
    expect(platesPerSide(15)).toBeNull();
    expect(platesPerSide(NaN)).toBeNull();
  });

  it("stacks multiple plates of one denomination", () => {
    // 140kg → 60/side = 2×25 + 10
    expect(platesPerSide(140)!.perSide).toEqual([
      { plate: 25, count: 2 },
      { plate: 10, count: 1 },
    ]);
  });
});

describe("platesInKit with smallPlates and light bars", () => {
  it("loads 1.25 kg micro-steps cleanly in metric when smallPlates is enabled", () => {
    // 61.25 kg = 20 bar + 2 × (20 + 0.625)
    expect(platesInKit(61.25, "kg", { smallPlates: true })).toEqual({
      bar: 20,
      perSide: [
        { plate: 20, count: 1 },
        { plate: 0.625, count: 1 },
      ],
      remainder: 0,
      loadable: 61.25,
    });
  });

  it("loads 2.5 lb micro-steps cleanly in lb when smallPlates is enabled", () => {
    // 137.5 lb = 45 bar + 2 × (45 + 1.25)
    expect(platesInKit(lbToKg(137.5), "lbs", { smallPlates: true })).toEqual({
      bar: 45,
      perSide: [
        { plate: 45, count: 1 },
        { plate: 1.25, count: 1 },
      ],
      remainder: 0,
      loadable: 137.5,
    });
  });

  it("supports 15 kg and 35 lb light bars", () => {
    expect(platesInKit(55, "kg", { barWeight: LIGHT_BAR_KG })).toEqual({
      bar: 15,
      perSide: [{ plate: 20, count: 1 }],
      remainder: 0,
      loadable: 55,
    });
    expect(
      platesInKit(lbToKg(125), "lbs", { barWeight: LIGHT_BAR_LB })
    ).toEqual({
      bar: 35,
      perSide: [{ plate: 45, count: 1 }],
      remainder: 0,
      loadable: 125,
    });
  });

  it("picks the strictly closer loadable plate weight (floor or ceil) in nearestPlatesInKit", () => {
    // 61 kg is 1 kg from 60 vs 1.5 kg from 62.5 -> 60 kg
    expect(nearestPlatesInKit(61, "kg")).toMatchObject({
      loadable: 60,
      delta: 1,
      roundedUp: false,
    });
    // 62 kg is 0.5 kg from 62.5 vs 2 kg from 60 -> 62.5 kg
    expect(nearestPlatesInKit(62, "kg")).toMatchObject({
      loadable: 62.5,
      delta: 0.5,
      roundedUp: true,
    });
    // 139 lb is 1 lb from 140 lb vs 4 lb from 135 lb -> 140 lb
    expect(nearestPlatesInKit(lbToKg(139), "lbs")).toMatchObject({
      loadable: 140,
      delta: 1,
      roundedUp: true,
    });
    // Exact load -> delta 0
    expect(nearestPlatesInKit(100, "kg")).toMatchObject({
      loadable: 100,
      delta: 0,
      roundedUp: false,
    });
  });
});

describe("reverse plate builder helpers", () => {
  it("returns canonical denominations for kg/lb and smallPlates", () => {
    expect(plateKitDenominations("kg", false)).toEqual([
      25, 20, 15, 10, 5, 2.5, 1.25,
    ]);
    expect(plateKitDenominations("kg", true)).toContain(0.625);
    expect(plateKitDenominations("lbs", false)).toEqual([
      45, 35, 25, 10, 5, 2.5,
    ]);
    expect(plateKitDenominations("lbs", true)).toContain(1.25);
  });

  it("adds and removes plates in descending order and computes total weight", () => {
    let stack = addPlatePerSide([], 10);
    stack = addPlatePerSide(stack, 20);
    stack = addPlatePerSide(stack, 20);
    stack = addPlatePerSide(stack, 2.5);
    expect(stack).toEqual([
      { plate: 20, count: 2 },
      { plate: 10, count: 1 },
      { plate: 2.5, count: 1 },
    ]);
    expect(barbellTotalFromPlates(20, stack)).toBe(125);

    stack = removePlatePerSide(stack, 20);
    expect(stack).toEqual([
      { plate: 20, count: 1 },
      { plate: 10, count: 1 },
      { plate: 2.5, count: 1 },
    ]);
    expect(barbellTotalFromPlates(20, stack)).toBe(85);

    stack = removePlatePerSide(stack, 10);
    expect(stack).toEqual([
      { plate: 20, count: 1 },
      { plate: 2.5, count: 1 },
    ]);
    expect(barbellTotalFromPlates(20, stack)).toBe(65);
  });
});

describe("plateChange", () => {
  const side = (...plates: [number, number][]) =>
    plates.map(([plate, count]) => ({ plate, count }));
  const said = (from: ReturnType<typeof side>, to: ReturnType<typeof side>) =>
    plateChangeText(plateChange(from, to), "kg");

  it("names what goes on and comes off one side, heaviest first", () => {
    expect(plateChange(side([25, 1], [5, 1]), side([25, 2], [10, 1]))).toEqual({
      add: side([25, 1], [10, 1]),
      remove: side([5, 1]),
    });
  });

  it.each([
    [side([25, 1]), side([25, 1], [2.5, 1]), "Add 2.5 kg each side"],
    [side(), side([20, 2], [2.5, 1]), "Add 2 × 20 and 2.5 kg each side"],
    [side([20, 1], [5, 1]), side([20, 1]), "Take 5 kg off each side"],
    [side([20, 1]), side([25, 1]), "Swap 20 for 25 kg each side"],
    [side([20, 1]), side([20, 1]), "Same plates"],
  ])("says the change in words", (from, to, words) => {
    expect(said(from, to)).toBe(words);
  });

  /* The change is for the lifter's hands: done to the first side, it has to
     make the second. */
  it("makes one side into the other, whatever is on them", () => {
    const from = side([25, 3], [10, 1], [1.25, 2]);
    const to = side([20, 2], [10, 1], [2.5, 1]);
    const { add, remove } = plateChange(from, to);
    let now: { plate: number; count: number }[] = from;
    for (const { plate, count } of remove)
      for (let i = 0; i < count; i++) now = removePlatePerSide(now, plate);
    for (const { plate, count } of add)
      for (let i = 0; i < count; i++) now = addPlatePerSide(now, plate);
    expect(now).toEqual(to);
  });
});
