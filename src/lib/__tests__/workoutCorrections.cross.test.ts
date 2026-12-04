/**
 * Parity pin between `functions/lib/workoutCorrections.js`
 * (`formatCorrectedExerciseSummary`) and `src/lib/exerciseSummary.ts`
 * (`formatExerciseSummary(..., "kg")`), so a corrected workout's feed post
 * writes the exact same kg fallback summary string as initial post creation.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import { EXERCISES } from "@/lib/exercises";
import { formatExerciseSummary } from "@/lib/exerciseSummary";

const require = createRequire(import.meta.url);
const server = require("../../../functions/lib/workoutCorrections.js") as {
  formatCorrectedExerciseSummary: (ex: {
    exerciseId?: string;
    repUnit?: "seconds";
    sets?: { reps: number; weightKg: number }[];
  }) => string;
};

describe("workoutCorrections summary ↔ exerciseSummary (kg) parity", () => {
  it("matches on empty and zero-rep edge cases", () => {
    expect(server.formatCorrectedExerciseSummary({ sets: [] })).toBe(
      formatExerciseSummary(
        { setCount: 0, targetReps: 0, targetWeightKg: 0 },
        "kg"
      )
    );
    expect(
      server.formatCorrectedExerciseSummary({
        sets: [{ reps: 0, weightKg: 0 }],
      })
    ).toBe(
      formatExerciseSummary(
        { setCount: 1, targetReps: 0, targetWeightKg: 0 },
        "kg"
      )
    );
    expect(
      server.formatCorrectedExerciseSummary({
        sets: [
          { reps: 0, weightKg: 0 },
          { reps: 0, weightKg: 0 },
          { reps: 0, weightKg: 0 },
        ],
      })
    ).toBe(
      formatExerciseSummary(
        { setCount: 3, targetReps: 0, targetWeightKg: 0 },
        "kg"
      )
    );
  });

  it("matches across every catalogue exercise for unweighted, integer, and fractional kg loads", () => {
    for (const ex of EXERCISES) {
      for (const weightKg of [0, 20, 62.5]) {
        const sets = [
          { reps: 10, weightKg },
          { reps: 10, weightKg },
          { reps: 10, weightKg },
        ];
        expect(
          server.formatCorrectedExerciseSummary({
            exerciseId: ex.id,
            sets,
          }),
          `${ex.id} @ ${weightKg} kg`
        ).toBe(
          formatExerciseSummary(
            {
              exerciseId: ex.id,
              setCount: sets.length,
              targetReps: 10,
              targetWeightKg: weightKg,
            },
            "kg"
          )
        );
      }
    }
  });
});
