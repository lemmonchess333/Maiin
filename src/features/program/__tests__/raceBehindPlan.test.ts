/**
 * Which race the plan for the next one eases back from: one the app holds as
 * run, whatever has been saved since, and never one by its date alone. A
 * marathon missed through illness cost the next plan two weeks of its build,
 * and booking a race, deleting it and booking another put fartlek three days
 * after a marathon.
 */
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { UserProfile } from "@/lib/auth";
import { getRaceGoalPlannerState } from "@/lib/raceGoalPlanner";
import type { RunPauseKind } from "@/lib/runPause";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { raceWeekNeedsBuilding } from "../programMaintenance";
import type { ProgramState, ScheduledRunDay } from "../programTypes";
import { raceVerdict } from "../raceVerdict";
import {
  comingBackFromPause,
  comingBackOn,
  type DatedRun,
} from "../layoffDetection";
import { betterPlan, pausedPlan, type PauseReading } from "../runPauseChange";
import { DEFAULT_RUN_TUNING } from "../runScheduler";
import { plannedRunMinutes } from "../runTimeLimits";
import { nextRunWeek } from "../weekRollover";

/** Sunday 11 April 2027. */
const RACE = { distance: "marathon" as const, targetDate: "2027-04-11" };
const plus = (days: number, from = RACE.targetDate) =>
  localDateString(addLocalDays(parseLocalDate(from), days));

const BASE = {
  primaryGoal: "running",
  experience: "intermediate",
  nutritionPhase: "recomp",
  bodyweightKg: 70,
  liftDays: 0,
  equipment: "full_gym",
  sessionMinutes: 45,
  runMode: "race_prep",
  weeklyRunDays: 4,
  raceGoal: RACE,
  injuries: [],
  preferredSplit: "auto",
  currentDate: "2027-01-04",
  preserveHistory: false,
} as unknown as PlanBuilderInput;

const raceDay = (over: Partial<ScheduledRunDay> = {}): ScheduledRunDay =>
  ({
    dayIndex: 0,
    date: RACE.targetDate,
    weekKey: "2027-04-05",
    id: "race-day",
    type: "race",
    templateId: "race_marathon",
    status: "planned",
    ...over,
  }) as ScheduledRunDay;

/** The marathon plan in its race week, its race day as `day` says. */
function afterRace(
  day: Partial<ScheduledRunDay>,
  over: Partial<ProgramState> = {}
): ProgramState {
  const state = buildPlan(BASE).programState;
  return {
    ...state,
    runDays: [raceDay(day)],
    runPlan: { ...state.runPlan!, currentWeek: state.runPlan!.totalWeeks! - 1 },
    ...over,
  };
}
const RUN_IT = { completed: true } as const;

const saveOn = (
  state: ProgramState,
  currentDate: string,
  raceGoal: PlanBuilderInput["raceGoal"] | null,
  over: Partial<PlanBuilderInput> = {}
) =>
  buildPlan({
    ...BASE,
    runMode: raceGoal ? "race_prep" : "freeform",
    raceGoal,
    currentDate,
    preserveHistory: true,
    existingState: state,
    ...over,
  } as unknown as PlanBuilderInput);

const TEN_K = { distance: "10k" as const, targetDate: "2027-06-20" };
const HALF = { distance: "half" as const, targetDate: "2027-07-18" };
const typesOf = (state: ProgramState) =>
  (state.runDays ?? []).map(
    (run) => RUN_TEMPLATES.find((t) => t.id === run.templateId)?.type
  );
const ranOnTheDay = (over: Partial<DatedRun> = {}): DatedRun[] => [
  { date: RACE.targetDate, distance: 42_400, ...over },
];
const booked = (state: ProgramState, recentRuns: DatedRun[] | null = null) =>
  saveOn(state, plus(3), TEN_K, {
    recentRuns: recentRuns as PlanBuilderInput["recentRuns"],
  }).programState.runPlan?.recoveryRace;

