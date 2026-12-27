// Written by lifting/__tests__/figures.test.ts from the app's own code. Do not edit.

import type { SiteCircuits, SiteGuide, SiteSwap, SoreJoint } from "./types";

/** The warm-up sets the app puts before a barbell lift of 8 reps, by its weight: kg and reps. */
export const WARMUPS_BY_KG: Readonly<
  Record<string, readonly (readonly number[])[]>
> = {
  "20": [],
  "25": [[20, 10]],
  "30": [[20, 10]],
  "35": [[25, 3]],
  "40": [[27.5, 3]],
  "45": [
    [22.5, 5],
    [32.5, 3],
  ],
  "50": [
    [20, 10],
    [25, 5],
    [35, 3],
  ],
  "55": [
    [20, 10],
    [27.5, 5],
    [37.5, 3],
  ],
  "60": [
    [20, 10],
    [30, 5],
    [42.5, 3],
  ],
  "65": [
    [20, 10],
    [32.5, 5],
    [45, 3],
  ],
  "70": [
    [20, 10],
    [35, 5],
    [50, 3],
  ],
  "75": [
    [20, 10],
    [37.5, 5],
    [52.5, 3],
  ],
  "80": [
    [20, 10],
    [40, 5],
    [55, 3],
  ],
  "85": [
    [20, 10],
    [42.5, 5],
    [60, 3],
  ],
  "90": [
    [20, 10],
    [45, 5],
    [62.5, 3],
  ],
  "95": [
    [20, 10],
    [47.5, 5],
    [67.5, 3],
  ],
  "100": [
    [20, 10],
    [50, 5],
    [70, 3],
  ],
  "105": [
    [20, 10],
    [52.5, 5],
    [72.5, 3],
  ],
  "110": [
    [20, 10],
    [55, 5],
    [77.5, 3],
  ],
  "115": [
    [20, 10],
    [57.5, 5],
    [80, 3],
  ],
  "120": [
    [20, 10],
    [60, 5],
    [85, 3],
  ],
  "125": [
    [20, 10],
    [62.5, 5],
    [87.5, 3],
  ],
  "130": [
    [20, 10],
    [65, 5],
    [90, 3],
  ],
  "135": [
    [20, 10],
    [67.5, 5],
    [95, 3],
  ],
  "140": [
    [20, 10],
    [70, 5],
    [97.5, 3],
  ],
  "145": [
    [20, 10],
    [72.5, 5],
    [102.5, 3],
  ],
  "150": [
    [20, 10],
    [75, 5],
    [105, 3],
  ],
  "155": [
    [20, 10],
    [77.5, 5],
    [107.5, 3],
  ],
  "160": [
    [20, 10],
    [80, 5],
    [112.5, 3],
  ],
  "165": [
    [20, 10],
    [82.5, 5],
    [115, 3],
  ],
  "170": [
    [20, 10],
    [85, 5],
    [120, 3],
  ],
  "175": [
    [20, 10],
    [87.5, 5],
    [122.5, 3],
  ],
  "180": [
    [20, 10],
    [90, 5],
    [125, 3],
  ],
  "185": [
    [20, 10],
    [92.5, 5],
    [130, 3],
  ],
  "190": [
    [20, 10],
    [95, 5],
    [132.5, 3],
  ],
  "195": [
    [20, 10],
    [97.5, 5],
    [137.5, 3],
  ],
  "200": [
    [20, 10],
    [100, 5],
    [140, 3],
  ],
  "22.5": [[20, 10]],
  "27.5": [[20, 10]],
  "32.5": [[22.5, 3]],
  "37.5": [[27.5, 3]],
  "42.5": [
    [22.5, 5],
    [30, 3],
  ],
  "47.5": [
    [25, 5],
    [32.5, 3],
  ],
  "52.5": [
    [20, 10],
    [27.5, 5],
    [37.5, 3],
  ],
  "57.5": [
    [20, 10],
    [30, 5],
    [40, 3],
  ],
  "62.5": [
    [20, 10],
    [32.5, 5],
    [45, 3],
  ],
  "67.5": [
    [20, 10],
    [35, 5],
    [47.5, 3],
  ],
  "72.5": [
    [20, 10],
    [37.5, 5],
    [50, 3],
  ],
  "77.5": [
    [20, 10],
    [40, 5],
    [55, 3],
  ],
  "82.5": [
    [20, 10],
    [42.5, 5],
    [57.5, 3],
  ],
  "87.5": [
    [20, 10],
    [45, 5],
    [60, 3],
  ],
  "92.5": [
    [20, 10],
    [47.5, 5],
    [65, 3],
  ],
  "97.5": [
    [20, 10],
    [50, 5],
    [67.5, 3],
  ],
  "102.5": [
    [20, 10],
    [52.5, 5],
    [72.5, 3],
  ],
  "107.5": [
    [20, 10],
    [55, 5],
    [75, 3],
  ],
  "112.5": [
    [20, 10],
    [57.5, 5],
    [80, 3],
  ],
  "117.5": [
    [20, 10],
    [60, 5],
    [82.5, 3],
  ],
  "122.5": [
    [20, 10],
    [62.5, 5],
    [85, 3],
  ],
  "127.5": [
    [20, 10],
    [65, 5],
    [90, 3],
  ],
  "132.5": [
    [20, 10],
    [67.5, 5],
    [92.5, 3],
  ],
  "137.5": [
    [20, 10],
    [70, 5],
    [97.5, 3],
  ],
  "142.5": [
    [20, 10],
    [72.5, 5],
    [100, 3],
  ],
  "147.5": [
    [20, 10],
    [75, 5],
    [102.5, 3],
  ],
  "152.5": [
    [20, 10],
    [77.5, 5],
    [107.5, 3],
  ],
  "157.5": [
    [20, 10],
    [80, 5],
    [110, 3],
  ],
  "162.5": [
    [20, 10],
    [82.5, 5],
    [112.5, 3],
  ],
  "167.5": [
    [20, 10],
    [85, 5],
    [117.5, 3],
  ],
  "172.5": [
    [20, 10],
    [87.5, 5],
    [120, 3],
  ],
  "177.5": [
    [20, 10],
    [90, 5],
    [125, 3],
  ],
  "182.5": [
    [20, 10],
    [92.5, 5],
    [127.5, 3],
  ],
  "187.5": [
    [20, 10],
    [95, 5],
    [132.5, 3],
  ],
  "192.5": [
    [20, 10],
    [97.5, 5],
    [135, 3],
  ],
  "197.5": [
    [20, 10],
    [100, 5],
    [137.5, 3],
  ],
};

