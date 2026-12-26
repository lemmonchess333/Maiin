/** The plate calculator says what the app says: the same plates and the same
 *  warm-up sets, at every weight a visitor can put on the bar. */
import { describe, expect, it } from "vitest";
import { warmupRamp } from "@/features/program/warmupRamp";
import { kgToLb, lbToKg } from "@/lib/weightUnits";
import {
  PLATE_ADDRESS,
  barbellRamp,
  inUnit,
  plateAnswer,
  type PlateInputs,
} from "@/website/tools/plates";

const { example } = PLATE_ADDRESS;
const answer = (part: Partial<PlateInputs>) => {
  const got = plateAnswer({ ...example, ...part });
  if ("problem" in got) throw new Error(got.problem);
  return got;
};

describe("the plate calculator", () => {
  it("opens on 82.5 kg: 25, 5 and 1.25 a side", () => {
    const got = answer({});
    expect(got.perSide).toEqual([25, 5, 1.25]);
    expect(got.total).toBe(82.5);
    expect(got.wanted).toBeNull();
  });

  it("warms up to 100 kg for 5 as the app does", () => {
    expect(
      answer({ weight: "100" }).warmups.map((w) => [w.weight, w.reps])
    ).toEqual([
      [20, 10],
      [50, 5],
      [70, 3],
      [85, 2],
    ]);
  });

  it("gives the app's own warm-up sets, in kg and in lb", () => {
    for (let reps = 1; reps <= 12; reps++) {
      for (let kg = 15; kg <= 300; kg += 1.25)
        expect(barbellRamp(kg, reps, "kg"), `${kg} kg × ${reps}`).toEqual(
          warmupRamp(kg, "Barbell", reps, "kg")
        );
      for (let lb = 35; lb <= 700; lb += 2.5)
        expect(barbellRamp(lb, reps, "lbs"), `${lb} lb × ${reps}`).toEqual(
          warmupRamp(lbToKg(lb), "Barbell", reps, "lbs").map((set) => ({
            weight: Math.round(kgToLb(set.weight) * 100) / 100,
            reps: set.reps,
          }))
        );
    }
  });

  it("says the nearest weight when the plates cannot make the one typed", () => {
    expect(answer({ weight: "81" })).toMatchObject({ total: 80, wanted: 81 });
    expect(answer({ weight: "82" })).toMatchObject({ total: 82.5, wanted: 82 });
    // With small plates a side gains 0.625 kg.
    expect(answer({ weight: "81.25", smallPlates: true })).toMatchObject({
      total: 81.25,
      wanted: null,
    });
  });

  it("weighs what a visitor puts on by hand", () => {
    const got = answer({
      own: [
        { plate: 20, count: 2 },
        { plate: 10, count: 1 },
      ],
    });
    expect(got.total).toBe(120);
    expect(got.perSide).toEqual([20, 20, 10]);
  });

  it("does not load a weight under the bar, or one off any bar", () => {
    expect(plateAnswer({ ...example, weight: "18" })).toEqual({
      problem: "light",
    });
    expect(plateAnswer({ ...example, weight: "18", lightBar: true })).toEqual(
      expect.objectContaining({ total: 17.5 })
    );
    expect(plateAnswer({ ...example, weight: "" })).toEqual({
      problem: "number",
    });
    expect(plateAnswer({ ...example, weight: "501" })).toEqual({
      problem: "heavy",
    });
  });

  it("keeps the bar loadable when the unit changes", () => {
    const lb = { ...example, ...inUnit(example, "lbs") };
    expect(lb.weight).toBe("180");
    expect(answer(lb).wanted).toBeNull();
  });
});
