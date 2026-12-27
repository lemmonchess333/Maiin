import type { RaceDistance } from "./programTypes";

/**
 * The weeks after a race, by its distance (training deep dive, D10): days
 * from the race (race day is 0) before the first run, until short runs
 * give way to 30-minute ones, and until those give way to 40-minute ones;
 * the recovery ends `recoveryWeeksForDistance` weeks after the race, so a
 * 5K's and a 10K's never reach 40 minutes. A marathon is a week off, a week of two or three 20-minute runs, a week at
 * about half the build's running and a week at about three quarters, where
 * PR-E put an easy 30 on every run day from the day after.
 */
export const RECOVERY_STEPS: Record<
  RaceDistance,
  { firstRun: number; thirty: number; forty: number }
> = {
  "5k": { firstRun: 2, thirty: 4, forty: Number.POSITIVE_INFINITY },
  "10k": { firstRun: 3, thirty: 7, forty: Number.POSITIVE_INFINITY },
  half: { firstRun: 5, thirty: 11, forty: 18 },
  marathon: { firstRun: 8, thirty: 14, forty: 21 },
  /* Run26 (2): a 50K takes the marathon's steps. A 50 miler and a 100K
     wait nine days for the first run and sixteen for the 30s: after a
     166 km mountain race most of the legs' strength came back within nine
     days and all of it by sixteen (Millet et al. 2011, PLoS ONE 6:e17059).
     Tropos heuristics; the races here are shorter than that one. */
  "50k": { firstRun: 8, thirty: 14, forty: 21 },
  "50mi": { firstRun: 9, thirty: 16, forty: 23 },
  "100k": { firstRun: 9, thirty: 16, forty: 23 },
};
