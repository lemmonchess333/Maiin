// Written by `npm run website:plans` from the app's own planner. Do not edit.

import type {
  SiteExercise,
  SiteMacros,
  SitePlates,
  SiteWarmup,
  SiteWeek,
} from "./types";
export { EXAMPLE } from "./example";

/** The week the site tells, Monday to Sunday. */
export const WEEK6: SiteWeek = {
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
      date: "2027-02-08",
      sessions: [
        {
          kind: "lift",
          name: "Full Body A",
          short: "Full A",
          line: "49 min",
          minutes: 49,
          sets: 12,
          exercises: [
            {
              id: "squat",
              name: "Barbell Squat",
              sets: 3,
              reps: 8,
              kg: 52.5,
              last: [12, 12, 12],
              lastKg: 50,
            },
            {
              id: "bench-press",
              name: "Bench Press",
              sets: 4,
              reps: 8,
              kg: 37.5,
              last: [12, 12, 12, 12],
              lastKg: 35,
            },
            {
              id: "pull-ups",
              name: "Pull-Ups",
              sets: 3,
              reps: 10,
              kg: 0,
              last: [10, 9, 9],
              lastKg: 0,
            },
            {
              id: "romanian-deadlift",
              name: "Romanian Deadlift",
              sets: 2,
              reps: 8,
              kg: 42.5,
              last: [12, 12],
              lastKg: 40,
            },
          ],
        },
      ],
    },
    {
      key: "tue",
      date: "2027-02-09",
      sessions: [
        {
          kind: "hard",
          name: "3 × 2K at 10K pace",
          short: "3 × 2K",
          line: "5:30 /km",
          minutes: 55,
          km: 9.2,
          pace: [330, 330],
          steps: [
            {
              kind: "warmup",
              minutes: 10,
              km: 1.44,
              paceS: 416,
              cue: "Warm up easy.",
            },
            {
              kind: "work",
              minutes: 11,
              km: 2,
              paceS: 330,
              cue: "Rep 1 of 3. Settle in, don't over-cook it.",
            },
            {
              kind: "rest",
              minutes: 3.5,
              km: 0.5,
              paceS: 416,
              cue: "Recover.",
            },
            {
              kind: "work",
              minutes: 11,
              km: 2,
              paceS: 330,
              cue: "Rep 2 of 3.",
            },
            {
              kind: "rest",
              minutes: 3.5,
              km: 0.5,
              paceS: 416,
              cue: "Recover. One left.",
            },
            {
              kind: "work",
              minutes: 11,
              km: 2,
              paceS: 330,
              cue: "Last rep. Make it count.",
            },
            {
              kind: "cooldown",
              minutes: 5,
              km: 0.72,
              paceS: 416,
              cue: "Cool down. Nice and easy.",
            },
          ],
        },
      ],
    },
    {
      key: "wed",
      date: "2027-02-10",
      sessions: [
        {
          kind: "easy",
          name: "Easy 40 min",
          short: "Easy 40",
          line: "6:31 to 7:20 /km",
          minutes: 40,
          km: 5.8,
          pace: [391, 440],
        },
      ],
    },
    {
      key: "thu",
      date: "2027-02-11",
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
      date: "2027-02-12",
      sessions: [
        {
          kind: "lift",
          name: "Full Body B",
          short: "Full B",
          line: "54 min",
          minutes: 54,
          sets: 13,
          exercises: [
            {
              id: "deadlift",
              name: "Deadlift",
              sets: 2,
              reps: 6,
              kg: 62.5,
              last: [5, 5],
              lastKg: 62.5,
            },
            {
              id: "overhead-press",
              name: "Overhead Press",
              sets: 3,
              reps: 8,
              kg: 25,
              last: [12, 12, 12],
              lastKg: 22.5,
            },
            {
              id: "barbell-row",
              name: "Barbell Row",
              sets: 3,
              reps: 8,
              kg: 35,
              last: [12, 12, 12],
              lastKg: 32.5,
            },
            {
              id: "squat",
              name: "Barbell Squat",
              sets: 2,
              reps: 8,
              kg: 52.5,
              last: [12, 12],
              lastKg: 50,
            },
            {
              id: "db-curl",
              name: "Dumbbell Curl",
              sets: 3,
              reps: 15,
              kg: 5,
              last: [14, 14, 14],
              lastKg: 5,
            },
          ],
        },
      ],
    },
    {
      key: "sat",
      date: "2027-02-13",
      sessions: [
        {
          kind: "long",
          name: "Long 10 km",
          short: "Long 10",
          line: "69 min",
          minutes: 69,
          km: 10,
          pace: [391, 440],
        },
      ],
    },
    {
      key: "sun",
      date: "2027-02-14",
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
};

