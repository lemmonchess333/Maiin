import { describe, it, expect } from "vitest";
import {
  resolveAthleteMicroTargets,
  resolveMicroTargets,
} from "../microTargets";

describe("resolveMicroTargets", () => {
  it("returns fiber (goal), sugar (limit), sodium (limit) in order", () => {
    const t = resolveMicroTargets("male");
    expect(t.map((m) => m.key)).toEqual(["fiber", "sugar", "sodium"]);
    expect(t.find((m) => m.key === "fiber")?.kind).toBe("goal");
    expect(t.find((m) => m.key === "sugar")?.kind).toBe("limit");
    expect(t.find((m) => m.key === "sodium")?.kind).toBe("limit");
  });

  // With no sex stored the goal is the midpoint of 38 and 25 (owner, 22
  // November 2026; `figureForSex`), 31.5 rounded as sugar is. It was 30.
  it("varies fiber goal by sex, the midpoint, 32, when unknown", () => {
    expect(
      resolveMicroTargets("male").find((m) => m.key === "fiber")?.target
    ).toBe(38);
    expect(
      resolveMicroTargets("female").find((m) => m.key === "fiber")?.target
    ).toBe(25);
    expect(
      resolveMicroTargets(undefined).find((m) => m.key === "fiber")?.target
    ).toBe(32);
  });

  it("uses a fixed sodium reference + a 2000-cal sugar fallback when no calorie target", () => {
    for (const sex of ["male", "female", undefined] as const) {
      const t = resolveMicroTargets(sex);
      const sodium = t.find((m) => m.key === "sodium")!;
      const sugar = t.find((m) => m.key === "sugar")!;
      expect(sodium.target).toBe(2300);
      expect(sodium.unit).toBe("mg");
      // 15% of the 2000-cal fallback ÷ 4 kcal/g = 75 g.
      expect(sugar.target).toBe(75);
      expect(sugar.unit).toBe("g");
    }
  });

  it("scales the sugar guide to 15% of the calorie target", () => {
    const sugarFor = (cals: number) =>
      resolveMicroTargets("male", cals).find((m) => m.key === "sugar")!.target;
    expect(sugarFor(2000)).toBe(75); // 300 kcal / 4
    expect(sugarFor(2200)).toBe(83); // 82.5 → 83
    expect(sugarFor(3400)).toBe(128); // 127.5 → 128
    // A missing / non-positive target falls back to the 2000-cal reference.
    expect(sugarFor(0)).toBe(75);
  });
});

describe("resolveAthleteMicroTargets by age (G2)", () => {
  const goals = (sex?: "male" | "female", age?: number) => {
    const all = resolveAthleteMicroTargets(sex, 2000, age);
    const of = (key: string) => all.find((m) => m.key === key)!.target;
    return [of("iron"), of("calcium"), of("magnesium")];
  };

  it("follows the reference table's rows for women", () => {
    expect(goals("female", 18)).toEqual([18, 1000, 310]);
    expect(goals("female", 30)).toEqual([18, 1000, 310]);
    expect(goals("female", 31)).toEqual([18, 1000, 320]);
    expect(goals("female", 50)).toEqual([18, 1000, 320]);
    expect(goals("female", 51)).toEqual([8, 1200, 320]);
    expect(goals("female", 80)).toEqual([8, 1200, 320]);
  });

  it("follows them for men", () => {
    expect(goals("male", 30)).toEqual([8, 1000, 400]);
    expect(goals("male", 31)).toEqual([8, 1000, 420]);
    expect(goals("male", 50)).toEqual([8, 1000, 420]);
    expect(goals("male", 51)).toEqual([8, 1000, 420]);
    expect(goals("male", 70)).toEqual([8, 1000, 420]);
    expect(goals("male", 71)).toEqual([8, 1200, 420]);
  });

  it("takes the midpoint with no sex given, and the youngest row with no age", () => {
    expect(goals(undefined, 55)).toEqual([8, 1100, 370]);
    expect(goals("female")).toEqual([18, 1000, 310]);
    expect(goals("male")).toEqual([8, 1000, 400]);
    expect(goals()).toEqual([13, 1000, 355]);
  });
});