describe("the race a new plan eases back from", () => {
  it("is one marked done, by a run or by hand, or with any run saved that day", () => {
    expect(booked(afterRace(RUN_IT))).toEqual(RACE);
    expect(
      booked(
        afterRace(
          {},
          {
            manualCompletions: {
              "race-day": { completedAt: "x" },
            } as unknown as ProgramState["manualCompletions"],
          }
        )
      )
    ).toEqual(RACE);
    expect(booked(afterRace({}), ranOnTheDay())).toEqual(RACE);
    // The rule the lifts and the next plan's start go by (`raceVerdict`): a
    // watch that died at 36 km, or one that measured short, is the race.
    for (const run of [
      { distance: 40_100 },
      { distance: 21_000 },
      { savedAnyway: true },
      { place: "treadmill" },
    ] as Partial<DatedRun>[])
      expect(
        booked(afterRace({}), ranOnTheDay(run)),
        JSON.stringify(run)
      ).toEqual(RACE);
    // Skipped, and run after all.
    expect(booked(afterRace({ status: "skipped" }), ranOnTheDay())).toEqual(
      RACE
    );
  });

  it("is never one by its date alone", () => {
    for (const day of [
      { status: "race_no_show" },
      { status: "skipped" },
      {},
    ] as Partial<ScheduledRunDay>[])
      expect(booked(afterRace(day)), JSON.stringify(day)).toBeUndefined();
    // A run on another day.
    expect(
      booked(afterRace({}), ranOnTheDay({ date: plus(-1) }))
    ).toBeUndefined();
    // The runs off since before it, for being ill or hurt, and none saved.
    const ill = afterRace({});
    ill.runPlan!.pause = {
      kind: "ill",
      since: plus(-5),
      askedWeek: plus(-6),
    };
    expect(booked(ill, [])).toBeUndefined();
  });

  it("is the one the week after it is laid for", () => {
    // The light legs, the easy weeks and the running a plan starts from ask
    // one rule. Marked in the week the plan kept as it ended, by hand or by
    // the server, the race is as run as in the week it holds.
    const kept = (day: Partial<ScheduledRunDay>, ticked = false) =>
      ({
        ...afterRace({}),
        runDays: [],
        runWeekHistory: [
          {
            weekKey: "2027-04-05",
            runDays: [raceDay(day)],
            ...(ticked && { manualCompletions: { "race-day": {} } }),
          },
        ],
      }) as unknown as ProgramState;
    for (const [state, said] of [
      [kept(RUN_IT), "run"],
      [kept({}, true), "run"],
      [kept({ status: "skipped" }), "not-run"],
      [kept({ status: "race_no_show" }), "no-show"],
      [kept({}), "unsaid"],
    ] as const) {
      expect(raceVerdict(state, RACE.targetDate, [])).toBe(said);
      expect(!!booked(state)).toBe(said === "run");
    }
  });

  it("is not one missed and moved to a later date the day after", () => {
    const moved = { ...RACE, targetDate: "2027-05-02" };
    const plan = saveOn(afterRace({}), plus(1), moved).programState.runPlan!;
    expect(plan.recoveryRace).toBeUndefined();
    expect(plan.raceGoal?.targetDate).toBe(moved.targetDate);
  });

  it("asks for a race just gone by to be logged first, unless it was skipped", () => {
    const line = (state: ProgramState) =>
      getRaceGoalPlannerState({
        distance: TEN_K.distance,
        targetDate: TEN_K.targetDate,
        currentDate: plus(1),
        liftDays: 0,
        weeklyRunDays: 4,
        tuning: DEFAULT_RUN_TUNING,
        existingState: state,
      } as unknown as Parameters<typeof getRaceGoalPlannerState>[0])
        .statusDescription;
    expect(line(afterRace({}))).toContain(
      "If you ran the marathon on Sunday 11 April, log it before you save this, so the first weeks stay easy."
    );
    expect(line(afterRace({ status: "skipped" }))).not.toContain("log it");
    expect(line(afterRace(RUN_IT))).toContain("Runs stay easy until");
  });

  it("does not say a plan keeps faster runs that the recovery leaves none of", () => {
    // Done by hand, so no saved run says "race", and a tempo two weeks before
    // it reads as a runner ready for a short run-up (B4).
    const runs = [1, 2, 3, 4].flatMap((week) =>
      [0, 1, 3, 6].map((d) => ({
        date: plus(-7 * week + d + 1),
        duration: (d === 6 ? 90 : 50) * 60,
        distance: (d === 6 ? 90 : 50) * 180,
        activityType: d === 1 ? "tempo" : d === 6 ? "long" : "easy",
      }))
    );
    const half = { ...RACE, distance: "half" as const, targetDate: plus(42) };
    const said = getRaceGoalPlannerState({
      distance: half.distance,
      targetDate: half.targetDate,
      currentDate: plus(1),
      liftDays: 0,
      weeklyRunDays: 4,
      tuning: DEFAULT_RUN_TUNING,
      recentLayoff: "none",
      runningBaseline: {
        version: 1,
        experience: "regular",
        weeklyMinutes: 170,
        longestRunMinutes: 60,
        confirmedAt: plus(1),
        source: "recorded",
      },
      recentRuns: runs,
      existingState: afterRace(RUN_IT),
    });
    expect(
      said.wholeWeeks
        .flat()
        .filter((run) => run.type === "tempo" || run.type === "intervals")
    ).toEqual([]);
    expect(said.statusDescription).toContain("No tempo or intervals.");
    expect(said.statusDescription).not.toContain("keeps its faster runs");
  });
});