/** What setup says changes in a three-day plan for each joint. */
export const SWAPS: Readonly<Record<SoreJoint, readonly SiteSwap[]>> = {
  lower_back: [
    {
      fromId: "squat",
      fromName: "Barbell Squat",
      toId: "bulgarian-split",
      toName: "Bulgarian Split Squat",
    },
    {
      fromId: "cable-crunch",
      fromName: "Cable Crunch",
      toId: "pallof-press",
      toName: "Pallof Press",
    },
    {
      fromId: "deadlift",
      fromName: "Deadlift",
      toId: "trap-bar-deadlift",
      toName: "Trap Bar Deadlift",
    },
    {
      fromId: "overhead-press",
      fromName: "Overhead Press",
      toId: "db-shoulder-press",
      toName: "Dumbbell Shoulder Press",
    },
    {
      fromId: "barbell-row",
      fromName: "Barbell Row",
      toId: "chest-supported-db-row",
      toName: "Chest-Supported Dumbbell Row",
    },
    {
      fromId: "romanian-deadlift",
      fromName: "Romanian Deadlift",
      toId: "hip-thrust",
      toName: "Hip Thrust",
    },
    {
      fromId: "front-squat",
      fromName: "Front Squat",
      toId: "glute-bridge",
      toName: "Glute Bridge",
    },
  ],
  shoulder: [
    {
      fromId: "bench-press",
      fromName: "Bench Press",
      toId: "chest-press-machine",
      toName: "Chest Press Machine",
    },
    {
      fromId: "pull-ups",
      fromName: "Pull-Ups",
      toId: "lat-pulldown",
      toName: "Lat Pulldown",
    },
    {
      fromId: "overhead-press",
      fromName: "Overhead Press",
      toId: "landmine-press",
      toName: "Landmine Press",
    },
  ],
  knee: [
    {
      fromId: "squat",
      fromName: "Barbell Squat",
      toId: "bulgarian-split",
      toName: "Bulgarian Split Squat",
    },
    {
      fromId: "front-squat",
      fromName: "Front Squat",
      toId: "goblet-squat",
      toName: "Goblet Squat",
    },
  ],
  elbow: [
    {
      fromId: "pull-ups",
      fromName: "Pull-Ups",
      toId: "lat-pulldown",
      toName: "Lat Pulldown",
    },
  ],
  wrist: [
    {
      fromId: "bench-press",
      fromName: "Bench Press",
      toId: "chest-press-machine",
      toName: "Chest Press Machine",
    },
    {
      fromId: "overhead-press",
      fromName: "Overhead Press",
      toId: "db-shoulder-press",
      toName: "Dumbbell Shoulder Press",
    },
    {
      fromId: "barbell-curl",
      fromName: "Barbell Curl",
      toId: "hammer-curl",
      toName: "Hammer Curl",
    },
    {
      fromId: "front-squat",
      fromName: "Front Squat",
      toId: "goblet-squat",
      toName: "Goblet Squat",
    },
  ],
};

