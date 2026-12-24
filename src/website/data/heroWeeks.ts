// Written by `npm run website:plans` from the app's own planner. Do not edit.

import type { PlanKey, PlannerWeek } from "./types";

/** Week 6 of each plan. */
export const HERO_WEEKS: Readonly<Record<PlanKey, PlannerWeek>> = {
  "5k": {
    week: 6,
    start: "2027-02-08",
    km: 24.2,
    runMinutes: 159,
    liftMinutes: 81,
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
            line: "35 min",
            minutes: 35,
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
            line: "46 min",
            minutes: 46,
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
    km: 25,
    runMinutes: 164,
    liftMinutes: 103,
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
            line: "49 min",
            minutes: 49,
            sets: 12,
          },
        ],
      },
      {
        key: "tue",
        sessions: [
          {
            kind: "hard",
            name: "3 × 2K at 10K pace",
            short: "3 × 2K",
            line: "5:30 /km",
            minutes: 55,
            km: 9.2,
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
    km: 33.8,
    runMinutes: 226,
    liftMinutes: 103,
    runs: 4,
    lifts: 2,
    days: [
      {
        key: "mon",
        sessions: [
          {
            kind: "lift",
            name: "Full Body A",
            short: "Full A",
            line: "49 min",
            minutes: 49,
            sets: 12,
          },
        ],
      },
      {
        key: "tue",
        sessions: [
          {
            kind: "hard",
            name: "4 × 1K",
            short: "4 × 1K",
            line: "5:01 to 5:09 /km",
            minutes: 45,
            km: 7.7,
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
            name: "Long 16 km",
            short: "Long 16",
            line: "111 min",
            minutes: 111,
            km: 16,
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
  marathon: {
    week: 6,
    start: "2027-02-08",
    km: 31.7,
    runMinutes: 216,
    liftMinutes: 103,
    runs: 4,
    lifts: 2,
    days: [
      {
        key: "mon",
        sessions: [
          {
            kind: "lift",
            name: "Full Body A",
            short: "Full A",
            line: "49 min",
            minutes: 49,
            sets: 12,
          },
        ],
      },
      {
        key: "tue",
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
            name: "Long 16 km",
            short: "Long 16",
            line: "111 min",
            minutes: 111,
            km: 16,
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
};
