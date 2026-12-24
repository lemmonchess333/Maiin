// Written by `npm run website:plans` from the app's own planner. Do not edit.

import type { PlanKey, SitePlanFacts } from "./types";

/** Each plan in a line, without its weeks. */
export const PLAN_FACTS: Readonly<Record<PlanKey, SitePlanFacts>> = {
  "5k": {
    key: "5k",
    race: "5K",
    weeks: 8,
    runsAWeek: 3,
    liftsAWeek: 2,
    firstLongKm: 8,
    longestKm: 10,
    raceDate: "2027-02-28",
    free: "whole",
    km: [16.9, 18.3, 18.8, 18, 19.9, 24.2, 13.9, 13.7],
    longKm: [8, 8, 8, 6, 8, 10, 0, 0],
  },
  "10k": {
    key: "10k",
    race: "10K",
    weeks: 10,
    runsAWeek: 3,
    liftsAWeek: 2,
    firstLongKm: 8,
    longestKm: 12,
    raceDate: "2027-03-14",
    free: "whole",
    km: [16.9, 18.3, 18.8, 18, 21, 25, 25.8, 27.3, 15.4, 18.7],
    longKm: [8, 8, 8, 6, 10, 10, 10, 12, 0, 0],
  },
  half: {
    key: "half",
    race: "Half marathon",
    weeks: 12,
    runsAWeek: 4,
    liftsAWeek: 2,
    firstLongKm: 8,
    longestKm: 18,
    raceDate: "2027-03-28",
    free: "first-week",
    km: [
      19.8, 23.1, 25.2, 23.1, 29.1, 33.8, 36.2, 31.1, 38.9, 24.6, 18.9, 32.7,
    ],
    longKm: [8, 10, 12, 10, 14, 16, 16, 14, 18, 10, 0, 0],
  },
  marathon: {
    key: "marathon",
    race: "Marathon",
    weeks: 16,
    runsAWeek: 4,
    liftsAWeek: 2,
    firstLongKm: 8,
    longestKm: 24,
    raceDate: "2027-04-25",
    free: "first-week",
    km: [
      19.8, 23.1, 25.2, 23.1, 28.7, 31.7, 34.7, 35.2, 39.4, 41.5, 44.9, 45,
      36.1, 30.7, 19.5, 53.8,
    ],
    longKm: [8, 10, 12, 10, 14, 16, 18, 16, 20, 22, 24, 24, 18, 14, 0, 0],
  },
};
