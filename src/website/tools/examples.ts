/**
 * The four calculators' worked examples, written out for the page that
 * leads to them, so it does not bring the app's sums along to print eleven
 * figures. `examples.test.ts` works each out again.
 */
export const EXAMPLES = {
  pace: {
    time: "55:00",
    /** Seconds a kilometre, faster then slower. */
    runs: [
      { name: "Easy", band: [391, 440] },
      { name: "Marathon", band: [343, 357] },
      { name: "Tempo", band: [334, 340] },
      { name: "Intervals", band: [301, 309] },
    ],
  },
  max: { weight: 80, reps: 5 },
  calories: {
    cm: 175,
    kg: 70,
    kcal: 2427,
    macros: [
      { name: "Protein", grams: 140, kcal: 560 },
      { name: "Carbs", grams: 316, kcal: 1264 },
      { name: "Fat", grams: 67, kcal: 603 },
    ],
  },
  plates: { kg: 82.5, perSide: [25, 5, 1.25] },
} as const;
