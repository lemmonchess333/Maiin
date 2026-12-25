import { describe, expect, it } from "vitest";
import {
  missedOnlySkippedRuns,
  trainingWeek,
  weekDays,
  weekDaysTrained,
  weekDone,
  weekRunsThatCount,
  type WeekRun,
} from "../trainingWeek";
import type { ScheduledRunDay } from "@/features/program/programTypes";

/**
 * The training week every screen counts: Home's "This week", the finish
 * screens' "Your week so far" and plan row, and the weekly recap. Called
 * with the plan and the sessions as the app stores them, at a fixed
 * moment, so nothing here reads the clock the suite runs under.
 */

/* The week of Monday 14 September 2026, read on its Wednesday. */
const WEEK = "2026-09-14";
const NOW = new Date(2026, 8, 16, 14, 30);
const [MON, TUE, WED, THU, FRI, SAT, SUN] = weekDays(WEEK);

type Kind = "lift" | "run" | "both" | "rest";
/** A seven-day schedule, Sunday first, as `weekSchedule` stores it. */
const schedule = (...kinds: Kind[]) =>
  kinds.map((type, day) => ({ day, type }));
/* Sun rest, Mon lift, Tue run, Wed lift, Thu run, Fri lift, Sat rest. */
const LIFT_AND_RUN = schedule(
  "rest",
  "lift",
  "run",
  "lift",
  "run",
  "lift",
  "rest"
);

const run = (day: string, extra: Partial<WeekRun> = {}): WeekRun => ({
  id: `run-${day}`,
  day,
  distance: 5000,
  duration: 1800,
  ...extra,
});

const runDay = (
  date: string,
  extra: Partial<ScheduledRunDay> = {}
): ScheduledRunDay =>
  ({
    id: `day-${date}`,
    date,
    templateId: "easy_30",
    ...extra,
  }) as ScheduledRunDay;

/** A profile's `createdAt` as Firestore returns it: noon on that day. */
const createdOn = (day: string) => ({
  toMillis: () => new Date(`${day}T12:00:00`).getTime(),
});

const week = (input: Partial<Parameters<typeof trainingWeek>[0]> = {}) =>
  trainingWeek({
    weekKey: WEEK,
    profile: { weekSchedule: LIFT_AND_RUN },
    programState: null,
    workouts: [],
    runs: [],
    now: NOW,
    ...input,
  });

describe("lifts", () => {
  it("counts every session saved in the week, planned day or not", () => {
    const counts = week({
      workouts: [
        { date: MON },
        { date: TUE }, // a rest-from-lifting day: it still happened
        { date: TUE },
        { date: "2026-09-13" }, // the Sunday before
        { date: "2026-09-21" }, // the Monday after
      ],
    });
    expect(counts.lifts.done).toBe(3);
  });

  it("plans the schedule's lift days", () => {
    expect(week().lifts.planned).toBe(3);
    const both = week({
      profile: {
        weekSchedule: schedule(
          "rest",
          "both",
          "rest",
          "lift",
          "rest",
          "rest",
          "rest"
        ),
      },
    });
    expect(both.lifts.planned).toBe(2);
  });

  it("has no planned lifts when the schedule plans none", () => {
    const runner = week({
      profile: {
        weekSchedule: schedule(
          "rest",
          "run",
          "rest",
          "run",
          "rest",
          "run",
          "rest"
        ),
      },
    });
    expect(runner.lifts.planned).toBeNull();
  });

  it("doesn't plan the lifting days an illness held off", () => {
    const ill = (since: string) => ({
      runPlan: {
        mode: "rolling",
        pause: { kind: "ill", since, askedWeek: MON },
      },
    });
    const planned = (programState: object) =>
      week({ programState: programState as never }).lifts.planned;
    expect(planned(ill(MON))).toBeNull();
    // Said on Wednesday: Monday's stands.
    expect(planned(ill(WED))).toBe(1);
    // Well again on Thursday, Friday's stands, whichever week it is read in.
    const runsOff = [{ from: MON, until: THU, lifts: true }];
    expect(planned({ runsOff })).toBe(1);
    // Off for something that hurts, the lifts are asked for.
    expect(planned({ runsOff: [{ from: MON, until: THU }] })).toBe(3);
  });

  it("plans from the day the account began", () => {
    // Joined on the Thursday: Monday's and Wednesday's lifts were never planned.
    const counts = week({
      profile: { weekSchedule: LIFT_AND_RUN, createdAt: createdOn(THU) },
    });
    expect(counts.lifts.planned).toBe(1);
  });
});

