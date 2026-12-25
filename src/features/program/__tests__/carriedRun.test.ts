/**
 * D4: Sunday's long run, done on the Monday after. Which days offer it, what
 * the plan holds either way, that the run fills it and nothing else, and
 * that it is one run in one week.
 */
import { describe, expect, it } from "vitest";
import {
  carriedToMonday,
  carryUndone,
  carriedWeek,
  lateLongRunSince,
  lighterAfterCarry,
  longRunOffer,
  movedToTomorrow,
  type CarryRun,
  type CarryState,
} from "../carriedRun";
import { recentRunning, type DatedRun } from "../layoffDetection";
import { buildPlan } from "../planBuilder";
import type { ProgramState, RunPlan, ScheduledRunDay } from "../programTypes";
import { plannedRunMinutes } from "../runTimeLimits";
import { nextRunWeek } from "../weekRollover";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { claimMapFor } from "@/lib/runClaims";
import { isRunDayComplete } from "@/lib/scheduledRunCompletion";
import { canRescheduleRun } from "@/lib/runReschedule";
import { runsWrittenForWeek } from "@/lib/trainingResolver";

// Mon 18 to Sun 24 May 2026, and the week after.
const LAST = "2026-05-18";
const SUNDAY = "2026-05-24";
const MONDAY = "2026-05-25";

const row = (
  id: string,
  date: string,
  templateId: string,
  over: Partial<ScheduledRunDay> = {}
): ScheduledRunDay => ({
  id,
  date,
  dayIndex: new Date(`${date}T12:00:00Z`).getUTCDay(),
  weekKey: date <= SUNDAY ? LAST : MONDAY,
  templateId,
  type: templateId.startsWith("long")
    ? "long"
    : templateId.startsWith("tempo")
      ? "tempo"
      : "easy",
  completed: false,
  status: "planned",
  ...over,
});
const LONG = row("long", SUNDAY, "long_12k");
const lastWeek = [
  row("tue", "2026-05-19", "easy_30"),
  row("thu", "2026-05-21", "tempo_20"),
  LONG,
];
const thisWeek = [
  row("mon", MONDAY, "easy_30"),
  row("wed", "2026-05-27", "tempo_20"),
  row("sun", "2026-05-31", "long_14k"),
];
const plan = (over: Partial<RunPlan> = {}): RunPlan => ({
  mode: "race_prep",
  currentWeek: 5,
  totalWeeks: 12,
  raceGoal: { distance: "half", targetDate: "2026-07-12" },
  ...over,
});
const onSunday = (over: Partial<CarryState> = {}): CarryState => ({
  runPlan: plan(),
  runDays: lastWeek,
  ...over,
});
const onMonday = (over: Partial<CarryState> = {}): CarryState => ({
  runPlan: plan(),
  runDays: thisWeek,
  runWeekHistory: [{ weekKey: LAST, runDays: lastWeek }],
  ...over,
});
const ran = (
  day: string,
  km: number,
  over: Partial<CarryRun> = {}
): CarryRun => ({ day, distance: km * 1000, duration: km * 360, ...over });
const WEEK = [ran("2026-05-19", 5), ran("2026-05-21", 5)];
const SCHEDULE = [
  { day: 1, type: "both" as const },
  { day: 0, type: "run" as const },
];

