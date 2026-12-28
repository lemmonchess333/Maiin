// Written by `npm run website:plans` from the app's own planner. Do not edit.

import type { PlanKey, PlannerWeek } from "./types";

/** Week 6 of each plan. */
export const HERO_WEEKS: Readonly<Record<PlanKey, PlannerWeek>> = {
  "5k": {
    week: 6,
    start: "2027-02-08",
    km: 24.2,
    runMinutes: 159,
    liftMinutes: 83,
    runs: 3,
    lifts: 2,
    days: [
      {
        key: "mon",
        sessions: [
          {
            kind: "lift",
            name: "Full Body A",
            short: "Full A",
            line: "38 min",
            minutes: 38,
            sets: 8,
          },
        ],
      },
      {
        key: "tue",
        sessions: [
          {
            kind: "hard",
            name: "5 × 800 m at 5K pace",
            short: "5 × 800 m",
            line: "5:18 /km",
            minutes: 40,
            km: 7,
          },
        ],
      },
      {
        key: "wed",
        sessions: [
          {
            kind: "easy",
            name: "Easy 50 min",
            short: "Easy 50",
            line: "6:31 to 7:20 /km",
            minutes: 50,
            km: 7.2,
          },
        ],
      },
      {
        key: "thu",
        sessions: [
          {
            kind: "rest",
            name: "Rest day",
            short: "Rest",
            line: "Keeps your streak",
            minutes: 0,
          },
        ],
      },
      {
        key: "fri",
        sessions: [
          {
            kind: "lift",
            name: "Full Body B",
            short: "Full B",
            line: "45 min",
            minutes: 45,
            sets: 10,
          },
        ],
      },
      {
        key: "sat",
        sessions: [
          {
            kind: "long",
            name: "Long 10 km",
            short: "Long 10",
            line: "69 min",
            minutes: 69,
            km: 10,
          },
        ],
      },
      {
        key: "sun",
        sessions: [
          {
            kind: "rest",
            name: "Rest day",
            short: "Rest",
            line: "Keeps your streak",
            minutes: 0,
          },
        ],
      },
    ],
  },
  "10k": {
    week: 6,
    start: "2027-02-08",
    km: 22.5,
    runMinutes: 150,
    liftMinutes: 110,
    runs: 3,
    lifts: 2,
    days: [
      {
        key: "mon",
        sessions: [
          {
            kind: "lift",
            name: "Full Body A",
            short: "Full A",
            line: "56 min",
            minutes: 56,
            sets: 14,
          },
        ],
      },
      {
        key: "tue",
        sessions: [
          {
            kind: "hard",
            name: "Cruise 3 × 8 min",
            short: "3 × 8 min",
            line: "5:34 to 5:40 /km",
            minutes: 41,
            km: 6.7,
          },
        ],
      },
      {
        key: "wed",
        sessions: [
          {
            kind: "easy",
            name: "Easy 40 min",
            short: "Easy 40",
            line: "6:31 to 7:20 /km",
            minutes: 40,
            km: 5.8,
          },
        ],
      },
      {
        key: "thu",
        sessions: [
          {
            kind: "rest",
            name: "Rest day",
            short: "Rest",
            line: "Keeps your streak",
            minutes: 0,
          },
        ],
      },
      {
        key: "fri",
        sessions: [
          {
            kind: "lift",
            name: "Full Body B",
            short: "Full B",
            line: "54 min",
            minutes: 54,
            sets: 13,
          },
        ],
      },
      {
        key: "sat",
        sessions: [
          {
            kind: "long",
            name: "Long 10 km",
            short: "Long 10",
            line: "69 min",
            minutes: 69,
            km: 10,
          },
        ],
      },
      {
        key: "sun",
        sessions: [
          {
            kind: "rest",
            name: "Rest day",
            short: "Rest",
            line: "Keeps your streak",
            minutes: 0,
          },
        ],
      },
    ],
  },
  half: {
    week: 6,
    start: "2027-02-08",
    km: 32.7,
    runMinutes: 221,
    liftMinutes: 110,
    runs: 4,
    lifts: 2,
    days: [
      {
        key: "mon",
        sessions: [
          {
            kind: "lift",
            name: "Full Body B",
            short: "Full B",
            line: "54 min",
            minutes: 54,
            sets: 13,
          },
        ],
      },
      {
        key: "tue",
        sessions: [
          {
            kind: "easy",
            name: "Easy 40 min",
            short: "Easy 40",
            line: "6:31 to 7:20 /km",
            minutes: 40,
            km: 5.8,
          },
        ],
      },
      {
        key: "wed",
        sessions: [
          {
            kind: "hard",
            name: "4 × 4 min",
            short: "4 × 4 min",
            line: "5:01 to 5:09 /km",
            minutes: 40,
            km: 6.6,
          },
        ],
      },
      {
        key: "thu",
        sessions: [
          {
            kind: "easy",
            name: "Easy 30 min, strides",
            short: "Easy 30",
            line: "6:31 to 7:20 /km",
            minutes: 30,
            km: 4.3,
          },
        ],
      },
      {
        key: "fri",
        sessions: [
          {
            kind: "lift",
            name: "Full Body A",
            short: "Full A",
            line: "56 min",
            minutes: 56,
            sets: 14,
          },
        ],
      },
      {
        key: "sat",
        sessions: [
          {
            kind: "rest",
            name: "Rest day",
            short: "Rest",
            line: "Keeps your streak",
            minutes: 0,
          },
        ],
      },
      {
        key: "sun",
        sessions: [
          {
            kind: "long",
            name: "Long 16 km with half marathon pace",
            short: "Long 16",
            line: "111 min",
            minutes: 111,
            km: 16,
          },
        ],
      },
    ],
  },
  marathon: {
    week: 6,
    start: "2027-02-08",
    km: 31.7,
    runMinutes: 216,
    liftMinutes: 110,
    runs: 4,
    lifts: 2,
    days: [
      {
        key: "mon",
        sessions: [
          {
            kind: "lift",
            name: "Full Body B",
            short: "Full B",
            line: "54 min",
            minutes: 54,
            sets: 13,
          },
        ],
      },
      {
        key: "tue",
        sessions: [
          {
            kind: "easy",
            name: "Easy 40 min",
            short: "Easy 40",
            line: "6:31 to 7:20 /km",
            minutes: 40,
            km: 5.8,
          },
        ],
      },
      {
        key: "wed",
        sessions: [
          {
            kind: "hard",
            name: "6 × 2 min",
            short: "6 × 2 min",
            line: "5:01 to 5:09 /km",
            minutes: 35,
            km: 5.6,
          },
        ],
      },
      {
        key: "thu",
        sessions: [
          {
            kind: "easy",
            name: "Easy 30 min, strides",
            short: "Easy 30",
            line: "6:31 to 7:20 /km",
            minutes: 30,
            km: 4.3,
          },
        ],
      },
      {
        key: "fri",
        sessions: [
          {
            kind: "lift",
            name: "Full Body A",
            short: "Full A",
            line: "56 min",
            minutes: 56,
            sets: 14,
          },
        ],
      },
      {
        key: "sat",
        sessions: [
          {
            kind: "rest",
            name: "Rest day",
            short: "Rest",
            line: "Keeps your streak",
            minutes: 0,
          },
        ],
      },
      {
        key: "sun",
        sessions: [
          {
            kind: "long",
            name: "Long 16 km with marathon pace",
            short: "Long 16",
            line: "111 min",
            minutes: 111,
            km: 16,
          },
        ],
      },
    ],
  },
};
