/**
 * The streak with the plan's rest days (App1 Q32, 13 November 2026): "the
 * streak stays as days, with covered rest days".
 *
 * A planned rest day neither breaks the streak nor asks for a session: it
 * is a day of the streak, as a logged day is, and spends no grace. A day
 * the plan held a session and nothing was logged is what it was under
 * Streak1: one in any seven is forgiven, a second within the week ends the
 * streak. A person with no plan has no rest days, so every day asks for a
 * log, as before.
 *
 * The rest days come from the plan as the app reads it (`restDays.ts`), so
 * these walk the real plans, not hand-built sets.
 */
import { describe, expect, it } from "vitest";
import type { ProgramState } from "@/features/program/programTypes";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { keptThroughAfter, quietDays, type StreakPlan } from "../restDays";
import {
  computeStreakSpan,
  computeStreakState,
  streakAcross,
  type StreakAnchor,
} from "../useStreaks";

type Day = "rest" | "lift" | "run" | "both";
const week = (...types: Day[]) => types.map((type, day) => ({ day, type }));

/** Lifts on Monday, Wednesday and Friday. */
const THREE_DAY_LIFTER: StreakPlan = {
  profile: {
    weekSchedule: week("rest", "lift", "rest", "lift", "rest", "lift", "rest"),
  },
  startKey: "2026-09-01",
  programState: null,
};
const NO_PLAN: StreakPlan = {
  profile: null,
  startKey: null,
  programState: null,
};

/** Noon on a day, as the hook reads one (`parseLocalDate(todayKey)`). */
const at = (key: string) => {
  const d = parseLocalDate(key);
  d.setHours(12);
  return d;
};
const quietOn = (plan: StreakPlan, today: string) =>
  quietDays(
    plan,
    localDateString(addLocalDays(parseLocalDate(today), -90)),
    today,
    today
  );
const restDaysOn = (plan: StreakPlan, today: string) =>
  quietOn(plan, today).rest;
const streakOn = (plan: StreakPlan, logged: string[], today: string) =>
  computeStreakState(new Set(logged), null, at(today), restDaysOn(plan, today));

/** The lifter's lifts and nothing else, Monday 26 October to Wednesday 11
 *  November: no meal logged, no run. */
const LIFTS = [
  "2026-10-26",
  "2026-10-28",
  "2026-10-30",
  "2026-11-02",
  "2026-11-04",
  "2026-11-06",
  "2026-11-09",
  "2026-11-11",
];

describe("a rest day kept", () => {
  it("counts as a day of the streak and spends no grace", () => {
    // Monday lifted, Tuesday rested as planned, Wednesday lifted.
    const span = computeStreakSpan(
      new Set(["2026-11-09", "2026-11-11"]),
      at("2026-11-11"),
      undefined,
      new Set(["2026-11-10"])
    );
    expect(span.streak).toBe(3);
    expect(span.restDates).toEqual(["2026-11-10"]);
    expect(span.bridgedDates).toEqual([]);
  });

  it("keeps the streak the morning after, before anything is logged", () => {
    // Thursday morning after Wednesday's lift: Tuesday rested, Wednesday
    // lifted. Under Streak1 alone the morning after a rest read 0.
    const state = streakOn(THREE_DAY_LIFTER, LIFTS, "2026-11-12");
    // Today, Thursday, is a rest day too: it counts.
    expect(state.live.streak).toBe(18);
    expect(state.live.endDate).toBe("2026-11-12");
    // The stored pair ends on the last logged day, rest days after it walked
    // again from the plan.
    expect(state.anchor).toEqual({ streak: 17, lastActiveDate: "2026-11-11" });
    expect(state.endDate).toBe("2026-11-12");
  });

  it("is still named once the pair is saved and the walk stops at it", () => {
    // The pair saved this morning ends today: the walk credits it at once,
    // and the days it covered come from the walk over what it can see.
    const first = streakOn(THREE_DAY_LIFTER, LIFTS, "2026-11-11");
    const again = computeStreakState(
      new Set(LIFTS),
      first.anchor,
      at("2026-11-11"),
      restDaysOn(THREE_DAY_LIFTER, "2026-11-11")
    );
    expect(again.live.streak).toBe(17);
    expect(again.live.restDates).toEqual(first.live.restDates);
  });

  it("never starts a streak on its own", () => {
    // Nothing logged before Tuesday's rest: nothing to keep.
    const span = computeStreakSpan(
      new Set(["2026-10-01"]),
      at("2026-11-10"),
      undefined,
      new Set(["2026-11-10", "2026-11-09"])
    );
    expect(span.streak).toBe(0);
    expect(span.endDate).toBeNull();
  });

  it("is never more than a day: the stored pair walks back to the same streak", () => {
    // The next day's walk from the saved pair, with nothing older read.
    const thursday = streakOn(THREE_DAY_LIFTER, LIFTS, "2026-11-12");
    const friday = computeStreakState(
      new Set(["2026-11-11"]),
      thursday.anchor,
      at("2026-11-13"),
      restDaysOn(THREE_DAY_LIFTER, "2026-11-13")
    );
    // Friday is a lifting day, nothing logged yet: the streak ends on
    // Thursday's rest, 18 days.
    expect(friday.live.streak).toBe(18);
  });
});