describe("when the long run is offered", () => {
  it("on Sunday for tomorrow, and on Monday for today", () => {
    expect(longRunOffer(onSunday(), SUNDAY, WEEK)).toMatchObject({
      when: "tomorrow",
      run: { id: "long" },
    });
    expect(longRunOffer(onMonday(), MONDAY, WEEK)).toMatchObject({
      when: "today",
      run: { id: "long" },
      comesOut: { id: "mon" },
      alreadyRun: false,
    });
  });

  it("Monday only: Tuesday is a new week", () => {
    expect(longRunOffer(onMonday(), "2026-05-26", WEEK)).toBeNull();
    expect(longRunOffer(onSunday(), "2026-05-23", WEEK)).toBeNull();
  });

  it("not once it is done, by a run, its card or a mark", () => {
    const state = onMonday();
    // 70% of its distance is the claim map's bar.
    expect(
      longRunOffer(state, MONDAY, [...WEEK, ran("2026-05-23", 8.4)])
    ).toBeNull();
    expect(
      longRunOffer(state, MONDAY, [...WEEK, ran("2026-05-23", 8.3)])
    ).not.toBeNull();
    expect(
      longRunOffer(state, MONDAY, [
        ...WEEK,
        ran(SUNDAY, 3, { scheduledRunId: "long" }),
      ])
    ).toBeNull();
    expect(
      longRunOffer(
        onMonday({
          runWeekHistory: [
            {
              weekKey: LAST,
              runDays: lastWeek,
              manualCompletions: { long: { completedAt: 1 } },
            },
          ],
        }),
        MONDAY,
        WEEK
      )
    ).toBeNull();
  });

  it("still, when another planned run that week was nearly as long", () => {
    const week = [
      row("tue", "2026-05-19", "easy_50_strides"),
      row("long", SUNDAY, "long_time_60"),
    ];
    const tuesday = { duration: 50 * 60 };
    const offered = (run: CarryRun) =>
      longRunOffer(onSunday({ runDays: week }), SUNDAY, [run]);
    // Tuesday's own 50 minutes, from its card or from a watch.
    expect(
      offered(ran("2026-05-19", 9, { ...tuesday, scheduledRunId: "tue" }))
    ).toMatchObject({ when: "tomorrow", run: { id: "long" } });
    expect(offered(ran("2026-05-19", 9, tuesday))).not.toBeNull();
    // The long run done a day early, where nothing that size was planned.
    expect(offered(ran("2026-05-23", 9, tuesday))).toBeNull();
  });

  it("not to someone who ran nothing that week", () => {
    expect(longRunOffer(onMonday(), MONDAY, [])).toBeNull();
    expect(
      longRunOffer(onMonday(), MONDAY, [
        ran("2026-05-19", 5, { isInvalid: true }),
      ])
    ).toBeNull();
  });

  it("not into race week, a pause, a recovery or a week back from a break", () => {
    const into = (over: Partial<RunPlan>) =>
      longRunOffer(onMonday({ runPlan: plan(over) }), MONDAY, WEEK);
    expect(
      into({ raceGoal: { distance: "half", targetDate: "2026-05-31" } })
    ).toBeNull();
    expect(
      into({
        pause: { kind: "ill", since: LAST, askedWeek: LAST },
      })
    ).toBeNull();
    expect(into({ phase: "recovery" })).toBeNull();
    expect(
      into({
        comingBack: { back: MONDAY, daysOff: 12 } as RunPlan["comingBack"],
      })
    ).toBeNull();
  });

  it("not once Monday's run is done; a run long enough today counts instead", () => {
    const today = (run: CarryRun) =>
      longRunOffer(onMonday(), MONDAY, [...WEEK, run]);
    expect(today(ran(MONDAY, 5))).toBeNull();
    expect(today(ran(MONDAY, 12))).toMatchObject({ alreadyRun: true });
    // Started from Monday's card, it is Monday's.
    expect(today(ran(MONDAY, 12, { scheduledRunId: "mon" }))).toBeNull();
  });

  it("names what the week gives up for it", () => {
    expect(
      longRunOffer(onMonday(), MONDAY, WEEK)?.lighter.map((change) => [
        change.run.id,
        change.templateId,
      ])
    ).toEqual([
      ["wed", "easy_30"],
      ["sun", "long_12k"],
    ]);
  });

  it("not in the taper, nor for more than two hours at their own pace", () => {
    const with_ = (over: Partial<RunPlan>) =>
      longRunOffer(onMonday({ runPlan: plan(over) }), MONDAY, WEEK);
    // Three weeks to a half: this week is the taper's first.
    expect(
      with_({ raceGoal: { distance: "half", targetDate: "2026-06-14" } })
    ).toBeNull();
    expect(
      with_({ raceGoal: { distance: "half", targetDate: "2026-06-21" } })
    ).not.toBeNull();
    // 12 km: 2 hours at 10:00 /km, and more at 10:30.
    expect(with_({ runsPaceSPerKm: 600 })).not.toBeNull();
    expect(with_({ runsPaceSPerKm: 630 })).toBeNull();
  });

  it("only a long run, and not an ultra's second", () => {
    const with_ = (run: ScheduledRunDay) =>
      longRunOffer(
        onMonday({
          runWeekHistory: [
            { weekKey: LAST, runDays: [...lastWeek.slice(0, 2), run] },
          ],
        }),
        MONDAY,
        WEEK
      );
    expect(with_(row("e", SUNDAY, "easy_50"))).toBeNull();
    expect(
      with_(row("s", SUNDAY, "long_12k", { status: "skipped" }))
    ).toBeNull();
  });

  it("has the screens read last week's runs, on that Monday alone", () => {
    expect(lateLongRunSince(onMonday(), MONDAY)).toBe(LAST);
    expect(lateLongRunSince(onMonday(), "2026-05-26")).toBeNull();
    expect(
      lateLongRunSince(onMonday({ runWeekHistory: undefined }), MONDAY)
    ).toBeNull();
  });
});

