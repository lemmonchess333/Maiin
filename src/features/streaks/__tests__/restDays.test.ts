/**
 * The plan's rest days, which keep the streak (App1 Q32, 13 November 2026).
 *
 * Read as Home reads a day: the week schedule for the lifts, the plan's
 * dated run days for the runs, and a race's last days with no lifting. A
 * person with no plan has none.
 */
import { describe, expect, it } from "vitest";
import type { ProgramState } from "@/features/program/programTypes";
import {
  keptThroughAfter,
  planHoldsSessions,
  quietDay,
  quietDays,
  type StreakPlan,
} from "../restDays";

const isPlannedRestDay = (...args: Parameters<typeof quietDay>) =>
  quietDay(...args) === "rest";
const plannedRestDays = (...args: Parameters<typeof quietDays>) =>
  quietDays(...args).rest;

// Wednesday 11 November 2026. Its week runs Monday 9 to Sunday 15.
const TODAY = "2026-11-11";

type Day = "rest" | "lift" | "run" | "both";
/** A week schedule from Sunday (0) to Saturday (6). */
const week = (...types: Day[]) => types.map((type, day) => ({ day, type }));

/** Lifts on Monday, Wednesday and Friday. */
const THREE_DAY_LIFTER: StreakPlan = {
  profile: {
    weekSchedule: week("rest", "lift", "rest", "lift", "rest", "lift", "rest"),
  },
  startKey: "2026-09-01",
  programState: null,
};

const runDay = (date: string, dayIndex: number) => ({
  id: `run-${date}`,
  date,
  weekKey: "2026-11-09",
  dayIndex,
  templateId: "easy_run",
  type: "easy",
  status: "planned" as const,
});

/** Runs on Tuesday, Thursday, Saturday and Sunday; a 10K on Sunday 15
 *  November, and its taper week holds only Tuesday's run and the race. */
const TAPERING_RUNNER: StreakPlan = {
  profile: {
    weekSchedule: week("run", "rest", "run", "rest", "run", "rest", "run"),
  },
  startKey: "2026-09-01",
  programState: {
    runDays: [runDay("2026-11-10", 2), runDay("2026-11-15", 0)],
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance: "10k", targetDate: "2026-11-15" },
    },
  } as unknown as ProgramState,
};

/** Runs on Tuesday and Thursday, off since the Tuesday of the week before
 *  last (D2), and back on Wednesday 11 November. */
const STOPPED_RUNNER = (
  runPlan: Record<string, unknown>,
  runDays: unknown[] = [],
  runsOff?: ProgramState["runsOff"]
): StreakPlan => ({
  profile: {
    weekSchedule: week("rest", "rest", "run", "rest", "run", "rest", "rest"),
  },
  startKey: "2026-09-01",
  programState: { runDays, runPlan, runsOff } as unknown as ProgramState,
});