/** The lifts drawn move by move, in the exercise library's words. */
export const GUIDES: readonly SiteGuide[] = [
  {
    id: "squat",
    name: "Barbell Squat",
    main: "Quads",
    helping: ["Glutes", "Hamstrings", "Core"],
    steps: [
      "Bar on your upper traps, feet shoulder-width, toes slightly out.",
      "Brace your abs like you’re about to get punched, then unrack.",
      "Push hips back and bend knees together, lower until thighs are at or below parallel.",
      "Drive through your whole foot to stand, squeezing glutes at the top.",
    ],
  },
  {
    id: "barbell-row",
    name: "Barbell Row",
    main: "Lats",
    helping: ["Rhomboids", "Rear Delts", "Biceps"],
    steps: [
      "Hinge at the hips with soft knees, torso around 45° to the floor.",
      "Grip the bar overhand just outside your knees, back flat.",
      "Row the bar to your lower chest by driving your elbows up and back.",
      "Lower under control to a full stretch, keeping the hinge locked.",
    ],
  },
  {
    id: "db-curl",
    name: "Dumbbell Curl",
    main: "Biceps",
    helping: ["Forearms"],
    steps: [
      "Stand with dumbbells at your sides, palms facing forward.",
      "Pin your elbows to your ribs and set your shoulder blades back.",
      "Curl both dumbbells up to shoulder height in a smooth arc.",
      "Lower slowly with constant tension, no bouncing at the bottom.",
    ],
  },
];

/** Every built-in circuit, with no kit and with a full gym's. */
export const CIRCUITS: SiteCircuits = {
  minimal: {
    "10": {
      standard: {
        rounds: 2,
        work: 40,
        rest: 20,
        moves: [
          "bodyweight-squat",
          "push-ups",
          "glute-bridge",
          "plank",
          "burpees",
        ],
      },
      low: {
        rounds: 2,
        work: 30,
        rest: 30,
        moves: [
          "bodyweight-squat",
          "push-ups",
          "glute-bridge",
          "plank",
          "mountain-climbers",
        ],
      },
    },
    "20": {
      standard: {
        rounds: 4,
        work: 40,
        rest: 20,
        moves: [
          "bodyweight-lunge",
          "push-ups",
          "glute-bridge",
          "dead-bug",
          "burpees",
        ],
      },
      low: {
        rounds: 4,
        work: 30,
        rest: 30,
        moves: [
          "bodyweight-lunge",
          "push-ups",
          "glute-bridge",
          "dead-bug",
          "mountain-climbers",
        ],
      },
    },
    "30": {
      standard: {
        rounds: 5,
        work: 40,
        rest: 20,
        moves: [
          "bodyweight-squat",
          "push-ups",
          "glute-bridge",
          "plank",
          "bodyweight-lunge",
          "burpees",
        ],
      },
      low: {
        rounds: 5,
        work: 30,
        rest: 30,
        moves: [
          "bodyweight-squat",
          "push-ups",
          "glute-bridge",
          "plank",
          "bodyweight-lunge",
          "mountain-climbers",
        ],
      },
    },
  },
  full_gym: {
    "10": {
      standard: {
        rounds: 2,
        work: 40,
        rest: 20,
        moves: [
          "goblet-squat",
          "push-ups",
          "kettlebell-swing",
          "plank",
          "burpees",
        ],
      },
      low: {
        rounds: 2,
        work: 30,
        rest: 30,
        moves: [
          "goblet-squat",
          "push-ups",
          "kettlebell-swing",
          "plank",
          "mountain-climbers",
        ],
      },
    },
    "20": {
      standard: {
        rounds: 4,
        work: 40,
        rest: 20,
        moves: [
          "bodyweight-squat",
          "db-shoulder-press",
          "db-row",
          "dead-bug",
          "burpees",
        ],
      },
      low: {
        rounds: 4,
        work: 30,
        rest: 30,
        moves: [
          "bodyweight-squat",
          "db-shoulder-press",
          "db-row",
          "dead-bug",
          "mountain-climbers",
        ],
      },
    },
    "30": {
      standard: {
        rounds: 5,
        work: 40,
        rest: 20,
        moves: [
          "goblet-squat",
          "push-ups",
          "kettlebell-swing",
          "plank",
          "db-row",
          "burpees",
        ],
      },
      low: {
        rounds: 5,
        work: 30,
        rest: 30,
        moves: [
          "goblet-squat",
          "push-ups",
          "kettlebell-swing",
          "plank",
          "db-row",
          "mountain-climbers",
        ],
      },
    },
  },
};

/** The moves in them, by the exercise's id. */
export const MOVES: Readonly<Record<string, string>> = {
  "bodyweight-squat": "Bodyweight Squat",
  "push-ups": "Push-Ups",
  "glute-bridge": "Glute Bridge",
  plank: "Plank",
  burpees: "Burpees",
  "mountain-climbers": "Mountain Climbers",
  "bodyweight-lunge": "Bodyweight Lunge",
  "dead-bug": "Dead Bug",
  "goblet-squat": "Goblet Squat",
  "kettlebell-swing": "Kettlebell Swing",
  "db-shoulder-press": "Dumbbell Shoulder Press",
  "db-row": "Dumbbell Row",
};
