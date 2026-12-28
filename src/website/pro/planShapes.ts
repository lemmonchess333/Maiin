// Written by pro/__tests__/planShapes.test.ts from data/. Do not edit.

/** The half marathon plan, a string a week: each day's kind of session,
 *  Monday first. */
export const HALF_PLAN = {
  runsAWeek: 4,
  liftsAWeek: 2,
  weeks: [
    "lift easy hard easy lift rest long",
    "lift easy hard easy lift rest long",
    "lift easy hard easy lift rest long",
    "lift easy hard easy lift rest long",
    "lift easy hard easy lift rest long",
    "lift easy hard easy lift rest long",
    "lift easy hard easy lift rest long",
    "lift easy hard easy lift rest long",
    "lift easy hard easy lift rest long",
    "lift easy hard easy lift rest long",
    "lift easy hard easy lift rest easy",
    "lift easy easy easy rest rest race",
  ],
} as const;

/** The told week, day by day. */
export const TOLD_WEEK = [
  { key: "mon", kind: "lift", short: "Full A" },
  { key: "tue", kind: "hard", short: "3 × 8 min" },
  { key: "wed", kind: "easy", short: "Easy 40" },
  { key: "thu", kind: "rest", short: "Rest" },
  { key: "fri", kind: "lift", short: "Full B" },
  { key: "sat", kind: "long", short: "Long 10" },
  { key: "sun", kind: "rest", short: "Rest" },
] as const;