/** The week after it: "Next week is ready". */
export const WEEK7: SiteWeek = {
  week: 7,
  start: "2027-02-15",
  km: 25.8,
  runMinutes: 169,
  liftMinutes: 101,
  runs: 3,
  lifts: 2,
  days: [
    {
      key: "mon",
      date: "2027-02-15",
      sessions: [
        {
          kind: "lift",
          name: "Full Body A",
          short: "Full A",
          line: "49 min",
          minutes: 49,
          sets: 12,
          exercises: [
            { id: "squat", name: "Barbell Squat", sets: 3, reps: 9, kg: 52.5 },
            {
              id: "bench-press",
              name: "Bench Press",
              sets: 4,
              reps: 9,
              kg: 37.5,
            },
            { id: "pull-ups", name: "Pull-Ups", sets: 3, reps: 10, kg: 0 },
            {
              id: "romanian-deadlift",
              name: "Romanian Deadlift",
              sets: 2,
              reps: 9,
              kg: 42.5,
            },
          ],
        },
      ],
    },
    {
      key: "tue",
      date: "2027-02-16",
      sessions: [
        {
          kind: "hard",
          name: "5K time trial",
          short: "5K test",
          line: "By feel",
          minutes: 50,
          km: 8.6,
        },
      ],
    },
    {
      key: "wed",
      date: "2027-02-17",
      sessions: [
        {
          kind: "easy",
          name: "Easy 50 min",
          short: "Easy 50",
          line: "6:31 to 7:20 /km",
          minutes: 50,
          km: 7.2,
          pace: [391, 440],
        },
      ],
    },
    {
      key: "thu",
      date: "2027-02-18",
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
      date: "2027-02-19",
      sessions: [
        {
          kind: "lift",
          name: "Full Body B",
          short: "Full B",
          line: "52 min",
          minutes: 52,
          sets: 13,
          exercises: [
            { id: "deadlift", name: "Deadlift", sets: 2, reps: 7, kg: 62.5 },
            {
              id: "overhead-press",
              name: "Overhead Press",
              sets: 3,
              reps: 9,
              kg: 25,
            },
            {
              id: "barbell-row",
              name: "Barbell Row",
              sets: 3,
              reps: 9,
              kg: 35,
            },
            { id: "squat", name: "Barbell Squat", sets: 2, reps: 9, kg: 52.5 },
            { id: "db-curl", name: "Dumbbell Curl", sets: 3, reps: 16, kg: 5 },
          ],
        },
      ],
    },
    {
      key: "sat",
      date: "2027-02-20",
      sessions: [
        {
          kind: "long",
          name: "Long 10 km",
          short: "Long 10",
          line: "69 min",
          minutes: 69,
          km: 10,
          pace: [391, 440],
        },
      ],
    },
    {
      key: "sun",
      date: "2027-02-21",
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
};

/** The squat a week on, once this Monday’s three sets are done. Reps go up first, then the weight. */
export const NEXT_MONDAY: SiteExercise = {
  id: "squat",
  name: "Barbell Squat",
  sets: 3,
  reps: 9,
  kg: 52.5,
  last: [8, 8, 8],
  lastKg: 52.5,
};

/** The hard run’s repeats, in a sentence’s words and in numbers. Read the words from here: the planner may set them by distance or by time. */
export const HARD_RUN = {
  repeats: 3,
  km: 2,
  minutes: 11,
  paceS: 330,
  restMinutes: 3.5,
  byDistance: true,
  words: "three times 2 km",
} as const;

/** The run screen part way through the first repeat: distance, clock, pace now, and the band its pace bar calls on pace. */
export const LIVE = {
  km: 3.04,
  seconds: 1128,
  clock: "18:48",
  paceS: 329,
  targetS: 330,
  band: [315, 345],
} as const;

/** The weekly review with every session done as planned: sessions, minutes and km. */
export const REVIEW = {
  done: 5,
  planned: 5,
  liftMinutes: 103,
  runMinutes: 164,
  km: 25,
} as const;

/** The runner’s day of food, as setup works it out. */
export const FOOD_TARGET: SiteMacros = {
  kcal: 2122,
  protein: 130,
  carbs: 268,
  fat: 59,
};

/** Monday’s squat on the bar. */
export const PLATES: SitePlates = { kg: 52.5, barKg: 20, perSide: [15, 1.25] };

/** The warm-up sets the app puts before Monday’s squat. */
export const WARMUPS: readonly SiteWarmup[] = [
  { kg: 20, reps: 10, perSide: [] },
  { kg: 27.5, reps: 5, perSide: [2.5, 1.25] },
  { kg: 37.5, reps: 3, perSide: [5, 2.5, 1.25] },
];