describe("the days held for being ill or hurt (D2)", () => {
  it("are every day the runs of a plan with no lifts are off, and stay so once they are back", () => {
    const off = STOPPED_RUNNER({
      mode: "rolling",
      pause: { kind: "stopped", since: "2026-10-27", askedWeek: "2026-11-09" },
    });
    const days = ["2026-10-27", "2026-11-03", "2026-11-10", "2026-11-12"];
    for (const day of days) expect(quietDay(day, off, TODAY), day).toBe("held");
    // The week before, the plan still held the runs.
    expect(quietDay("2026-10-20", off, TODAY)).toBeNull();

    const back = STOPPED_RUNNER(
      {
        mode: "rolling",
        comingBack: {
          lastRun: "2026-10-22",
          back: TODAY,
          daysOff: 21,
          before: {
            longestKm: 14,
            longestMinutes: 80,
            otherMinutes: 90,
            ranHard: true,
            backToBack: false,
          },
          pausedFrom: "2026-10-27",
        },
      },
      [runDay("2026-11-12", 4)],
      [{ from: "2026-10-27", until: TODAY }]
    );
    // The streak those days kept does not break on the day it is better.
    expect(quietDay("2026-10-29", back, TODAY)).toBe("held");
    expect(quietDay("2026-11-03", back, TODAY)).toBe("held");
    expect(quietDay("2026-11-12", back, TODAY)).toBeNull();
    expect(quietDay("2026-10-20", back, TODAY)).toBeNull();
    // A planned rest day either side of it is rest, and counts.
    expect(quietDay("2026-10-26", back, TODAY)).toBe("rest");
    expect(quietDay("2026-11-13", back, TODAY)).toBe("rest");
  });

  it("are the days off and no others, once better late in the week", () => {
    // Well again on Thursday 12, the run back that day and a lift on Friday.
    const plan: StreakPlan = {
      profile: {
        weekSchedule: week("rest", "lift", "run", "lift", "run", "lift", "run"),
      },
      startKey: "2026-09-01",
      programState: {
        runDays: [],
        runPlan: { mode: "rolling" },
        runsOff: [{ from: "2026-11-09", until: "2026-11-12", lifts: true }],
      } as unknown as ProgramState,
    };
    const { rest, held } = quietDays(plan, "2026-11-09", "2026-11-15", TODAY);
    expect([...held]).toEqual(["2026-11-09", "2026-11-10", "2026-11-11"]);
    expect([...rest]).toEqual(["2026-11-15"]);
    // Runs off for something that hurts leave the lifts asked for, and the
    // week's rest days beside them: only the run days are held.
    const hurt = structuredClone(plan);
    hurt.programState!.runsOff = [{ from: "2026-11-02", until: "2026-11-12" }];
    const sore = quietDays(hurt, "2026-11-02", "2026-11-11", TODAY);
    expect([...sore.held]).toEqual([
      "2026-11-03",
      "2026-11-05",
      "2026-11-07",
      "2026-11-10",
    ]);
    expect([...sore.rest]).toEqual(["2026-11-08"]);
    // Still ill, from today.
    const ill = {
      ...plan,
      programState: {
        runDays: [],
        runPlan: {
          mode: "rolling",
          pause: { kind: "ill", since: TODAY, askedWeek: "2026-11-09" },
        },
      } as unknown as ProgramState,
    };
    expect(quietDay("2026-11-11", ill, TODAY)).toBe("held");
    expect(quietDay("2026-11-13", ill, TODAY)).toBe("held");
    expect(quietDay("2026-11-15", ill, TODAY)).toBe("held");
    expect(quietDay("2026-11-09", ill, TODAY)).toBeNull();
    // Nobody knows when it ends, and the evening nudge reads this: weeks away
    // from the app, it still asks for nothing.
    expect(keptThroughAfter("2026-11-11", ill, TODAY) > "2027-01-01").toBe(
      true
    );
  });
});

