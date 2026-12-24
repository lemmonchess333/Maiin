import { describe, it, expect } from "vitest";
import { ANATOMY_BACK, ANATOMY_FRONT } from "@/lib/anatomyPaths";
import { JUDGEMENT_MUSCLE_ORDER } from "@/features/program/volumeModel";
import {
  JUDGEMENT_REGIONS,
  regionStates,
  sessionLooks,
  weekLooks,
} from "../muscleMapRegions";

const drawn = new Set([
  ...ANATOMY_FRONT.regions.map((r) => r.muscle),
  ...ANATOMY_BACK.regions.map((r) => r.muscle),
]);

describe("JUDGEMENT_REGIONS", () => {
  it("gives every muscle the plan judges a shape of its own", () => {
    const shapes = JUDGEMENT_MUSCLE_ORDER.map((m) => JUDGEMENT_REGIONS[m]);
    expect(new Set(shapes).size).toBe(shapes.length);
    expect([...drawn].sort()).toEqual([...shapes].sort());
  });
});

describe("sessionLooks", () => {
  it("draws the main work dark and the helpers light", () => {
    const regions = regionStates(
      sessionLooks([
        { muscle: "Hamstrings", main: 4, helping: 0 },
        { muscle: "Glutes", main: 0, helping: 4 },
      ])
    );
    expect(regions.get("hamstrings")).toEqual({ tier: "mid" });
    expect(regions.get("glutes")).toEqual({ tier: "low" });
    expect(regions.has("quads")).toBe(false);
  });

  it("tells the lats from the upper back", () => {
    const regions = regionStates(
      sessionLooks([
        { muscle: "UpperBack", main: 0, helping: 3 },
        { muscle: "Lats", main: 3, helping: 0 },
      ])
    );
    expect(regions.get("lats")).toEqual({ tier: "mid" });
    expect(regions.get("upper-back")).toEqual({ tier: "low" });
  });
});

describe("weekLooks", () => {
  it("draws on target, above and below apart, and a muscle with no sets in the body's own colour", () => {
    const regions = regionStates(
      weekLooks(
        [
          { muscle: "Chest", sets: 12, status: "optimal" },
          { muscle: "Quads", sets: 30, status: "high" },
          { muscle: "Calves", sets: 2, status: "low" },
          { muscle: "Abs", sets: 0, status: "low" },
        ],
        { judged: true }
      )
    );
    expect(regions.get("chest")).toEqual({ tier: "mid" });
    expect(regions.get("quads")).toEqual({ tier: "high" });
    expect(regions.get("calves")).toEqual({ tier: "low" });
    expect(regions.has("abs")).toBe(false);
  });

  it("judges nothing before the ranges settle: a muscle is trained or not", () => {
    const regions = regionStates(
      weekLooks(
        [
          { muscle: "Quads", sets: 30, status: "high" },
          { muscle: "Calves", sets: 2, status: "low" },
        ],
        { judged: false }
      )
    );
    expect(regions.get("quads")).toEqual({ tier: "mid" });
    expect(regions.get("calves")).toEqual({ tier: "mid" });
  });
});