describe("runs planned", () => {
  it("are the plan's run days in the week", () => {
    const counts = week({
      programState: {
        runDays: [
          runDay(TUE),
          runDay(THU),
          runDay(SAT),
          runDay("2026-09-12"), // the Saturday before
        ],
      },
    });
    expect(counts.runs.planned).toBe(3);
  });

  it("follow a run moved to another day, not the schedule's weekdays", () => {
    // The schedule runs Tuesday and Thursday; Thursday's run was moved to
    // Wednesday, a lift day, and done there.
    const counts = week({
      programState: { runDays: [runDay(TUE), runDay(WED)] },
      runs: [run(TUE), run(WED)],
    });
    expect(counts.runs).toMatchObject({ planned: 2, done: 2 });
  });

  it("are none for a free runner, whose week is done-only", () => {
    const counts = week({ runs: [run(TUE)] });
    expect(counts.runs).toMatchObject({ planned: null, done: 1 });
  });

  it("start on the day the account began", () => {
    const counts = week({
      profile: { weekSchedule: LIFT_AND_RUN, createdAt: createdOn(WED) },
      programState: { runDays: [runDay(TUE), runDay(THU), runDay(SAT)] },
    });
    expect(counts.runs.planned).toBe(2);
  });

  it("place an undated run day in the week the plan was made for", () => {
    // An older plan's run day carries only a weekday (Tuesday).
    const undated = {
      id: "legacy",
      dayIndex: 2,
      templateId: "easy_30",
    } as ScheduledRunDay;
    expect(week({ programState: { runDays: [undated] } }).runs.planned).toBe(1);
    // Read the week before, it is not that week's plan.
    expect(
      trainingWeek({
        weekKey: "2026-09-07",
        profile: { weekSchedule: LIFT_AND_RUN },
        programState: { runDays: [undated] },
        workouts: [],
        runs: [],
        now: NOW,
      }).runs.planned
    ).toBeNull();
  });
});

/* Engine audit, 30 November 2026, C6: the weekly review counts last week
   on Monday, after the rollover gave the plan the new week's run days. */
describe("a crowded week (D1)", () => {
  const out = { status: "skipped", skipReason: "crowded" } as const;

  it("doesn't plan the runs taken out of it, that week or once it is kept", () => {
    const runDays = [runDay(TUE, out), runDay(THU), runDay(SAT)];
    expect(week({ programState: { runDays } }).runs.planned).toBe(2);
    expect(
      week({
        programState: {
          runDays: [runDay("2026-09-22")],
          runWeekHistory: [{ weekKey: WEEK, runDays }],
        },
        now: new Date(2026, 8, 21, 9, 0),
      }).runs.planned
    ).toBe(2);
  });

  it("still plans a run skipped on the day", () => {
    const runDays = [runDay(TUE, { status: "skipped" }), runDay(THU)];
    expect(week({ programState: { runDays } }).runs.planned).toBe(2);
  });

  it("counts one that was run after all", () => {
    const runDays = [runDay(TUE, out), runDay(THU)];
    expect(
      week({ programState: { runDays }, runs: [run(TUE)] }).runs.done
    ).toBe(1);
  });
});

/* D3: the runs a week missed were all skipped by hand. */
describe("missedOnlySkippedRuns", () => {
  const skipped = { status: "skipped" } as const;
  const ask = (
    runDays: ReturnType<typeof runDay>[],
    ran: string[],
    kept = false
  ) =>
    missedOnlySkippedRuns({
      weekKey: WEEK,
      profile: null,
      programState: kept
        ? { runDays: [], runWeekHistory: [{ weekKey: WEEK, runDays }] }
        : { runDays },
      workouts: [],
      runs: ran.map((day) => run(day)),
      now: new Date(2026, 8, 20, 21, 0),
    });

  it("is true once the runs kept are done, or every one was skipped", () => {
    const week = [runDay(TUE, skipped), runDay(THU), runDay(SAT)];
    expect(ask(week, [THU, SAT])).toBe(true);
    expect(ask(week, [THU, SAT], true)).toBe(true);
    expect(ask([runDay(TUE, skipped), runDay(THU, skipped)], [])).toBe(true);
  });

  it("is false with a run missed besides, none skipped, or all made up", () => {
    const week = [runDay(TUE, skipped), runDay(THU), runDay(SAT)];
    expect(ask(week, [THU])).toBe(false);
    expect(ask(week, [TUE, THU, SAT])).toBe(false);
    expect(ask([runDay(TUE), runDay(THU)], [TUE])).toBe(false);
  });
});

