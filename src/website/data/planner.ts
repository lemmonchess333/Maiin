// Written by `npm run website:plans` from the app's own planner. Do not edit.

import type { PlanKey, PlannerWeek } from "./types";

/** Week 6 for each race and number of lifts. */
export const PLANNER: Readonly<
  Record<PlanKey, Readonly<Record<0 | 2 | 3 | 4, PlannerWeek>>>
> = {
  "5k": {
    "0": {
      week: 6,
      start: "2027-02-08",
      km: 24.2,
      runMinutes: 159,
      liftMinutes: 0,
      runs: 3,
      lifts: 0,
      days: [
        {
          key: "mon",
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
          key: "tue",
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
          key: "wed",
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
              name: "Long 10 km",
              short: "Long 10",
              line: "69 min",
              minutes: 69,
              km: 10,
            },
          ],
        },
      ],
    },
    "2": {
      week: 6,
      start: "2027-02-08",
      km: 24.2,
      runMinutes: 159,
      liftMinutes: 80,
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
    "3": {
      week: 6,
      start: "2027-02-08",
      km: 24.2,
      runMinutes: 159,
      liftMinutes: 127,
      runs: 3,
      lifts: 3,
      days: [
        {
          key: "mon",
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
          key: "tue",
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
          key: "wed",
          sessions: [
            {
              kind: "lift",
              name: "Full Body C",
              short: "Full C",
              line: "40 min",
              minutes: 40,
              sets: 10,
            },
          ],
        },
        {
          key: "thu",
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
          key: "fri",
          sessions: [
            {
              kind: "lift",
              name: "Full Body A",
              short: "Full A",
              line: "42 min",
              minutes: 42,
              sets: 10,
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
              name: "Long 10 km",
              short: "Long 10",
              line: "69 min",
              minutes: 69,
              km: 10,
            },
          ],
        },
      ],
    },
    "4": {
      week: 6,
      start: "2027-02-08",
      km: 24.2,
      runMinutes: 159,
      liftMinutes: 160,
      runs: 3,
      lifts: 4,
      days: [
        {
          key: "mon",
          sessions: [
            {
              kind: "lift",
              name: "Upper A",
              short: "Upper A",
              line: "38 min",
              minutes: 38,
              sets: 10,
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
              kind: "lift",
              name: "Lower A",
              short: "Lower A",
              line: "39 min",
              minutes: 39,
              sets: 10,
            },
          ],
        },
        {
          key: "fri",
          sessions: [
            {
              kind: "lift",
              name: "Upper B",
              short: "Upper B",
              line: "38 min",
              minutes: 38,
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
              kind: "lift",
              name: "Lower B",
              short: "Lower B",
              line: "45 min",
              minutes: 45,
              sets: 10,
            },
          ],
        },
      ],
    },
  },
  "10k": {
    "0": {
      week: 6,
      start: "2027-02-08",
      km: 25,
      runMinutes: 164,
      liftMinutes: 0,
      runs: 3,
      lifts: 0,
      days: [
        {
          key: "mon",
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
          key: "tue",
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
          key: "wed",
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
              name: "Long 10 km",
              short: "Long 10",
              line: "69 min",
              minutes: 69,
              km: 10,
            },
          ],
        },
      ],
    },
    "2": {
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
    "3": {
      week: 6,
      start: "2027-02-08",
      km: 25,
      runMinutes: 164,
      liftMinutes: 154,
      runs: 3,
      lifts: 3,
      days: [
        {
          key: "mon",
          sessions: [
            {
              kind: "lift",
              name: "Full Body B",
              short: "Full B",
              line: "53 min",
              minutes: 53,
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
              kind: "lift",
              name: "Full Body C",
              short: "Full C",
              line: "48 min",
              minutes: 48,
              sets: 13,
            },
          ],
        },
        {
          key: "thu",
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
          key: "fri",
          sessions: [
            {
              kind: "lift",
              name: "Full Body A",
              short: "Full A",
              line: "53 min",
              minutes: 53,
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
              name: "Long 10 km",
              short: "Long 10",
              line: "69 min",
              minutes: 69,
              km: 10,
            },
          ],
        },
      ],
    },
    "4": {
      week: 6,
      start: "2027-02-08",
      km: 25,
      runMinutes: 164,
      liftMinutes: 211,
      runs: 3,
      lifts: 4,
      days: [
        {
          key: "mon",
          sessions: [
            {
              kind: "lift",
              name: "Upper A",
              short: "Upper A",
              line: "57 min",
              minutes: 57,
              sets: 17,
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
              kind: "lift",
              name: "Lower A",
              short: "Lower A",
              line: "45 min",
              minutes: 45,
              sets: 12,
            },
          ],
        },
        {
          key: "fri",
          sessions: [
            {
              kind: "lift",
              name: "Upper B",
              short: "Upper B",
              line: "60 min",
              minutes: 60,
              sets: 18,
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
              kind: "lift",
              name: "Lower B",
              short: "Lower B",
              line: "49 min",
              minutes: 49,
              sets: 12,
            },
          ],
        },
      ],
    },
  },
  half: {
    "0": {
      week: 6,
      start: "2027-02-08",
      km: 33.8,
      runMinutes: 226,
      liftMinutes: 0,
      runs: 4,
      lifts: 0,
      days: [
        {
          key: "mon",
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
          key: "tue",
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
          key: "wed",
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
              name: "Long 16 km",
              short: "Long 16",
              line: "111 min",
              minutes: 111,
              km: 16,
            },
          ],
        },
      ],
    },
    "2": {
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
              name: "4 × 1K",
              short: "4 × 1K",
              line: "5:01 to 5:09 /km",
              minutes: 45,
              km: 7.7,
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
              name: "Long 16 km",
              short: "Long 16",
              line: "111 min",
              minutes: 111,
              km: 16,
            },
          ],
        },
      ],
    },
    "3": {
      week: 6,
      start: "2027-02-08",
      km: 33.8,
      runMinutes: 226,
      liftMinutes: 154,
      runs: 4,
      lifts: 3,
      days: [
        {
          key: "mon",
          sessions: [
            {
              kind: "lift",
              name: "Full Body B",
              short: "Full B",
              line: "53 min",
              minutes: 53,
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
              kind: "lift",
              name: "Full Body C",
              short: "Full C",
              line: "48 min",
              minutes: 48,
              sets: 13,
            },
          ],
        },
        {
          key: "thu",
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
          key: "fri",
          sessions: [
            {
              kind: "lift",
              name: "Full Body A",
              short: "Full A",
              line: "53 min",
              minutes: 53,
              sets: 14,
            },
          ],
        },
        {
          key: "sat",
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
          key: "sun",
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
      ],
    },
    "4": {
      week: 6,
      start: "2027-02-08",
      km: 33.8,
      runMinutes: 226,
      liftMinutes: 211,
      runs: 4,
      lifts: 4,
      days: [
        {
          key: "mon",
          sessions: [
            {
              kind: "lift",
              name: "Upper B",
              short: "Upper B",
              line: "60 min",
              minutes: 60,
              sets: 18,
            },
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
          key: "tue",
          sessions: [
            {
              kind: "lift",
              name: "Lower B",
              short: "Lower B",
              line: "49 min",
              minutes: 49,
              sets: 12,
            },
          ],
        },
        {
          key: "wed",
          sessions: [
            {
              kind: "lift",
              name: "Upper A",
              short: "Upper A",
              line: "57 min",
              minutes: 57,
              sets: 17,
            },
          ],
        },
        {
          key: "thu",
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
          key: "fri",
          sessions: [
            {
              kind: "lift",
              name: "Lower A",
              short: "Lower A",
              line: "45 min",
              minutes: 45,
              sets: 12,
            },
          ],
        },
        {
          key: "sat",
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
          key: "sun",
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
      ],
    },
  },
  marathon: {
    "0": {
      week: 6,
      start: "2027-02-08",
      km: 31.7,
      runMinutes: 216,
      liftMinutes: 0,
      runs: 4,
      lifts: 0,
      days: [
        {
          key: "mon",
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
          key: "tue",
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
              name: "Long 16 km",
              short: "Long 16",
              line: "111 min",
              minutes: 111,
              km: 16,
            },
          ],
        },
      ],
    },
    "2": {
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
              name: "Long 16 km",
              short: "Long 16",
              line: "111 min",
              minutes: 111,
              km: 16,
            },
          ],
        },
      ],
    },
    "3": {
      week: 6,
      start: "2027-02-08",
      km: 31.7,
      runMinutes: 216,
      liftMinutes: 154,
      runs: 4,
      lifts: 3,
      days: [
        {
          key: "mon",
          sessions: [
            {
              kind: "lift",
              name: "Full Body B",
              short: "Full B",
              line: "53 min",
              minutes: 53,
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
              kind: "lift",
              name: "Full Body C",
              short: "Full C",
              line: "48 min",
              minutes: 48,
              sets: 13,
            },
          ],
        },
        {
          key: "thu",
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
          key: "fri",
          sessions: [
            {
              kind: "lift",
              name: "Full Body A",
              short: "Full A",
              line: "53 min",
              minutes: 53,
              sets: 14,
            },
          ],
        },
        {
          key: "sat",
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
          key: "sun",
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
      ],
    },
    "4": {
      week: 6,
      start: "2027-02-08",
      km: 31.7,
      runMinutes: 216,
      liftMinutes: 211,
      runs: 4,
      lifts: 4,
      days: [
        {
          key: "mon",
          sessions: [
            {
              kind: "lift",
              name: "Upper B",
              short: "Upper B",
              line: "60 min",
              minutes: 60,
              sets: 18,
            },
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
          key: "tue",
          sessions: [
            {
              kind: "lift",
              name: "Lower B",
              short: "Lower B",
              line: "49 min",
              minutes: 49,
              sets: 12,
            },
          ],
        },
        {
          key: "wed",
          sessions: [
            {
              kind: "lift",
              name: "Upper A",
              short: "Upper A",
              line: "57 min",
              minutes: 57,
              sets: 17,
            },
          ],
        },
        {
          key: "thu",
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
          key: "fri",
          sessions: [
            {
              kind: "lift",
              name: "Lower A",
              short: "Lower A",
              line: "45 min",
              minutes: 45,
              sets: 12,
            },
          ],
        },
        {
          key: "sat",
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
          key: "sun",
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
      ],
    },
  },
};

/** Week 6 for the same runner with no race and no running. */
export const LIFTING_ONLY: Readonly<Record<2 | 3 | 4, PlannerWeek>> = {
  "2": {
    week: 6,
    start: "2027-02-08",
    km: 0,
    runMinutes: 0,
    liftMinutes: 115,
    runs: 0,
    lifts: 2,
    days: [
      {
        key: "mon",
        sessions: [
          {
            kind: "lift",
            name: "Full Body A",
            short: "Full A",
            line: "55 min",
            minutes: 55,
            sets: 14,
          },
        ],
      },
      {
        key: "tue",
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
        key: "wed",
        sessions: [
          {
            kind: "lift",
            name: "Full Body B",
            short: "Full B",
            line: "60 min",
            minutes: 60,
            sets: 15,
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
            kind: "rest",
            name: "Rest day",
            short: "Rest",
            line: "Keeps your streak",
            minutes: 0,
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
  "3": {
    week: 6,
    start: "2027-02-08",
    km: 0,
    runMinutes: 0,
    liftMinutes: 174,
    runs: 0,
    lifts: 3,
    days: [
      {
        key: "mon",
        sessions: [
          {
            kind: "lift",
            name: "Full Body A",
            short: "Full A",
            line: "59 min",
            minutes: 59,
            sets: 16,
          },
        ],
      },
      {
        key: "tue",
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
        key: "wed",
        sessions: [
          {
            kind: "lift",
            name: "Full Body B",
            short: "Full B",
            line: "59 min",
            minutes: 59,
            sets: 15,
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
            name: "Full Body C",
            short: "Full C",
            line: "56 min",
            minutes: 56,
            sets: 16,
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
  "4": {
    week: 6,
    start: "2027-02-08",
    km: 0,
    runMinutes: 0,
    liftMinutes: 235,
    runs: 0,
    lifts: 4,
    days: [
      {
        key: "mon",
        sessions: [
          {
            kind: "lift",
            name: "Upper B",
            short: "Upper B",
            line: "60 min",
            minutes: 60,
            sets: 18,
          },
        ],
      },
      {
        key: "tue",
        sessions: [
          {
            kind: "lift",
            name: "Lower B",
            short: "Lower B",
            line: "60 min",
            minutes: 60,
            sets: 16,
          },
        ],
      },
      {
        key: "wed",
        sessions: [
          {
            kind: "lift",
            name: "Upper A",
            short: "Upper A",
            line: "57 min",
            minutes: 57,
            sets: 17,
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
            name: "Lower A",
            short: "Lower A",
            line: "58 min",
            minutes: 58,
            sets: 17,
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