describe("a missed training day", () => {
  it("is forgiven once in any seven, as Streak1 forgives a day", () => {
    // Wednesday's lift not done; Thursday is rest.
    const logged = LIFTS.filter((d) => d !== "2026-11-11");
    const state = streakOn(THREE_DAY_LIFTER, logged, "2026-11-12");
    expect(state.live.streak).toBe(18);
    expect(state.live.bridgedDates).toEqual(["2026-11-11"]);
  });

  it("a second within the week ends the streak, rest days or not", () => {
    // Monday's and Wednesday's lifts both missed, two days apart.
    const logged = LIFTS.filter(
      (d) => d !== "2026-11-11" && d !== "2026-11-09"
    );
    const state = streakOn(THREE_DAY_LIFTER, logged, "2026-11-12");
    expect(state.live.streak).toBe(0);
  });

  it("is answered by the next log, which keeps the streak", () => {
    // Lifts to Friday 6, then Monday's missed: on Tuesday, a rest day,
    // Monday is the one forgiven day and the streak stands.
    const logged = ["2026-11-02", "2026-11-04", "2026-11-06"];
    const tuesday = streakOn(THREE_DAY_LIFTER, logged, "2026-11-10");
    expect(tuesday.live.streak).toBe(9);
    expect(tuesday.live.bridgedDates).toEqual(["2026-11-09"]);
    // Wednesday's lift done: it goes on from there.
    const wednesday = streakOn(
      THREE_DAY_LIFTER,
      [...logged, "2026-11-11"],
      "2026-11-11"
    );
    expect(wednesday.live.streak).toBe(10);
  });

  it("two missed sessions end it, however many rest days lie between", () => {
    // One lift a week, on Mondays, logged on 2 November and then not again:
    // Monday 9 is forgiven; by Tuesday 17 Monday 16 is a second missed
    // session, a week after the first, with nothing logged between.
    const weekly: StreakPlan = {
      profile: {
        weekSchedule: week(
          "rest",
          "lift",
          "rest",
          "rest",
          "rest",
          "rest",
          "rest"
        ),
      },
      startKey: "2026-09-01",
      programState: null,
    };
    expect(streakOn(weekly, ["2026-11-02"], "2026-11-10").live.streak).toBe(9);
    expect(streakOn(weekly, ["2026-11-02"], "2026-11-17").live.streak).toBe(0);
  });
});

