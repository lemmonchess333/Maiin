/**
 * Cross-test: a member's week in a Circle as the server counts it
 * (functions/lib/circleWeeks.js, the file that runs: ADR-0008) against the
 * viewer's own as their phone counts it (`ownCircleWeek`). The card shows
 * the phone's count to the person and the server's to everyone else, so a
 * difference is two people reading different figures for one week.
 *
 * `leaguePlanned.cross.test.ts` pins the plan's own shapes. These are the
 * ones the Circle counts its own way: a run taken out of a crowded week, a
 * runner with no plan, and the runs or the lifts held off.
 *
 * The server reads days in the account's timezone and the phone in the
 * device's: each account here is in the zone the suite runs in, which CI
 * varies, and every date is derived from the clock.
 */
import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import type { ScheduledRunDay } from "@/features/program/programTypes";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { ownCircleWeek, type OwnCircleWeekInput } from "../circleWeek";
import {
  CIRCLE_STATUSES,
  DAY_SESSIONS_MAX,
  PLANNED_MAX,
} from "../goalSpaceTypes";

const require_ = createRequire(import.meta.url);
const server = require_("../../../../functions/lib/circleWeeks") as {
  CIRCLE_STATUSES: readonly string[];
  DAY_SESSIONS_MAX: number;
  PLANNED_MAX: number;
  memberWeek: (input: {
    profile: unknown;
    programState: unknown;
    workouts: unknown[];
    runs: unknown[];
    weekKey: string;
    todayKey: string;
  }) => { weekKey: string; lifts: number[]; runs: number[]; planned: number };
};

const WEEK = localWeekKey();
const TODAY = localDateString();
const day = (i: number) =>
  localDateString(addLocalDays(parseLocalDate(WEEK), i));
const LAST_MONDAY = day(-7);

const schedule = (types: Record<number, string>) =>
  Array.from({ length: 7 }, (_, d) => ({ day: d, type: types[d] ?? "rest" }));
const LIFTS_AND_RUNS = schedule({
  1: "lift",
  2: "run",
  3: "lift",
  4: "run",
  5: "lift",
  6: "run",
});
const runDay = (
  i: number,
  fields: Partial<ScheduledRunDay> = {}
): ScheduledRunDay => ({
  id: `r${i}`,
  date: day(i),
  dayIndex: (i + 1) % 7,
  templateId: "easy",
  type: "easy",
  ...fields,
});
const crowded = { status: "skipped", skipReason: "crowded" } as const;
const planOf = (runDays: ScheduledRunDay[], rest: object = {}) => ({
  runDays,
  ...rest,
});

const PROFILE = { weekSchedule: LIFTS_AND_RUNS, weeklyRunDaysTarget: 3 };
const FREE = {
  weekSchedule: schedule({ 1: "lift", 3: "lift" }),
  weeklyRunDaysTarget: 3,
  runMode: "freeform",
};

/** What each asks for, so an agreement on the wrong number still fails. */
const PLANS: {
  name: string;
  profile: object;
  programState: object | null;
  planned: number;
}[] = [
  {
    name: "a run plan",
    profile: PROFILE,
    programState: planOf([runDay(1), runDay(3), runDay(5)]),
    planned: 6,
  },
  {
    name: "one run taken out of a crowded week",
    profile: PROFILE,
    programState: planOf([runDay(1), runDay(3, crowded), runDay(5)]),
    planned: 5,
  },
  {
    // A week with no runs left in it still has a plan: the weekly target is
    // not put back in its place.
    name: "every run taken out of a crowded week",
    profile: PROFILE,
    programState: planOf([runDay(1, crowded), runDay(3, crowded)]),
    planned: 3,
  },
  {
    name: "a run skipped on the day, which is still planned",
    profile: PROFILE,
    programState: planOf([runDay(1, { status: "skipped" }), runDay(3)]),
    planned: 5,
  },
  {
    name: "a free runner, by the runs a week they set themselves",
    profile: FREE,
    programState: planOf([]),
    planned: 5,
  },
  {
    name: "a free runner with no weekly target",
    profile: { ...FREE, weeklyRunDaysTarget: 0 },
    programState: planOf([]),
    planned: 2,
  },
  {
    name: "the runs stopped for something sore: the lifts stand",
    profile: FREE,
    programState: planOf([], {
      runPlan: { mode: "freeform", pause: { kind: "stopped", since: WEEK } },
    }),
    planned: 2,
  },
  {
    name: "ill from Monday: nothing is asked for",
    profile: FREE,
    programState: planOf([], {
      runPlan: { mode: "freeform", pause: { kind: "ill", since: WEEK } },
    }),
    planned: 0,
  },
  {
    name: "ill from Wednesday: Monday's lift was asked for",
    profile: FREE,
    programState: planOf([], {
      runPlan: { mode: "freeform", pause: { kind: "ill", since: day(2) } },
    }),
    planned: 1,
  },
  {
    name: "ill last week and better on Wednesday",
    profile: FREE,
    programState: planOf([], {
      runsOff: [{ from: LAST_MONDAY, until: day(2), lifts: true }],
    }),
    // Wednesday's lift, and the runs are back.
    planned: 4,
  },
  {
    name: "off for a fortnight that ends next week",
    profile: FREE,
    programState: planOf([], {
      runsOff: [{ from: LAST_MONDAY, until: day(9) }],
    }),
    planned: 2,
  },
  { name: "no plan at all", profile: {}, programState: null, planned: -1 },
];

const SESSIONS = {
  workouts: [{ date: day(0) }, { date: day(0) }, { date: day(4) }],
  runs: [
    { date: day(0), distance: 5000, duration: 1500 },
    { date: day(6), distance: 12_000, duration: 4000 },
    // None of these is a session the Circle counts.
    { date: day(2), distance: 20, duration: 10 },
    {
      date: day(3),
      distance: 5000,
      duration: 1500,
      healthImport: { workoutId: "A", sourceId: "x", recordedByDevice: false },
    },
    { date: day(4), distance: 5000, duration: 1500, discarded: true },
  ],
};

describe("a member's week, phone and server", () => {
  for (const { name, profile, programState, planned } of PLANS) {
    it(name, () => {
      const mine = ownCircleWeek({
        weekKey: WEEK,
        profile: profile as OwnCircleWeekInput["profile"],
        programState: programState as OwnCircleWeekInput["programState"],
        workouts: SESSIONS.workouts,
        runs: SESSIONS.runs.map((run) => ({ ...run, day: run.date })),
      });
      const theirs = server.memberWeek({
        profile,
        programState,
        weekKey: WEEK,
        todayKey: TODAY,
        ...SESSIONS,
      });
      expect(theirs).toEqual(mine);
      if (planned >= 0) expect(mine.planned).toBe(planned);
    });
  }

  it("counts each day's sessions, and only the ones a Circle is shown", () => {
    const { lifts, runs } = server.memberWeek({
      profile: PROFILE,
      programState: null,
      weekKey: WEEK,
      todayKey: TODAY,
      ...SESSIONS,
    });
    expect(lifts).toEqual([2, 0, 0, 0, 1, 0, 0]);
    expect(runs.slice(0, 4)).toEqual([1, 0, 0, 0]);
    expect(runs[6]).toBe(1);
  });

  it("knows the same things to say of a week", () => {
    expect([...server.CIRCLE_STATUSES]).toEqual([...CIRCLE_STATUSES]);
    expect([server.DAY_SESSIONS_MAX, server.PLANNED_MAX]).toEqual([
      DAY_SESSIONS_MAX,
      PLANNED_MAX,
    ]);
  });
});
