// Written by `npm run website:plans` from the app's own planner. Do not edit.

/** The races with a Space of their own, whichever edition is next (`spaceDefs.ts`). */
export const RACES = {
  count: 65,
  countries: 15,
  byDistance: { "5k": 5, "10k": 10, half: 12, marathon: 35, ultra: 3 },
  countryNames: [
    "Australia",
    "Austria",
    "Czechia",
    "Denmark",
    "France",
    "Germany",
    "Greece",
    "Ireland",
    "Italy",
    "Japan",
    "Netherlands",
    "South Africa",
    "Spain",
    "United Kingdom",
    "United States",
  ],
} as const;