describe("a week of a three-day lifter", () => {
  it("logging only the lifts keeps a streak of every day", () => {
    const state = streakOn(THREE_DAY_LIFTER, LIFTS, "2026-11-11");
    // Monday 26 October to Wednesday 11 November: 17 days, 8 of them lifts.
    expect(state.live.streak).toBe(17);
    expect(state.live.restDates).toHaveLength(9);
    expect(state.live.bridgedDates).toEqual([]);
  });

  it("the streak a lift adds to is the one shown (a post's milestone)", () => {
    const logged = LIFTS.filter((d) => d !== "2026-11-11");
    const across = streakAcross(
      new Set(logged),
      null,
      "2026-11-11",
      at("2026-11-11"),
      restDaysOn(THREE_DAY_LIFTER, "2026-11-11")
    );
    expect(across).toEqual({ before: 16, after: 17 });
  });

  it("is kept through the weekend by Friday's lift", () => {
    expect(keptThroughAfter("2026-11-13", THREE_DAY_LIFTER, "2026-11-13")).toBe(
      "2026-11-15"
    );
  });
});

describe("a runner with a race taper", () => {
  const runDay = (date: string, dayIndex: number) => ({
    id: `run-${date}`,
    date,
    weekKey: "2026-11-09",
    dayIndex,
    templateId: "easy_run",
    type: "easy",
    status: "planned" as const,
  });
  /** Runs Tuesday, Thursday, Saturday and Sunday; the taper week before
   *  Sunday 15 November's 10K holds Tuesday's run and the race. */
  const RACER: StreakPlan = {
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
  /** Last week's four runs and this week's Tuesday. */
  const RUNS = [
    "2026-11-03",
    "2026-11-05",
    "2026-11-07",
    "2026-11-08",
    "2026-11-10",
  ];

  it("rests through the days the taper dropped, up to the race", () => {
    // Saturday 14, the eve of the race, with nothing logged since Tuesday.
    const state = streakOn(RACER, RUNS, "2026-11-14");
    // Tuesday 3 to Saturday 14: 12 days, five of them runs.
    expect(state.live.streak).toBe(12);
    expect(state.live.bridgedDates).toEqual([]);
    expect(keptThroughAfter("2026-11-10", RACER, "2026-11-14")).toBe(
      "2026-11-14"
    );
    // Race morning, before the race is logged: still 12.
    expect(streakOn(RACER, RUNS, "2026-11-15").live.streak).toBe(12);
  });

  it("read from the pattern alone, the dropped runs would have been days missed", () => {
    // Thursday 12 and Saturday 14 hold runs in the pattern: the first is
    // forgiven, the second ends the streak by race morning.
    const pattern: StreakPlan = { ...RACER, programState: null };
    expect(streakOn(pattern, RUNS, "2026-11-15").live.streak).toBe(0);
  });
});

describe("days ill or hurt (D2): the streak stands still", () => {
  const dayAfter = (key: string, n: number) =>
    localDateString(addLocalDays(parseLocalDate(key), n));
  const RUNNER = week("run", "rest", "run", "rest", "run", "rest", "rest");

  /** The app opened every day from `from` for `days` days: each visit reads
   *  90 days back and stores the pair the next one starts from. */
  function visits(
    schedule: ReturnType<typeof week>,
    logged: readonly string[],
    from: string,
    days: number,
    pause: { kind: "ill" | "stopped"; since: string; until?: string }
  ) {
    let stored: StreakAnchor | null = null;
    return Array.from({ length: days }, (_, n) => {
      const today = dayAfter(from, n);
      const { kind, since, until } = pause;
      const over = until !== undefined && today >= until;
      const plan: StreakPlan = {
        profile: { weekSchedule: schedule },
        startKey: "2026-01-01",
        programState: (today < since
          ? null
          : over
            ? {
                runDays: [],
                runsOff: [
                  {
                    from: since,
                    until,
                    ...(kind === "ill" && { lifts: true }),
                  },
                ],
              }
            : {
                runDays: [],
                runPlan: { pause: { kind, since, askedWeek: since } },
              }) as unknown as ProgramState,
      };
      const { rest, held } = quietOn(plan, today);
      const window = dayAfter(today, -90);
      const state = computeStreakState(
        new Set(logged.filter((d) => d <= today && d >= window)),
        stored,
        at(today),
        rest,
        held
      );
      stored = state.anchor ?? stored;
      return { today, streak: state.live.streak, stored, live: state.live };
    });
  }

  it("one log and 40 ill days is a streak of 1", () => {
    for (const [schedule, kind] of [
      [THREE_DAY_LIFTER.profile!.weekSchedule!, "ill"],
      [RUNNER, "ill"],
      [RUNNER, "stopped"],
    ] as const) {
      const days = visits(
        schedule as ReturnType<typeof week>,
        ["2026-10-05"],
        "2026-10-05",
        41,
        { kind, since: "2026-10-05" }
      );
      expect(new Set(days.map((d) => d.streak))).toEqual(new Set([1]));
      expect(days.at(-1)!.live.heldDates).toHaveLength(40);
    }
  });

  it("five logs in a year reach no 30-day badge", () => {
    const from = "2026-01-05";
    const logs = [0, 89, 178, 267, 356].map((n) => dayAfter(from, n));
    const days = visits(
      THREE_DAY_LIFTER.profile!.weekSchedule as ReturnType<typeof week>,
      logs,
      from,
      366,
      { kind: "ill", since: from }
    );
    // What the server awards from: the count shown and the stored pair.
    expect(
      Math.max(...days.map((d) => Math.max(d.streak, d.stored?.streak ?? 0)))
    ).toBe(5);
  });

  it("stays where it was through an illness, and the first log after adds one", () => {
    // Lifts Monday, Wednesday, Friday from 5 October; ill from Saturday 24,
    // better on Monday 9 November and back to it that day.
    const lifts = [
      ...["05", "07", "09", "12", "14", "16", "19", "21", "23"].map(
        (d) => `2026-10-${d}`
      ),
      "2026-11-09",
    ];
    const days = visits(
      THREE_DAY_LIFTER.profile!.weekSchedule as ReturnType<typeof week>,
      lifts,
      "2026-10-05",
      36,
      { kind: "ill", since: "2026-10-24", until: "2026-11-09" }
    );
    const on = (key: string) => days.find((d) => d.today === key)!.streak;
    expect(on("2026-10-23")).toBe(19);
    expect(on("2026-10-24")).toBe(19);
    expect(on("2026-11-08")).toBe(19);
    expect(on("2026-11-09")).toBe(20);
  });

  it("counts a day logged while ill", () => {
    const days = visits(
      RUNNER,
      ["2026-10-06", "2026-10-07", "2026-10-10"],
      "2026-10-06",
      8,
      { kind: "ill", since: "2026-10-07" }
    );
    expect(days.map((d) => d.streak)).toEqual([1, 2, 2, 2, 3, 3, 3, 3]);
  });

  it("still ends where the plan's lifts are missed, with only the runs off", () => {
    const both = week("run", "lift", "run", "lift", "run", "lift", "rest");
    const days = visits(both, ["2026-10-05"], "2026-10-05", 10, {
      kind: "stopped",
      since: "2026-10-05",
    });
    // Tuesday's run is held. Wednesday's lift is the one day forgiven, and
    // Friday's ends it.
    expect(days.map((d) => d.streak)).toEqual([1, 1, 1, 2, 2, 0, 0, 0, 0, 0]);
  });

  it("a log deleted from the last day leaves the days before it as they were", () => {
    // 20 days ending Friday 23, held over the weekend, Monday 26 logged.
    const held = new Set(["2026-10-24", "2026-10-25"]);
    const state = computeStreakState(
      new Set(["2026-10-23"]),
      { streak: 21, lastActiveDate: "2026-10-26" },
      at("2026-10-26"),
      undefined,
      held
    );
    expect(state.live.streak).toBe(20);
  });
});

describe("an account with no plan", () => {
  it("has no rest days: the lifts alone hold three days, as under Streak1", () => {
    const state = streakOn(NO_PLAN, LIFTS, "2026-11-11");
    // Wednesday, Tuesday forgiven, Monday; Sunday a second gap in the week.
    expect(state.live.streak).toBe(3);
    expect(state.live.restDates).toEqual([]);
  });

  it("is the walk without rest days, day for day", () => {
    const logged = new Set(LIFTS);
    expect(streakOn(NO_PLAN, LIFTS, "2026-11-12").live).toEqual(
      computeStreakSpan(logged, at("2026-11-12"))
    );
  });
});