describe("the plan's rest days", () => {
  it("protects a run taken out of a crowded week, but keeps a lift on the same day", () => {
    const dropped = {
      ...runDay("2026-11-10", 2),
      status: "skipped",
      skipReason: "crowded",
    };
    const runner = STOPPED_RUNNER({}, [
      dropped,
      { ...runDay("2026-11-12", 4), status: "skipped" },
    ]);
    expect(quietDay("2026-11-10", runner, TODAY)).toBe("rest");
    expect(quietDay("2026-11-12", runner, TODAY)).toBeNull();
    expect(
      quietDay(
        "2026-11-10",
        {
          ...runner,
          profile: {
            weekSchedule: week(
              "rest",
              "rest",
              "both",
              "rest",
              "run",
              "rest",
              "rest"
            ),
          },
        },
        TODAY
      )
    ).toBeNull();
  });

  it("keeps already held dates after switching to no training plan", () => {
    const plan = STOPPED_RUNNER(
      {},
      [],
      [{ from: "2026-11-09", until: TODAY, lifts: true }]
    );
    plan.profile = { weekSchedule: week(...Array<Day>(7).fill("rest")) };
    const { held, rest } = quietDays(plan, "2026-11-09", "2026-11-15", TODAY);
    expect([...held]).toEqual(["2026-11-09", "2026-11-10"]);
    expect(rest.size).toBe(0);
  });

  it("keeps the full week off after a marathon before and after the plan rolls", () => {
    const race = "2026-11-08";
    const goal = { distance: "marathon", targetDate: race };
    const runner = {
      ...STOPPED_RUNNER({
        mode: "race_prep",
        phase: "recovery",
        raceGoal: goal,
      }),
      profile: {
        weekSchedule: week("run", "run", "run", "run", "run", "run", "run"),
      },
    };
    expect(keptThroughAfter(race, runner, race)).toBe("2026-11-15");
    runner.programState!.runPlan!.emptyRunWeekKey = "2026-11-09";
    expect(keptThroughAfter(race, runner, TODAY)).toBe("2026-11-15");
    expect(quietDay("2026-11-16", runner, TODAY)).toBeNull();
    // An upcoming race booked straight after finishing keeps the same rest.
    const successor = STOPPED_RUNNER({
      mode: "race_prep",
      raceGoal: { distance: "10k", targetDate: "2027-01-20" },
      recoveryRace: goal,
    });
    expect(quietDay("2026-11-10", successor, TODAY)).toBe("rest");
    // Having the race on the calendar does not prove it was run.
    const booked = STOPPED_RUNNER({ mode: "race_prep", raceGoal: goal });
    expect(quietDay("2026-11-10", booked, TODAY)).toBeNull();
  });

  it("hold a run weekday of a week gone by that the plan gave no run on", () => {
    // Five run days, three runs a week off the run and walk ladder.
    const ladder: StreakPlan = {
      ...TAPERING_RUNNER,
      programState: {
        ...TAPERING_RUNNER.programState!,
        restedRunDays: ["2026-10-01", "2026-11-05"],
      },
    };
    expect(isPlannedRestDay("2026-11-05", ladder, TODAY)).toBe(true);
    expect(isPlannedRestDay("2026-10-01", ladder, TODAY)).toBe(true);
    expect(isPlannedRestDay("2026-11-03", ladder, TODAY)).toBe(false);
  });

  it("are the days a three-day lifter's week holds no lift", () => {
    expect([
      ...plannedRestDays(THREE_DAY_LIFTER, "2026-11-09", "2026-11-15", TODAY),
    ]).toEqual(["2026-11-10", "2026-11-12", "2026-11-14", "2026-11-15"]);
  });

  it("follow a taper week's runs, where the plan has written them", () => {
    // This week: Thursday's and Saturday's runs are not in the taper.
    expect(isPlannedRestDay("2026-11-12", TAPERING_RUNNER, TODAY)).toBe(true);
    expect(isPlannedRestDay("2026-11-14", TAPERING_RUNNER, TODAY)).toBe(true);
    expect(isPlannedRestDay("2026-11-10", TAPERING_RUNNER, TODAY)).toBe(false);
    // Race day is a run.
    expect(isPlannedRestDay("2026-11-15", TAPERING_RUNNER, TODAY)).toBe(false);
    // Last week is read from the pattern: Thursday was a run day then.
    expect(isPlannedRestDay("2026-11-05", TAPERING_RUNNER, TODAY)).toBe(false);
    expect(isPlannedRestDay("2026-11-02", TAPERING_RUNNER, TODAY)).toBe(true);
  });

  it("hold no lifting in a race's last two days", () => {
    // A hybrid racer who lifts on Fridays: Friday 13 is two days out.
    const hybrid: StreakPlan = {
      ...TAPERING_RUNNER,
      profile: {
        weekSchedule: week("run", "lift", "run", "rest", "run", "lift", "run"),
      },
    };
    expect(isPlannedRestDay("2026-11-13", hybrid, TODAY)).toBe(true);
    // Last Friday's lift was a lift.
    expect(isPlannedRestDay("2026-11-06", hybrid, TODAY)).toBe(false);
    // Monday's lift, six days out, stands.
    expect(isPlannedRestDay("2026-11-09", hybrid, TODAY)).toBe(false);
  });

  it("start on the day the account began", () => {
    const joined: StreakPlan = { ...THREE_DAY_LIFTER, startKey: "2026-11-11" };
    expect(isPlannedRestDay("2026-11-10", joined, TODAY)).toBe(false);
    expect(isPlannedRestDay("2026-11-12", joined, TODAY)).toBe(true);
  });

  it("are none for a person with no plan", () => {
    const noProfile: StreakPlan = {
      profile: null,
      startKey: null,
      programState: null,
    };
    // Food only, or running freely with no days set: nothing planned.
    const nothingPlanned: StreakPlan = {
      profile: { weekSchedule: week(...Array<Day>(7).fill("rest")) },
      startKey: null,
      programState: { runDays: [] } as unknown as ProgramState,
    };
    for (const plan of [noProfile, nothingPlanned]) {
      expect(planHoldsSessions(plan)).toBe(false);
      expect(
        plannedRestDays(plan, "2026-11-02", "2026-11-15", TODAY).size
      ).toBe(0);
    }
    expect(planHoldsSessions(THREE_DAY_LIFTER)).toBe(true);
  });
});

describe("the day a streak is kept through", () => {
  it("runs on over the rest days straight after the day it ends", () => {
    // Monday's lift keeps it through Tuesday; Friday's through the weekend.
    expect(keptThroughAfter("2026-11-09", THREE_DAY_LIFTER, TODAY)).toBe(
      "2026-11-10"
    );
    expect(keptThroughAfter("2026-11-13", THREE_DAY_LIFTER, TODAY)).toBe(
      "2026-11-15"
    );
    // The taper: Tuesday's run keeps it to Saturday, the eve of the race.
    expect(keptThroughAfter("2026-11-10", TAPERING_RUNNER, TODAY)).toBe(
      "2026-11-14"
    );
  });

  it("is the day itself with no plan", () => {
    expect(
      keptThroughAfter(
        "2026-11-09",
        { profile: null, startKey: null, programState: null },
        TODAY
      )
    ).toBe("2026-11-09");
  });
});
