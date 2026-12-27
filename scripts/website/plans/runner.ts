/**
 * The one runner every figure on troposfit.com belongs to. These are answers
 * a person gives the app at setup; everything else the site prints is what
 * the app made of them.
 *
 * Why 9 km and 140 minutes: the first weeks' long runs are sized from the
 * longest recent run, on rungs of 2 km. At this runner's easy pace 8 km takes
 * 55 min 28 s, so someone who had run 8 km and said "55 minutes" starts a
 * rung lower, at 6 km, and stays there for four weeks. With 9 km behind them
 * the plan opens at 8 km and climbs, which is what a person who has raced 10K
 * in 55:00 would expect to see, and week 1 is never the longest of the first
 * three (`printPlans.test.ts` checks it).
 */
export const RUNNER = {
  weightKg: 65,
  heightCm: 168,
  age: 34,
  /** Setup asks for the longest recent run and the minutes of a usual week. */
  longestRunKm: 9,
  weeklyMinutes: 140,
} as const;

/** The last 10K: 55:00. */
export const TEN_K_S = 55 * 60;

/** The plan's first day, a Monday. */
export const START = "2027-01-04";

/** "Thursdays are always busy", and Sunday off: Mon Tue Wed Fri Sat. */
export const TRAINING_DAYS = [1, 2, 3, 5, 6] as const;

/** The week the site tells. */
export const TOLD_WEEK = 6;
