import type { TargetExample } from "@/lib/proExamples";

/** What the pictures draw for somebody with nothing of their own yet. Each
 *  is named a sample where it carries a figure. */

export const SAMPLE_TARGET: TargetExample = {
  now: 2456,
  personal: 2336,
  weeks: [2336],
  gathered: 1,
};

export const SAMPLE_RACE_WEEKS = { week: 1, totalWeeks: 12 };

export const SAMPLE_MACROS = {
  training: { carbs: 310, fat: 65 },
  rest: { carbs: 240, fat: 96 },
};

/** Nine months of a lift, a point every three weeks or so. */
export const SAMPLE_LIFT = {
  freeFrom: "2026-07-01",
  points: [
    { day: "2026-01-05", e1rm: 62 },
    { day: "2026-01-26", e1rm: 65 },
    { day: "2026-02-16", e1rm: 64 },
    { day: "2026-03-09", e1rm: 69 },
    { day: "2026-03-30", e1rm: 72 },
    { day: "2026-04-20", e1rm: 71 },
    { day: "2026-05-11", e1rm: 76 },
    { day: "2026-06-01", e1rm: 79 },
    { day: "2026-06-22", e1rm: 78 },
    { day: "2026-07-13", e1rm: 82 },
    { day: "2026-08-03", e1rm: 85 },
    { day: "2026-08-24", e1rm: 84 },
    { day: "2026-09-14", e1rm: 89 },
  ],
};
