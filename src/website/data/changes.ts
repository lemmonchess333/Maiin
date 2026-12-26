// Written by `npm run website:plans` from the app's own planner. Do not edit.

import type { SiteChanges } from "./types";

/** Friday’s lift missed, cut to a short session, or made lighter. `short` is null where the app’s cut saves too little to tell. */
export const CHANGES: SiteChanges = {
  missed: {
    session: "Full Body B",
    from: "fri",
    to: null,
    toDay: "Monday",
    nextWeek: true,
  },
  short: null,
  easier: {
    session: "Full Body B",
    minutesBefore: 54,
    minutes: 41,
    exercises: [
      {
        id: "deadlift",
        name: "Deadlift",
        reps: 6,
        sets: 2,
        setsBefore: 2,
        kg: 52.5,
        kgBefore: 62.5,
      },
      {
        id: "overhead-press",
        name: "Overhead Press",
        reps: 8,
        sets: 2,
        setsBefore: 3,
        kg: 20,
        kgBefore: 22.5,
      },
      {
        id: "barbell-row",
        name: "Barbell Row",
        reps: 8,
        sets: 2,
        setsBefore: 3,
        kg: 30,
        kgBefore: 35,
      },
      {
        id: "squat",
        name: "Barbell Squat",
        reps: 8,
        sets: 1,
        setsBefore: 2,
        kg: 45,
        kgBefore: 52.5,
      },
      {
        id: "db-curl",
        name: "Dumbbell Curl",
        reps: 15,
        sets: 2,
        setsBefore: 3,
        kg: 4,
        kgBefore: 5,
      },
    ],
    dropped: [],
  },
};

/** A week of lifting on its own, three sessions, by day. */
export const LIFT_WEEK = {
  week: 2,
  start: "2027-01-11",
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
} as const;

/** The same three, asked of that week’s last lift. */
export const LIFT_CHANGES: SiteChanges = {
  missed: {
    session: "Full Body C",
    from: "fri",
    to: null,
    toDay: "Monday",
    nextWeek: true,
  },
  short: {
    session: "Full Body C",
    minutesBefore: 56,
    minutes: 44,
    exercises: [
      {
        id: "romanian-deadlift",
        name: "Romanian Deadlift",
        reps: 9,
        sets: 4,
        setsBefore: 4,
        kg: 40,
        kgBefore: 40,
      },
      {
        id: "bench-press",
        name: "Bench Press",
        reps: 9,
        sets: 3,
        setsBefore: 3,
        kg: 27.5,
        kgBefore: 27.5,
      },
      {
        id: "pull-ups",
        name: "Pull-Ups",
        reps: 9,
        sets: 3,
        setsBefore: 3,
        kg: 0,
        kgBefore: 0,
      },
      {
        id: "front-squat",
        name: "Front Squat",
        reps: 9,
        sets: 2,
        setsBefore: 3,
        kg: 37.5,
        kgBefore: 37.5,
      },
    ],
    dropped: ["Seated Calf Raise"],
  },
  easier: {
    session: "Full Body C",
    minutesBefore: 56,
    minutes: 43,
    exercises: [
      {
        id: "romanian-deadlift",
        name: "Romanian Deadlift",
        reps: 9,
        sets: 3,
        setsBefore: 4,
        kg: 35,
        kgBefore: 40,
      },
      {
        id: "bench-press",
        name: "Bench Press",
        reps: 9,
        sets: 2,
        setsBefore: 3,
        kg: 22.5,
        kgBefore: 27.5,
      },
      {
        id: "pull-ups",
        name: "Pull-Ups",
        reps: 9,
        sets: 2,
        setsBefore: 3,
        kg: 0,
        kgBefore: 0,
      },
      {
        id: "front-squat",
        name: "Front Squat",
        reps: 9,
        sets: 2,
        setsBefore: 3,
        kg: 32.5,
        kgBefore: 37.5,
      },
      {
        id: "seated-calf-raise",
        name: "Seated Calf Raise",
        reps: 11,
        sets: 2,
        setsBefore: 3,
        kg: 12.5,
        kgBefore: 15,
      },
    ],
    dropped: [],
  },
};

/** Of the weight, on a lighter day. */
export const EASIER_PERCENT = 85 as const;