describe("Sunday's Tomorrow", () => {
  const moved = carriedToMonday(onSunday(), "long", SUNDAY, SCHEDULE)!;

  it("dates the run Monday and keeps what it is", () => {
    expect(moved.runDays?.find((rd) => rd.id === "long")).toEqual({
      ...LONG,
      date: MONDAY,
      dayIndex: 1,
      movedFromDate: SUNDAY,
      movedToDate: MONDAY,
      clashesWithLift: true,
      carried: { from: SUNDAY },
    });
    expect(movedToTomorrow(moved, SUNDAY)?.id).toBe("long");
    expect(movedToTomorrow(moved, MONDAY)).toBeNull();
    // Next week is still to be built, not one with a run in it.
    expect(runsWrittenForWeek(moved as ProgramState, MONDAY, LAST)).toBe(false);
  });

  it("goes back whole", () => {
    expect(
      carryUndone(moved, "long", SUNDAY, SCHEDULE)?.runDays?.map(
        ({ clashesWithLift: _c, ...rd }) => rd
      )
    ).toEqual(lastWeek);
  });

  it("does not move again: Monday only", () => {
    const run = moved.runDays!.find((rd) => rd.id === "long")!;
    expect(canRescheduleRun(run)).toBe(false);
    expect(carriedToMonday(moved, "long", SUNDAY, SCHEDULE)).toBeNull();
  });

  it("counts a run done on the Sunday after all", () => {
    const claims = claimMapFor(
      moved.runDays!,
      [
        {
          id: "r",
          date: SUNDAY,
          distance: 12000,
          scheduledRunId: "long",
        } as never,
      ],
      {},
      SUNDAY
    );
    expect(isRunDayComplete("long", claims)).toBe(true);
  });
});

describe("the week it is done in", () => {
  const lighter = lighterAfterCarry(onMonday(), MONDAY);
  const done = carriedToMonday(onMonday(), "long", MONDAY, SCHEDULE, lighter)!;
  const sessions = (state: Pick<CarryState, "runDays">) =>
    state.runDays!.map((rd) => [rd.id, rd.userOverride || rd.templateId]);

  it("has an easy run for its first hard one, and a shorter long run", () => {
    expect(sessions(done)).toEqual([
      ["long", "long_12k"],
      ["wed", "easy_30"],
      ["sun", "long_12k"],
    ]);
  });

  it("is the same when the run was put off on Sunday", () => {
    const waiting = carriedToMonday(onSunday(), "long", SUNDAY, SCHEDULE)!;
    const run = waiting.runDays!.find((rd) => rd.id === "long")!;
    const built = carriedWeek(
      { runDays: thisWeek, runPlan: plan() },
      run,
      MONDAY
    )!;
    expect(sessions({ runDays: built })).toEqual(sessions(done));
  });

  it("goes back to what it was with Undo, but for a run done since", () => {
    expect(carryUndone(done, "long", MONDAY, SCHEDULE)!.runDays).toEqual(
      thisWeek
    );
    const swapped = {
      ...done,
      runDays: done.runDays!.map((rd) =>
        rd.id === "wed" ? { ...rd, status: "skipped" as const } : rd
      ),
    };
    const back = carryUndone(swapped, "long", MONDAY, SCHEDULE)!;
    expect(sessions(back)).toEqual([
      ["mon", "easy_30"],
      ["wed", "easy_30"],
      ["sun", "long_14k"],
    ]);
  });

  it("can be put off again the Sunday after", () => {
    expect(carriedToMonday(done, "sun", "2026-05-31", SCHEDULE)).not.toBeNull();
  });
});