describe("changing your mind in the weeks after a marathon", () => {
  const easyOnly = (state: ProgramState) =>
    expect(typesOf(state).every((type) => type === "easy")).toBe(true);

  it("keeps them easy through a race booked, deleted and another booked", () => {
    const ten = saveOn(afterRace(RUN_IT), plus(1), TEN_K).programState;
    expect(ten.runPlan?.recoveryRace).toEqual(RACE);
    const none = saveOn(ten, plus(2), null).programState;
    expect(none.runPlan).toBeUndefined();
    expect(none.recoveringFrom).toEqual(RACE);
    // The Monday after, in the second easy week.
    const half = saveOn(none, plus(8), HALF).programState;
    expect(half.runPlan?.recoveryRace).toEqual(RACE);
    expect(half.recoveringFrom).toBeUndefined();
    expect(half.runDays!.length).toBeGreaterThan(0);
    easyOnly(half);
    // Forgotten once the recovery would have ended.
    expect(
      saveOn(none, plus(29), null).programState.recoveringFrom
    ).toBeUndefined();
    expect(
      saveOn(none, plus(29), HALF).programState.runPlan?.recoveryRace
    ).toBeUndefined();
  });

  it("has a goal with no race date wait for them, and a race booked after it", () => {
    const ten = saveOn(afterRace(RUN_IT), plus(1), TEN_K).programState;
    const build = saveOn(ten, plus(8), null, { rollingGoal: "build_10k" });
    const waiting = build.programState;
    expect(waiting.runPlan?.rollingGoal).toBe("build_10k");
    expect(waiting.runPlan?.recoveryEndDate).toBe(plus(28));
    expect(waiting.runDays!.length).toBeGreaterThan(0);
    easyOnly(waiting);
    // And back again, both ways.
    const again = saveOn(waiting, plus(9), TEN_K).programState;
    expect(again.runPlan?.recoveryRace).toEqual(RACE);
    easyOnly(again);
    const back = saveOn(again, plus(9), null, { rollingGoal: "build_10k" });
    expect(back.programState.runPlan?.recoveryEndDate).toBe(plus(28));
    easyOnly(back.programState);
  });
});

describe("booking on the day of the race itself", () => {
  it("has the plan ready that evening, whatever day the race was on", () => {
    for (const days of [0, 1]) {
      const saved = saveOn(afterRace(RUN_IT), plus(days), TEN_K);
      expect(saved.programState.runPlan?.recoveryRace).toEqual(RACE);
      expect(saved.programState.runDays).toEqual([]);
      const profile = {
        ...saved.profileUpdates,
        runMode: "race_prep",
        raceGoal: TEN_K,
      } as unknown as UserProfile;
      for (let day = days; day < 8; day++)
        expect(
          raceWeekNeedsBuilding(saved.programState, profile, plus(day)),
          plus(day)
        ).toBe(false);
      expect(raceWeekNeedsBuilding(saved.programState, profile, plus(8))).toBe(
        true
      );
    }
  });
});

