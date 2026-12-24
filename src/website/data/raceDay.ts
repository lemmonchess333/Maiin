// Written by `npm run website:plans` from the app's own planner. Do not edit.

import type { SiteRaceDay } from "./types";

/** The app’s plan for race day at the times it predicts: the 10K with a faster finish, the half at an even pace with its gels. */
export const RACE_DAY: Readonly<Record<"10k" | "half", SiteRaceDay>> = {
  "10k": {
    distanceKm: 10,
    targetS: 3300,
    pacing: "negative",
    firstHalfS: 1666,
    secondHalfS: 1634,
    splits: [
      { label: "2 km", km: 2, paceS: 335, atS: 671 },
      { label: "4 km", km: 4, paceS: 333, atS: 1336 },
      { label: "6 km", km: 6, paceS: 330, atS: 1996 },
      { label: "8 km", km: 8, paceS: 327, atS: 2651 },
      { label: "Finish", km: 10, paceS: 325, atS: 3300 },
    ],
    gels: [],
  },
  half: {
    distanceKm: 21.0975,
    targetS: 7281,
    pacing: "even",
    firstHalfS: 3641,
    secondHalfS: 3640,
    splits: [
      { label: "5 km", km: 5, paceS: 345, atS: 1726 },
      { label: "10 km", km: 10, paceS: 345, atS: 3451 },
      { label: "15 km", km: 15, paceS: 345, atS: 5177 },
      { label: "20 km", km: 20, paceS: 345, atS: 6902 },
      { label: "Finish", km: 21.0975, paceS: 345, atS: 7281 },
    ],
    gels: [
      { km: 5.2, atS: 1800 },
      { km: 10.4, atS: 3600 },
      { km: 15.6, atS: 5400 },
    ],
  },
};