describe("Monday's Do Sunday's long run today", () => {
  const done = carriedToMonday(onMonday(), "long", MONDAY, SCHEDULE)!;

  it("takes the place of Monday's run and leaves last week", () => {
    expect(done.runDays?.map((rd) => [rd.id, rd.date, rd.weekKey])).toEqual([
      ["long", MONDAY, MONDAY],
      ["wed", "2026-05-27", MONDAY],
      ["sun", "2026-05-31", MONDAY],
    ]);
    expect(done.runDays?.[0].carried).toEqual({
      from: SUNDAY,
      inPlaceOf: thisWeek[0],
    });
    expect(done.runWeekHistory?.[0].runDays.map((rd) => rd.id)).toEqual([
      "tue",
      "thu",
    ]);
  });

  it("is filled by a long run on Monday, and no easy run is left missed", () => {
    const claims = claimMapFor(
      done.runDays!,
      [{ id: "r", date: MONDAY, distance: 12000, avgPace: 360 } as never],
      {},
      MONDAY
    );
    expect(isRunDayComplete("long", claims)).toBe(true);
    expect(done.runDays?.some((rd) => rd.id === "mon")).toBe(false);
  });

  it("goes back whole, and only while it is Monday", () => {
    const back = carryUndone(done, "long", MONDAY, SCHEDULE)!;
    expect(back.runDays).toEqual(thisWeek);
    expect(back.runWeekHistory?.[0].runDays.map((rd) => rd.id)).toEqual(
      lastWeek.map((rd) => rd.id)
    );
    expect(carryUndone(done, "long", "2026-05-26", SCHEDULE)).toBeNull();
  });

  it("takes back a flag last week no longer earns", () => {
    const flagged = (realRunCount: number, weeklyTarget: number) =>
      carriedToMonday(
        onMonday({
          pendingFellBehindPrompt: {
            weekKey: LAST,
            realRunCount,
            weeklyTarget,
            completedRatio: realRunCount / weeklyTarget,
          },
        }),
        "long",
        MONDAY,
        SCHEDULE
      )?.pendingFellBehindPrompt;
    expect(flagged(1, 3)).toBeUndefined();
    expect(flagged(1, 4)).toMatchObject({
      weeklyTarget: 3,
      completedRatio: 1 / 3,
    });
  });

  it("is refused over a race, a run done, or on any other day", () => {
    const over = (monday: Partial<ScheduledRunDay>) =>
      carriedToMonday(
        onMonday({ runDays: [{ ...thisWeek[0], ...monday }] }),
        "long",
        MONDAY,
        SCHEDULE
      );
    expect(over({ type: "race", templateId: "10k_race" })).toBeNull();
    expect(over({ status: "completed_exact" })).toBeNull();
    expect(
      carriedToMonday(onMonday(), "long", "2026-05-26", SCHEDULE)
    ).toBeNull();
    expect(carriedToMonday(onMonday(), "thu", MONDAY, SCHEDULE)).toBeNull();
  });

  it("is read on Monday by the 30 days a later long run is held to", () => {
    const saved = [
      { ...ran(MONDAY, 12), date: MONDAY },
      { ...ran("2026-06-10", 5), date: "2026-06-10" },
    ] as never;
    // 30 days from Monday 25 May is Wednesday 24 June, a day past Sunday's.
    const longest = (day: string) =>
      recentRunning(saved, "2026-06-22", 3, day).longestKm;
    expect(longest("2026-06-24")).toBe(12);
    expect(longest("2026-06-25")).toBe(5);
  });
});