describe("a week the plan has rolled past", () => {
  const NEXT = weekDays("2026-09-21");
  /** The plan on the Monday after, with this week kept as it ended. */
  const rolled = (marks: Record<string, { completedAt: number }> = {}) => ({
    runDays: [runDay(NEXT[1]), runDay(NEXT[3]), runDay(NEXT[5])],
    runWeekHistory: [
      {
        weekKey: WEEK,
        runDays: [runDay(TUE), runDay(THU), runDay(SAT)],
        ...(Object.keys(marks).length ? { manualCompletions: marks } : {}),
      },
    ],
  });
  const onMonday = (input: Partial<Parameters<typeof trainingWeek>[0]>) =>
    week({ now: new Date(2026, 8, 21, 9, 0), ...input });

  it("plans the runs it held as it ended, as Sunday counted them", () => {
    const sunday = week({
      programState: { runDays: [runDay(TUE), runDay(THU), runDay(SAT)] },
      runs: [run(TUE), run(THU)],
      now: new Date(2026, 8, 20, 21, 0),
    });
    const monday = onMonday({
      programState: rolled(),
      runs: [run(TUE), run(THU)],
    });
    expect(sunday.runs).toMatchObject({ done: 2, planned: 3 });
    expect(monday.runs).toEqual(sunday.runs);
  });

  it("counts a run it marked done by hand, with no run behind it", () => {
    const mark = { [`day-${SAT}`]: { completedAt: 0 } };
    expect(
      onMonday({ programState: rolled(mark), runs: [run(TUE)] }).runs
    ).toMatchObject({ done: 2, planned: 3 });
    // And a mark still on the plan's own list, as a rollover from before
    // the archive left it.
    expect(
      onMonday({
        programState: { ...rolled(), manualCompletions: mark },
        runs: [run(TUE)],
      }).runs
    ).toMatchObject({ done: 2, planned: 3 });
    expect(
      weekDaysTrained({
        weekKey: WEEK,
        profile: { weekSchedule: LIFT_AND_RUN },
        programState: rolled(mark),
        workouts: [],
        runs: [run(TUE)],
        now: new Date(2026, 8, 21, 9, 0),
      }).map((d) => d.runMinutes)
    ).toEqual([null, 30, null, null, null, 0, null]);
  });

  it("leaves the plan's own week to its own run days", () => {
    const thisWeek = trainingWeek({
      weekKey: "2026-09-21",
      profile: { weekSchedule: LIFT_AND_RUN },
      programState: rolled(),
      workouts: [],
      runs: [],
      now: new Date(2026, 8, 21, 9, 0),
    });
    expect(thisWeek.runs.planned).toBe(3);
  });
});