describe("the longest run a return climbs back from, after a marathon", () => {
  const km = (day: number, distance: number): DatedRun => ({
    date: plus(day),
    distance: distance * 1000,
    duration: distance * 360,
  });
  const before = [
    ...[-28, -24, -20, -17, -10, -3].map((day) => km(day, 6)),
    ...[km(-14, 16), km(-6, 12), km(0, 42.3)],
  ].sort((a, b) => (a.date! < b.date! ? -1 : 1));
  const since = [
    ...[6, 10, 14, 17].map((day) => km(day, 5)),
    ...[km(20, 10), km(23, 6)],
  ];
  const plan = {
    runPlan: { mode: "race_prep" as const, recoveryRace: RACE },
  };
  const longest = (runs: DatedRun[], back: number) => [
    comingBackOn(runs, plus(back), plan)?.before.longestKm,
    comingBackFromPause(runs, plus(back), plan, {
      kind: "ill",
      from: plus(back - 8),
      offFrom: plus(back - 8),
    }).before.longestKm,
  ];

  it("is one rule for days off and for a pause: the running since, not the race", () => {
    // Off from the 24th day: 12 km the week before the race, 10 since.
    expect(longest([...before, ...since], 33)).toEqual([12, 12]);
  });

  it("is the race itself where nothing has been run since", () => {
    // The days off are the race's own rest, and the plan already starts on
    // half their running for it: a second share made 12 km 6.
    expect(longest(before, 14)).toEqual([42.3, 42.3]);
  });
});

