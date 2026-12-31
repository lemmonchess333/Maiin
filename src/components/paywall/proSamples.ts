import type { TargetExample } from "@/lib/proExamples";

/** What the pictures draw for somebody with nothing of their own yet. Each
 *  is named a sample where it carries a figure. */

/** Somebody losing weight at 500 kcal under what they burn, whose weight
 *  stood still for two weeks at 2,456 kcal: that is what they burn, so their
 *  target is 1,956, and the first week takes the 150 kcal the weekly cap
 *  allows (`proSamples.test.ts` works it out with the engine). */
export const SAMPLE_TARGET: TargetExample = {
  now: 2456,
  personal: 1956,
  weeks: [2306],
  gathered: 1,
};

/** Twelve weeks of a score, and what the last one is made of. */
export const SAMPLE_SCORE = {
  score: 71,
  weeks: [48, 52, 57, 55, 61, 58, 64, 66, 60, 67, 69, 71],
  parts: { lift: 74, run: 66, recovery: 72, adherence: 80 },
};

/** A 25-minute 5K, and what the engine makes of it over the other three
 *  distances (`proSamples.test.ts` works them out). */
export const SAMPLE_RACE_TIMES: readonly { race: string; seconds: number }[] = [
  { race: "5K", seconds: 1500 },
  { race: "10K", seconds: 3127 },
  { race: "Half marathon", seconds: 6900 },
  { race: "Marathon", seconds: 14387 },
];

export const SAMPLE_RACE_WEEKS = { week: 1, totalWeeks: 12 };

export const SAMPLE_MACROS = {
  training: { carbs: 310, fat: 65 },
  rest: { carbs: 240, fat: 96 },
};

/** Nine months of a lift, a point every three weeks or so. */
export const SAMPLE_LIFT = {
  freeFrom: "2026-07-01",
  points: [
    { day: "2026-01-05", value: 62 },
    { day: "2026-01-26", value: 65 },
    { day: "2026-02-16", value: 64 },
    { day: "2026-03-09", value: 69 },
    { day: "2026-03-30", value: 72 },
    { day: "2026-04-20", value: 71 },
    { day: "2026-05-11", value: 76 },
    { day: "2026-06-01", value: 79 },
    { day: "2026-06-22", value: 78 },
    { day: "2026-07-13", value: 82 },
    { day: "2026-08-03", value: 85 },
    { day: "2026-08-24", value: 84 },
    { day: "2026-09-14", value: 89 },
  ],
};