describe("the weeks after the one it is done in", () => {
  const plus = (day: string, days: number) =>
    localDateString(addLocalDays(parseLocalDate(day), days));

  type Runner = { days: number; weekly: number; longest: number };

  /** Nine weeks of a half-marathon plan from Monday 2 November 2026, every run
   *  done, and week 4's Sunday long run done on the Monday or on its day. */
  function weeksOf(runner: Runner, onTheMonday: boolean): string[][] {
    const start = "2026-11-02";
    const made = buildPlan({
      primaryGoal: "general",
      nutritionPhase: "recomp",
      experience: "intermediate",
      liftDays: 3,
      preferredSplit: "full_body",
      runMode: "race_prep",
      weeklyRunDays: runner.days,
      equipment: "full_gym",
      injuries: [],
      currentDate: start,
      raceGoal: { distance: "half", targetDate: "2027-02-07" },
      runningBaseline: {
        version: 1,
        experience: "regular",
        weeklyMinutes: runner.weekly,
        longestRunMinutes: runner.longest,
        confirmedAt: start,
        source: "recorded",
      },
    });
    const profile = {
      uid: "u",
      ...made.profileUpdates,
    } as unknown as UserProfile;
    let state = made.programState as ProgramState;
    const runs: DatedRun[] = [];
    const weeks: string[][] = [];
    for (let k = 0; k < 9; k++) {
      const monday = plus(start, 7 * k);
      if (k === 4 && onTheMonday) {
        const id = state.runWeekHistory
          ?.at(-1)
          ?.runDays.find((rd) => rd.date === plus(monday, -1))?.id;
        const carried = carriedToMonday(
          state,
          id!,
          monday,
          made.weekSchedule,
          lighterAfterCarry(state, monday)
        );
        expect(carried).not.toBeNull();
        state = carried!;
      }
      weeks.push(state.runDays!.map((rd) => `${rd.dayIndex} ${rd.templateId}`));
      for (const rd of state.runDays!) {
        if (k === 3 && onTheMonday && rd.date === plus(monday, 6)) continue;
        const template = RUN_TEMPLATES.find((t) => t.id === rd.templateId)!;
        const duration = plannedRunMinutes(template, 360) * 60;
        runs.push({
          date: rd.date,
          templateId: rd.templateId,
          activityType: rd.type,
          duration,
          distance: (duration / 360) * 1000,
        });
      }
      const next = plus(monday, 7);
      const week = nextRunWeek(
        state,
        { weekStart: next, date: next },
        profile,
        "none",
        [...runs].reverse().slice(0, 20)
      );
      state = {
        ...state,
        ...week,
        runWeekHistory: [
          ...(state.runWeekHistory ?? []),
          { weekKey: monday, runDays: state.runDays! },
        ].slice(-4),
      };
    }
    return weeks;
  }

  const minutesOf = (week: string[]) =>
    week.reduce((sum, run) => {
      const id = run.split(" ")[1];
      return (
        sum +
        plannedRunMinutes(
          RUN_TEMPLATES.find((t) => t.id === id)!,
          360
        )
      );
    }, 0);

  it("are those of someone who ran it on its Sunday", () => {
    const runner = { days: 4, weekly: 150, longest: 60 };
    const [monday, sunday] = [weeksOf(runner, true), weeksOf(runner, false)];
    // The week it is done in is its own.
    expect(monday[4]).not.toEqual(sunday[4]);
    expect(monday.slice(5)).toEqual(sunday.slice(5));
  });

  // The lighter week can leave the climb a little behind, never ahead.
  it.each<Runner>([
    { days: 4, weekly: 200, longest: 75 },
    { days: 5, weekly: 200, longest: 75 },
    { days: 5, weekly: 240, longest: 90 },
  ])("are never longer than theirs: %o", (runner) => {
    const [monday, sunday] = [weeksOf(runner, true), weeksOf(runner, false)];
    monday.slice(5).forEach((week, i) => {
      expect(minutesOf(week)).toBeLessThanOrEqual(minutesOf(sunday[5 + i]));
    });
  });
});