describe("a week off once the plan for the next race has carried on", () => {
  /* A 50K runner with a marathon booked stepped back up by 10 and 14 km,
     then lost eight days to an injury. The week back asked her for 20 km:
     the return climbs back towards the longest run of the month before the
     break, and that was the 50K. */
  const MARATHON = { distance: "marathon" as const, targetDate: plus(98) };
  const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;
  const longKm = (runs: readonly ScheduledRunDay[]) =>
    Math.max(
      0,
      ...runs.map((run) => {
        const t = templateOf(run.templateId);
        return t.type === "long" ? (t.config.targetDistanceKm ?? 0) : 0;
      })
    );
  const theRace: DatedRun = {
    date: RACE.targetDate,
    distance: 42_300,
    duration: 4 * 3600,
    activityType: "race",
  };

  /** Four weeks of the marathon's own build and taper. */
  const BUILT_BEFORE: DatedRun[] = [
    ...[-34, -32, -27, -25, -20, -18, -13, -11, -6, -4].map((day) => [day, 6]),
    ...[
      [-28, 28],
      [-21, 32],
      [-14, 20],
      [-7, 14],
    ],
  ]
    .sort(([a], [b]) => a - b)
    .map(([day, km]) => ({
      date: plus(day),
      distance: km * 1000,
      duration: km * 360,
    }));

  /** The weeks after the race, every run done but those of the days `off`
   *  (counted from the race), each week built from the runs before it. With
   *  a `pause` they say so on the Monday of its first week, and "Better" on
   *  the Monday `weeks` later. */
  function weeksWithout(
    off: { from: number; to: number } | null,
    pause: { kind: RunPauseKind; week: number; weeks: number } | null = null,
    count = 8
  ) {
    const saved = saveOn(afterRace(RUN_IT), plus(1), MARATHON, {
      runningBaseline: {
        version: 1,
        longestRunMinutes: 90,
        weeklyMinutes: 240,
        experience: "regular",
        confirmedAt: "2027-01-04T10:00:00.000Z",
        source: "self_reported",
      },
    } as Partial<PlanBuilderInput>);
    const profile = {
      ...saved.profileUpdates,
      runMode: "race_prep",
      raceGoal: MARATHON,
      runningBaseline: {
        version: 1,
        longestRunMinutes: 90,
        weeklyMinutes: 240,
        experience: "regular",
        confirmedAt: "2027-01-04T10:00:00.000Z",
        source: "self_reported",
      },
    } as unknown as UserProfile;
    let state: ProgramState = saved.programState;
    const runs: DatedRun[] = [...(pause ? BUILT_BEFORE : []), theRace];
    const weeks: { monday: string; long: number; state: ProgramState }[] = [];
    /** What is said on `monday`, week `week` after the race. */
    const saying = (at: ProgramState, week: number, monday: string) => {
      const said = { today: monday, recentLayoff: "none", recentRuns: runs };
      const reading = said as PauseReading;
      const saidOn = pause ? week - pause.week : -1;
      return saidOn === 0
        ? pausedPlan(at, profile, pause!.kind, reading)!
        : pause && saidOn === pause.weeks
          ? betterPlan(at, profile, reading)!
          : at;
    };
    state = saying(state, 1, plus(1));
    for (let i = 1; i <= count; i++) {
      const monday = plus(1 + 7 * i);
      const rolled = nextRunWeek(
        state,
        { weekStart: monday, date: monday },
        profile,
        "none",
        [...runs]
      );
      const next = saying({ ...state, ...rolled }, i + 1, monday);
      const planned = next.runDays ?? [];
      const isOff = (run: ScheduledRunDay) =>
        !!off && run.date! >= plus(off.from) && run.date! <= plus(off.to);
      state = {
        ...state,
        runWeekHistory: [
          ...(state.runWeekHistory ?? []),
          {
            weekKey: plus(-6 + 7 * i),
            runDays: state.runDays ?? [],
          },
        ].slice(-2) as ProgramState["runWeekHistory"],
        runDays: planned.map((run) =>
          isOff(run) ? run : { ...run, completed: true }
        ),
        runPlan: next.runPlan,
      };
      for (const run of planned) {
        if (isOff(run)) continue;
        const t = templateOf(run.templateId);
        const minutes = plannedRunMinutes(t, null);
        runs.push({
          date: run.date,
          templateId: run.templateId,
          activityType: t.type,
          duration: minutes * 60,
          distance: (t.config.targetDistanceKm ?? minutes / 6) * 1000,
        });
      }
      weeks.push({ monday, long: longKm(planned), state });
    }
    return { weeks, runs };
  }

  it("comes back from something that hurt as from the same days ill", () => {
    /* A rung a week from the plan's own 30 minutes ended the build at 20 km
       where a week ill reached 24, with every run of the sore week done. */
    const longs = (kind: RunPauseKind, week: number, weeks: number) =>
      weeksWithout(null, { kind, week, weeks }, 10).weeks.map(
        ({ long }) => long
      );
    for (const week of [1, 2, 3])
      for (const weeks of [1, 2]) {
        const sore = longs("sore", week, weeks);
        const ill = longs("ill", week, weeks);
        const label = `week ${week} for ${weeks}: sore ${sore.join(" ")}, ill ${ill.join(" ")}`;
        expect(Math.max(...sore), label).toBeGreaterThanOrEqual(
          Math.max(...ill)
        );
        // And never to more than double the week before.
        sore.forEach((km, i) => {
          if (i > 0 && sore[i - 1] > 0)
            expect(km, label).toBeLessThanOrEqual(2 * sore[i - 1]);
        });
      }
  });

  it("never makes the long run longer than with no week off", () => {
    const whole = weeksWithout(null).weeks.map((week) => week.long);
    let breaks = 0;
    // A break of eight to twelve days, from the third week after the race on.
    for (let from = 16; from <= 34; from++)
      for (const days of [8, 10, 12]) {
        const { weeks } = weeksWithout({ from, to: from + days });
        weeks.forEach((week, i) => {
          if (week.state.runPlan?.comingBack) breaks++;
          expect(
            week.long,
            `off from ${from}, ${days} days, ${week.monday}`
          ).toBeLessThanOrEqual(whole[i]);
        });
      }
    expect(breaks).toBeGreaterThan(50);
  });

  it("climbs back towards the running since, and before, but not the race", () => {
    const { weeks, runs } = weeksWithout({ from: 26, to: 35 });
    const state = weeks[4].state;
    const back = plus(36);
    const read = [
      ...runs.filter((run) => run.date! < plus(26)),
      { ...theRace, date: back, distance: 5000, duration: 1800 },
    ];
    const { before } = comingBackOn(read, back, state)!;
    const longest = Math.max(
      ...read
        .filter((run) => run.date !== RACE.targetDate)
        .map((run) => run.distance! / 1000)
    );
    expect(before.longestKm).toBe(longest);
    expect(before.longestKm).toBeLessThan(20);
    // With nothing else run in that month, it is all there is to go by.
    const only = comingBackOn([theRace], plus(25), state)!;
    expect(only.before.longestKm).toBeCloseTo(42.3);
  });
});