describe("runs done", () => {
  it("count the runs that count, on the day each belongs to", () => {
    const counts = week({
      runs: [
        run(MON),
        run(SUN),
        // Started on the Sunday before, finished on this Monday: last week's.
        run("2026-09-13"),
        run("2026-09-21"),
      ],
    });
    expect(counts.runs.done).toBe(2);
  });

  it("leave out a run saved anyway, flagged invalid, or too short", () => {
    const counts = week({
      runs: [
        run(MON),
        run(TUE, { savedAnyway: true }),
        run(WED, { isInvalid: true }),
        run(THU, { distance: 30 }),
        run(FRI, { duration: 20 }),
      ],
    });
    expect(counts.runs.done).toBe(1);
  });

  it("count a planned run marked done by hand, with no run to show", () => {
    const counts = week({
      programState: {
        runDays: [runDay(TUE), runDay(THU)],
        manualCompletions: { [`day-${TUE}`]: { completedAt: 0 } },
      },
    });
    expect(counts.runs).toMatchObject({ done: 1, planned: 2 });
  });

  it("count a marked run once when a run that counts is on that day", () => {
    const counts = week({
      programState: {
        runDays: [runDay(TUE)],
        manualCompletions: { [`day-${TUE}`]: { completedAt: 0 } },
      },
      runs: [run(TUE)],
    });
    expect(counts.runs.done).toBe(1);
  });

  /* C2 (engine audit, 30 November 2026): a run done a day early is not
     claimed for the planned day (PR-J-Q1 P1), so the day shows open and
     offers Mark as done; tapping it counted the one run twice. */
  it("count a run done a day early once when its planned day is marked done", () => {
    const counts = week({
      programState: {
        runDays: [runDay(TUE), runDay(THU)],
        manualCompletions: { [`day-${THU}`]: { completedAt: 0 } },
      },
      runs: [run(WED)],
    });
    expect(counts.runs).toMatchObject({ done: 1, planned: 2 });
  });

  it("count a run paired with a planned run once (Eng2 call 2)", () => {
    const paired = week({
      programState: {
        runDays: [runDay(TUE), runDay(THU)],
        manualCompletions: {
          [`day-${THU}`]: { completedAt: 0, savedRunId: `run-${MON}` },
        },
      },
      runs: [run(MON)],
    });
    expect(paired.runs).toMatchObject({ done: 1, planned: 2 });
    // A pairing whose run is not one the week counts is a mark by hand.
    const gone = week({
      programState: {
        runDays: [runDay(TUE), runDay(THU)],
        manualCompletions: {
          [`day-${THU}`]: { completedAt: 0, savedRunId: "deleted" },
        },
      },
    });
    expect(gone.runs.done).toBe(1);
  });

  it("let a run stand only for the next day's mark", () => {
    const counts = week({
      programState: {
        runDays: [runDay(TUE), runDay(THU)],
        manualCompletions: {
          [`day-${TUE}`]: { completedAt: 0 },
          [`day-${THU}`]: { completedAt: 0 },
        },
      },
      runs: [run(WED)],
    });
    // The Wednesday run stands for Thursday's mark; Tuesday's is its own.
    expect(counts.runs.done).toBe(2);
  });

  it("count a mark and a run days apart as two", () => {
    const counts = week({
      programState: {
        runDays: [runDay(TUE)],
        manualCompletions: { [`day-${TUE}`]: { completedAt: 0 } },
      },
      runs: [run(SAT)],
    });
    expect(counts.runs.done).toBe(2);
  });

  it("count a run on a planned day as that day's, beside another's mark", () => {
    const counts = week({
      programState: {
        runDays: [runDay(TUE), runDay(THU)],
        manualCompletions: { [`day-${THU}`]: { completedAt: 0 } },
      },
      runs: [run(TUE)],
    });
    expect(counts.runs.done).toBe(2);
  });

  it("count a planned run marked done under an older plan", () => {
    const counts = week({
      programState: {
        runDays: [
          runDay(TUE, {
            status: "completed_exact",
          } as Partial<ScheduledRunDay>),
        ],
      },
    });
    expect(counts.runs.done).toBe(1);
  });

  it("do not count a run marked done by hand before it was planned for", () => {
    // Joined on the Thursday; a Tuesday mark is from before the account.
    const counts = week({
      profile: { weekSchedule: LIFT_AND_RUN, createdAt: createdOn(THU) },
      programState: {
        runDays: [runDay(TUE)],
        manualCompletions: { [`day-${TUE}`]: { completedAt: 0 } },
      },
    });
    expect(counts.runs.done).toBe(0);
  });
});

describe("kilometres", () => {
  it("are the runs that count, to one decimal", () => {
    const counts = week({
      runs: [
        run(MON, { distance: 5210 }),
        run(TUE, { distance: 10_480 }),
        run(WED, { distance: 9000, savedAnyway: true }),
      ],
    });
    expect(counts.runs.km).toBe(15.7);
  });
});

