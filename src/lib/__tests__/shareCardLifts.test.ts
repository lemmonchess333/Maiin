import { describe, expect, it } from "vitest";
import { shareCardLifts } from "../shareCard/liftRows";

const row = (
  name: string,
  bestWeight = 40,
  bestReps = 8,
  repUnit = "reps"
) => ({
  name,
  bestWeight,
  bestReps,
  repUnit,
});

describe("shareCardLifts", () => {
  it("names the new bests first, then the rest in the order done", () => {
    const lifts = shareCardLifts(
      [row("Row"), row("Pulldown"), row("Curl")],
      ["Curl"]
    );
    expect(lifts.map((l) => l.name)).toEqual(["Curl", "Row", "Pulldown"]);
    expect(lifts.map((l) => !!l.best)).toEqual([true, false, false]);
  });

  it("stops at four and leaves out an exercise with no set done", () => {
    const lifts = shareCardLifts([
      row("Skipped", 0, 0),
      ...["A", "B", "C", "D", "E"].map((name) => row(name)),
    ]);
    expect(lifts.map((l) => l.name)).toEqual(["A", "B", "C", "D"]);
  });

  it("marks a hold as timed and keeps a bodyweight set at no load", () => {
    expect(shareCardLifts([row("Plank", 0, 45, "seconds")])).toEqual([
      { name: "Plank", weightKg: 0, reps: 45, timed: true },
    ]);
  });
});
