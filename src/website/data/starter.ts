// Written by `npm run website:plans` from the app's own planner. Do not edit.

import type { SiteStage } from "./types";

/** The first 5K plan, stage by stage. */
export const STARTER: {
  readonly runsAWeek: number;
  readonly runsToMoveOn: number;
  readonly stages: readonly SiteStage[];
} = {
  runsAWeek: 3,
  runsToMoveOn: 2,
  stages: [
    {
      stage: 1,
      about: "Walk 5 min, then run 1 min and walk 90 s, 8 runs in all",
      minutes: 29,
      steps: [
        { kind: "walk", seconds: 300 },
        { kind: "run", seconds: 60 },
        { kind: "walk", seconds: 90 },
        { kind: "run", seconds: 60 },
        { kind: "walk", seconds: 90 },
        { kind: "run", seconds: 60 },
        { kind: "walk", seconds: 90 },
        { kind: "run", seconds: 60 },
        { kind: "walk", seconds: 90 },
        { kind: "run", seconds: 60 },
        { kind: "walk", seconds: 90 },
        { kind: "run", seconds: 60 },
        { kind: "walk", seconds: 90 },
        { kind: "run", seconds: 60 },
        { kind: "walk", seconds: 90 },
        { kind: "run", seconds: 60 },
        { kind: "walk", seconds: 330 },
      ],
    },
    {
      stage: 2,
      about: "Walk 5 min, then run 90 s and walk 2 min, 6 runs in all",
      minutes: 29,
      steps: [
        { kind: "walk", seconds: 300 },
        { kind: "run", seconds: 90 },
        { kind: "walk", seconds: 120 },
        { kind: "run", seconds: 90 },
        { kind: "walk", seconds: 120 },
        { kind: "run", seconds: 90 },
        { kind: "walk", seconds: 120 },
        { kind: "run", seconds: 90 },
        { kind: "walk", seconds: 120 },
        { kind: "run", seconds: 90 },
        { kind: "walk", seconds: 120 },
        { kind: "run", seconds: 90 },
        { kind: "walk", seconds: 300 },
      ],
    },
    {
      stage: 3,
      about: "Walk 5 min, then runs of 90 s and 3 min, twice, walks between",
      minutes: 25,
      steps: [
        { kind: "walk", seconds: 300 },
        { kind: "run", seconds: 90 },
        { kind: "walk", seconds: 90 },
        { kind: "run", seconds: 180 },
        { kind: "walk", seconds: 180 },
        { kind: "run", seconds: 90 },
        { kind: "walk", seconds: 90 },
        { kind: "run", seconds: 180 },
        { kind: "walk", seconds: 300 },
      ],
    },
    {
      stage: 4,
      about: "Walk 5 min, then 3 runs of 5 min with 2 min 30 s walks",
      minutes: 30,
      steps: [
        { kind: "walk", seconds: 300 },
        { kind: "run", seconds: 300 },
        { kind: "walk", seconds: 150 },
        { kind: "run", seconds: 300 },
        { kind: "walk", seconds: 150 },
        { kind: "run", seconds: 300 },
        { kind: "walk", seconds: 300 },
      ],
    },
    {
      stage: 5,
      about: "Walk 5 min, then run 10 min, walk 2 min, run 8 min",
      minutes: 30,
      steps: [
        { kind: "walk", seconds: 300 },
        { kind: "run", seconds: 600 },
        { kind: "walk", seconds: 120 },
        { kind: "run", seconds: 480 },
        { kind: "walk", seconds: 300 },
      ],
    },
    {
      stage: 6,
      about: "Walk 5 min, then run 20 min without a break",
      minutes: 30,
      steps: [
        { kind: "walk", seconds: 300 },
        { kind: "run", seconds: 1200 },
        { kind: "walk", seconds: 300 },
      ],
    },
    {
      stage: 7,
      about: "Walk 5 min, then run 20 min without a break",
      minutes: 30,
      steps: [
        { kind: "walk", seconds: 300 },
        { kind: "run", seconds: 1200 },
        { kind: "walk", seconds: 300 },
      ],
    },
    {
      stage: 8,
      about: "Walk 5 min, then run 25 min without a break",
      minutes: 35,
      steps: [
        { kind: "walk", seconds: 300 },
        { kind: "run", seconds: 1500 },
        { kind: "walk", seconds: 300 },
      ],
    },
    {
      stage: 9,
      about: "Walk 5 min, then run 30 min without a break",
      minutes: 40,
      steps: [
        { kind: "walk", seconds: 300 },
        { kind: "run", seconds: 1800 },
        { kind: "walk", seconds: 300 },
      ],
    },
  ],
};
