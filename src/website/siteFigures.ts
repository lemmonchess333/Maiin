/**
 * The few figures a page's title, description and headline print. The page
 * table is in the first script of every page, so they are plain numbers
 * here rather than the race list or a whole plan. `sitePages.test.ts`
 * holds each to the app's own and to what `npm run website:plans` prints
 * in `data/`: change one here when that test says so.
 */

/** Races with a Space of their own (`raceSpaceDefs`), whichever edition is
 *  next: a Space stays when its race has been run. */
export const RACE_COUNT = 65;

/** How many weeks the example runner's plan to each race has: the four
 *  plans the race plan pages print (`data/planFacts.ts`). */
export const PLAN_WEEKS = {
  "5k": 8,
  "10k": 10,
  half: 12,
  marathon: 16,
} as const;