describe("weekDone: the same count, for a screen that shows only what was done", () => {
  it("counts exactly what trainingWeek counts done", () => {
    const programState = {
      runDays: [runDay(TUE), runDay(THU)],
      manualCompletions: { [`day-${THU}`]: { completedAt: NOW } },
    };
    const workouts = [{ date: MON }, { date: SAT }, { date: "2026-09-21" }];
    const runs = [
      run(TUE),
      run(WED, { isInvalid: true }),
      run(SUN, { distance: 7300 }),
    ];
    const full = week({ programState, workouts, runs });
    const done = weekDone({
      weekKey: WEEK,
      programState,
      workouts,
      runs,
      now: NOW,
    });
    expect(done.lifts).toBe(full.lifts.done);
    expect(done.runs).toBe(full.runs.done);
    expect(done.metres / 1000).toBe(full.runs.km);
    expect(done).toEqual({ lifts: 2, runs: 3, metres: 12300 });
  });

  it("counts what was recorded when it is given no plan", () => {
    expect(
      weekDone({ weekKey: WEEK, workouts: [{ date: MON }], runs: [run(TUE)] })
    ).toEqual({ lifts: 1, runs: 1, metres: 5000 });
  });

  it("names the week's runs that count, for a figure made of them", () => {
    const runs = [run(MON), run(TUE, { savedAnyway: true }), run("2026-09-21")];
    expect(weekRunsThatCount(WEEK, runs).map((r) => r.day)).toEqual([MON]);
  });
});

describe("weekDays", () => {
  it("is Monday to Sunday", () => {
    expect(weekDays(WEEK)).toEqual([
      "2026-09-14",
      "2026-09-15",
      "2026-09-16",
      "2026-09-17",
      "2026-09-18",
      "2026-09-19",
      "2026-09-20",
    ]);
  });
});

/* The weekly recap's picture of the week (owner, 29 November 2026): each
   day's sessions as the counts count them, with the minutes they took. */
describe("weekDaysTrained", () => {
  const days = (input: Partial<Parameters<typeof weekDaysTrained>[0]> = {}) =>
    weekDaysTrained({
      weekKey: WEEK,
      profile: { weekSchedule: LIFT_AND_RUN },
      programState: null,
      workouts: [],
      runs: [],
      now: NOW,
      ...input,
    });

  it("gives each day its lifts' and runs' minutes, null for none", () => {
    const week = days({
      workouts: [
        { date: MON, durationMinutes: 52 },
        { date: THU, durationMinutes: 40 },
        { date: THU, durationMinutes: 20 },
        { date: "2026-09-13", durationMinutes: 60 }, // the Sunday before
      ],
      runs: [run(TUE, { duration: 1800 }), run(THU, { duration: 2700 })],
    });
    expect(week.map((d) => d.day)).toEqual([MON, TUE, WED, THU, FRI, SAT, SUN]);
    expect(week.map((d) => [d.liftMinutes, d.runMinutes])).toEqual([
      [52, null],
      [null, 30],
      [null, null],
      [60, 45],
      [null, null],
      [null, null],
      [null, null],
    ]);
  });

  it("draws the runs the counts count, and a run marked done by hand", () => {
    const programState = {
      runDays: [runDay(TUE), runDay(FRI)],
      manualCompletions: { [`day-${FRI}`]: { completedAt: 0 } },
    } as Parameters<typeof trainingWeek>[0]["programState"];
    const input = {
      programState,
      // Saved anyway: it counts nowhere, so it is not drawn.
      runs: [run(TUE), run(WED, { savedAnyway: true })],
    };
    const week = days(input);
    expect(week.map((d) => d.runMinutes)).toEqual([
      null,
      30,
      null,
      null,
      0, // done by hand: drawn, with no minutes behind it
      null,
      null,
    ]);
    // The picture's days are the count's sessions, day for day.
    const drawn = week.filter((d) => d.runMinutes !== null).length;
    expect(drawn).toBe(trainingWeek({ ...baseWeek(), ...input }).runs.done);
  });

  it("marks the days before the account began", () => {
    const week = days({ profile: { createdAt: createdOn(WED) } });
    expect(week.map((d) => d.beforeStart)).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  /** `week`'s defaults, as an input to `trainingWeek`. */
  function baseWeek(): Parameters<typeof trainingWeek>[0] {
    return {
      weekKey: WEEK,
      profile: { weekSchedule: LIFT_AND_RUN },
      programState: null,
      workouts: [],
      runs: [],
      now: NOW,
    };
  }
});
