import type { SitePlanFacts } from "@/website/data/types";

/** A plan's longest week, in minutes: give several plans the largest of
 *  theirs and they share one scale. */
export const longestWeek = (facts: SitePlanFacts) =>
  Math.max(...facts.minutes.map((week) => week.reduce((a, b) => a + b, 0)));
