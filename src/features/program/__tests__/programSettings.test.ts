/**
 * Small plates put away mid-plan (engine audit, 30 November 2026, S13):
 * every weight a barbell or a belt is to lift comes down onto the plates
 * left, never heavier, a barbell never under the bar, and nothing else
 * moves. The server's reducer does the same (`loadKit.cross.test.ts`).
 */
import { describe, expect, it } from "vitest";
import { EXERCISES, getExerciseById } from "@/lib/exercises";
import { barWeight, loadGridFor, loadsOnPlates } from "../loadSteps";
import { smallPlatesPutAway, withProgramSettings } from "../programSettings";
import type { ProgramState, WorkoutDay } from "../programTypes";

const UNITS = ["kg", "lbs"] as const;
const onKit = (id: string, kg: number, unit: "kg" | "lbs") =>
  Math.abs(loadGridFor(id, false, unit).nearest(kg) - kg) < 1e-6;

/** One day holding every catalogue lift at this weight. */
const everyLiftAt = (weight: (id: string) => number): WorkoutDay[] =>
  [
    {
      dayName: "Every lift",
      exercises: EXERCISES.map((e, i) => ({
        name: e.name,
        exerciseId: e.id,
        instanceId: `i-${i}`,
        sets: 3,
        reps: 8,
        weight: weight(e.id),
      })),
    },
  ] as unknown as WorkoutDay[];

describe("small plates put away", () => {
  it("leaves every barbell and belt weight on the plates, never heavier, a barbell on the bar", () => {
    const problems: string[] = [];
    for (const unit of UNITS) {
      for (let step = 0; step <= 160; step++) {
        // Every small-plate weight from nothing to 200 kg, or about 440 lb.
        const small = (id: string) =>
          loadGridFor(id, true, unit).above(0) * step;
        const before = everyLiftAt(small);
        const [day] = smallPlatesPutAway(before, unit);
        day.exercises.forEach((ex, i) => {
          const was = before[0].exercises[i].weight;
          const id = ex.exerciseId;
          if (!loadsOnPlates(id)) {
            if (ex.weight !== was) problems.push(`${id} moved off plates`);
            return;
          }
          const barbell = getExerciseById(id)?.equipment === "Barbell";
          // A barbell under the bar stays as it is (Pgm8 L15); no plan
          // seeds one there.
          if (barbell && was < barWeight(unit) - 1e-9) {
            if (ex.weight !== was) problems.push(`${id} moved under the bar`);
            return;
          }
          if (!onKit(id, ex.weight, unit))
            problems.push(`${unit} ${id} ${was} → ${ex.weight} off the plates`);
          if (ex.weight > was + 1e-9)
            problems.push(`${unit} ${id} ${was} → ${ex.weight} heavier`);
          if (barbell && ex.weight < barWeight(unit) - 1e-9)
            problems.push(`${unit} ${id} ${was} → ${ex.weight} under the bar`);
        });
      }
    }
    expect(problems).toEqual([]);
  });

  it("moves the weight a lighter week comes back to, and a lowered lift's way back", () => {
    const [day] = smallPlatesPutAway(
      [
        {
          dayName: "Push",
          exercises: [
            {
              name: "Bench Press",
              exerciseId: "bench-press",
              instanceId: "i-a",
              sets: 3,
              reps: 8,
              weight: 56.25,
              preDeloadWeight: 63.75,
              lowered: {
                exerciseId: "bench-press",
                from: 61.25,
                unit: "kg",
                target: 8,
              },
            },
          ],
        },
      ] as unknown as WorkoutDay[],
      "kg"
    );
    expect(day.exercises[0]).toMatchObject({
      weight: 55,
      preDeloadWeight: 62.5,
      lowered: { from: 60 },
    });
  });
});

describe("a settings change", () => {
  const plan = (settings: ProgramState["settings"]) =>
    ({
      settings,
      workouts: everyLiftAt((id) => (id === "bench-press" ? 61.25 : 0)),
    }) as unknown as ProgramState;
  const bench = (state: ProgramState) =>
    state.workouts[0].exercises.find((e) => e.exerciseId === "bench-press")!
      .weight;

  it("moves the plan only when small plates are put away", () => {
    const on = { autoProgression: true, smallPlates: true };
    const off = { autoProgression: true, smallPlates: false };
    expect(bench(withProgramSettings(plan(on), off))).toBe(60);
    expect(bench(withProgramSettings(plan(on), on))).toBe(61.25);
    expect(bench(withProgramSettings(plan(off), on))).toBe(61.25);
    expect(
      bench(withProgramSettings(plan(on), { ...on, autoProgression: false }))
    ).toBe(61.25);
  });

  it("moves no weight for a unit switch (Lift18)", () => {
    const kg = { autoProgression: true, smallPlates: false };
    expect(
      bench(withProgramSettings(plan(kg), { ...kg, loadUnit: "lbs" }))
    ).toBe(61.25);
  });
});
