// Written by `npm run website:plans` from the app's own planner. Do not edit.

import type { PlanKey, SiteRaceDay } from "./types";

/** The app’s plan for race day at the times it predicts: the 5K and 10K with a faster finish, the half and the marathon at an even pace with their gels. */
export const RACE_DAY: Readonly<Record<PlanKey, SiteRaceDay>> = {
  "5k": {
    distanceKm: 5,
    targetS: 1583,
    pacing: "negative",
    firstHalfS: 799,
    secondHalfS: 784,
    splits: [
      { label: "1 km", km: 1, paceS: 322, atS: 322 },
      { label: "2 km", km: 2, paceS: 319, atS: 641 },
      { label: "3 km", km: 3, paceS: 317, atS: 957 },
      { label: "4 km", km: 4, paceS: 314, atS: 1271 },
      { label: "Finish", km: 5, paceS: 312, atS: 1583 },
    ],
    gels: [],
  },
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
  marathon: {
    distanceKm: 42.195,
    targetS: 15181,
    pacing: "even",
    firstHalfS: 7590,
    secondHalfS: 7591,
    splits: [
      { label: "5 km", km: 5, paceS: 360, atS: 1799 },
      { label: "10 km", km: 10, paceS: 360, atS: 3598 },
      { label: "15 km", km: 15, paceS: 360, atS: 5397 },
      { label: "20 km", km: 20, paceS: 360, atS: 7196 },
      { label: "25 km", km: 25, paceS: 360, atS: 8995 },
      { label: "30 km", km: 30, paceS: 360, atS: 10793 },
      { label: "35 km", km: 35, paceS: 360, atS: 12592 },
      { label: "40 km", km: 40, paceS: 360, atS: 14391 },
      { label: "Finish", km: 42.195, paceS: 360, atS: 15181 },
    ],
    gels: [
      { km: 4.2, atS: 1500 },
      { km: 8.3, atS: 3000 },
      { km: 12.5, atS: 4500 },
      { km: 16.7, atS: 6000 },
      { km: 20.8, atS: 7500 },
      { km: 25, atS: 9000 },
      { km: 29.2, atS: 10500 },
      { km: 33.4, atS: 12000 },
      { km: 37.5, atS: 13500 },
    ],
  },
};
