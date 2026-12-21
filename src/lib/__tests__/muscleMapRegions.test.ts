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
  it("puts every muscle the plan judges on a region the drawing has", () => {
    for (const muscle of JUDGEMENT_MUSCLE_ORDER) {
      expect(JUDGEMENT_REGIONS[muscle].length, muscle).toBeGreaterThan(0);
      for (const region of JUDGEMENT_REGIONS[muscle]) {
        expect(drawn.has(region), `${muscle} → ${region}`).toBe(true);
      }
    }
  });

  it("shares the upper back with the lats and the delts with the side delts, with no new art", () => {
    expect(JUDGEMENT_REGIONS.Lats).toEqual(["upper-back"]);
    expect(JUDGEMENT_REGIONS.UpperBack).toContain("upper-back");
    expect(JUDGEMENT_REGIONS.SideDelts).toEqual([
      "front-deltoids",
      "back-deltoids",
    ]);
    // Nothing the plan judges lights the forearms or the adductors.
    const lit = new Set(Object.values(JUDGEMENT_REGIONS).flat());
    expect(lit.has("forearm")).toBe(false);
    expect(lit.has("adductor")).toBe(false);
  });
});

describe("sessionLooks", () => {
  it("draws the main work bright and the helpers in the darker step", () => {
    const regions = regionStates(
      sessionLooks([
        { muscle: "Hamstrings", main: 4, helping: 0 },
        { muscle: "Glutes", main: 0, helping: 4 },
      ])
    );
    expect(regions.get("hamstring")).toEqual({ tier: "high" });
    expect(regions.get("gluteal")).toEqual({ tier: "low" });
    expect(regions.has("quadriceps")).toBe(false);
  });

  it("lights a shared region as main work when either muscle did it", () => {
    const regions = regionStates(
      sessionLooks([
        { muscle: "UpperBack", main: 0, helping: 3 },
        { muscle: "Lats", main: 3, helping: 0 },
      ])
    );
    expect(regions.get("upper-back")).toEqual({ tier: "high" });
    // The trapezius is the upper back's alone.
    expect(regions.get("trapezius")).toEqual({ tier: "low" });
  });
});

describe("weekLooks", () => {
  it("draws on target, above and below apart, and a muscle with no sets in the body's grey", () => {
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
    expect(regions.get("quadriceps")).toEqual({ tier: "high" });
    expect(regions.get("calves")).toEqual({ tier: "mid", faint: true });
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
    expect(regions.get("quadriceps")).toEqual({ tier: "mid" });
    expect(regions.get("calves")).toEqual({ tier: "mid" });
  });
});
