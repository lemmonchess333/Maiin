// Written by hybrid/__tests__/figures.test.ts from the app's own code. Do not edit.

import type { DayKey } from "@/website/data/types";
import type { HybridDay, MissedLift } from "./types";

/** For 2, 3 and 4 lifts: the lift the day before the long run, where no other of its week has less leg work, and whether it has any. The planner aims for that and cannot always have it. */
export const BEFORE_LONG_RUN: Readonly<
  Record<2 | 3 | 4, { day: DayKey; session: string; legs: boolean } | null>
> = {
  "2": { day: "fri", session: "Full Body B", legs: true },
  "3": null,
  "4": { day: "fri", session: "Upper B", legs: false },
};

/** Week 6 of the 10K plan with four lifts. */
export const FOUR_LIFTS: readonly HybridDay[] = [
  {
    key: "mon",
    sessions: [
      { kind: "lift", name: "Upper A", short: "Upper A", minutes: 57 },
    ],
  },
  {
    key: "tue",
    sessions: [
      {
        kind: "hard",
        name: "Cruise 3 × 8 min",
        short: "3 × 8 min",
        minutes: 41,
      },
    ],
  },
  {
    key: "wed",
    sessions: [
      { kind: "easy", name: "Easy 40 min", short: "Easy 40", minutes: 40 },
    ],
  },
  {
    key: "thu",
    sessions: [
      { kind: "lift", name: "Lower A", short: "Lower A", minutes: 45 },
    ],
  },
  {
    key: "fri",
    sessions: [
      { kind: "lift", name: "Upper B", short: "Upper B", minutes: 60 },
    ],
  },
  {
    key: "sat",
    sessions: [
      { kind: "long", name: "Long 10 km", short: "Long 10", minutes: 69 },
    ],
  },
  {
    key: "sun",
    sessions: [
      { kind: "lift", name: "Lower B", short: "Lower B", minutes: 49 },
    ],
  },
];

/** The same week with Monday’s lift missed, and with Thursday’s. */
export const MISSED: Readonly<Record<"mon" | "thu", MissedLift>> = {
  mon: {
    session: "Upper A",
    from: "mon",
    ahead: "Upper B",
    waits: "Lower A",
    waitsFor: "sun",
    nextWeek: "Lower B",
    days: [
      {
        key: "mon",
        sessions: [
          { kind: "rest", name: "Missed", short: "Missed", minutes: 0 },
        ],
      },
      {
        key: "tue",
        sessions: [
          {
            kind: "hard",
            name: "Cruise 3 × 8 min",
            short: "3 × 8 min",
            minutes: 41,
          },
        ],
      },
      {
        key: "wed",
        sessions: [
          { kind: "easy", name: "Easy 40 min", short: "Easy 40", minutes: 40 },
        ],
      },
      {
        key: "thu",
        sessions: [
          { kind: "lift", name: "Upper A", short: "Upper A", minutes: 57 },
        ],
      },
      {
        key: "fri",
        sessions: [
          { kind: "lift", name: "Upper B", short: "Upper B", minutes: 60 },
        ],
      },
      {
        key: "sat",
        sessions: [
          { kind: "long", name: "Long 10 km", short: "Long 10", minutes: 69 },
        ],
      },
      {
        key: "sun",
        sessions: [
          { kind: "lift", name: "Lower A", short: "Lower A", minutes: 45 },
        ],
      },
    ],
  },
  thu: {
    session: "Lower A",
    from: "thu",
    ahead: "Upper B",
    waits: "Lower A",
    waitsFor: "sun",
    nextWeek: "Lower B",
    days: [
      {
        key: "mon",
        sessions: [
          { kind: "lift", name: "Upper A", short: "Upper A", minutes: 57 },
        ],
      },
      {
        key: "tue",
        sessions: [
          {
            kind: "hard",
            name: "Cruise 3 × 8 min",
            short: "3 × 8 min",
            minutes: 41,
          },
        ],
      },
      {
        key: "wed",
        sessions: [
          { kind: "easy", name: "Easy 40 min", short: "Easy 40", minutes: 40 },
        ],
      },
      {
        key: "thu",
        sessions: [
          { kind: "rest", name: "Missed", short: "Missed", minutes: 0 },
        ],
      },
      {
        key: "fri",
        sessions: [
          { kind: "lift", name: "Upper B", short: "Upper B", minutes: 60 },
        ],
      },
      {
        key: "sat",
        sessions: [
          { kind: "long", name: "Long 10 km", short: "Long 10", minutes: 69 },
        ],
      },
      {
        key: "sun",
        sessions: [
          { kind: "lift", name: "Lower A", short: "Lower A", minutes: 45 },
        ],
      },
    ],
  },
};
