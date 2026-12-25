/**
 * The weekly rollover as pure functions (`weekRollover.ts`): what the two
 * rollover effects in `useProgram` call, and what the simulator calls to
 * step a plan through weeks without React. Phase 1, item 1 of the
 * training-engine pass.
 *
 * The traces were taken from the rollover loops as they stood inside the
 * effects, on these plans, before the move; the move kept every one. A
 * byte-for-byte comparison of the old loops and these functions over 1,512
 * plans (7 people × 9 plan states × 8 gaps × 3 layoff readings) found no
 * difference either.
 *
 * Each case runs the passes the app makes: the run-side effect, then the
 * lift-side one, each running again on the plan the last one saved, until
 * neither moves. Each catches up on a Wednesday, so since G3-6 the week
 * reached plans its runs from Wednesday: the Monday and Tuesday runs the
 * traces had are gone from them, and nothing else changed.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { UserProfile } from "@/lib/auth";
import { normalizeProgramState, type ProgramState } from "../programTypes";
import { migrateProgramState } from "../migrations";
import { carriedToMonday } from "../carriedRun";
import { keepPause } from "../pausedRunWeek";
import { loadsTheLegs } from "../easierToday";
import { advanceWeek, resetToBaseSets } from "../programEngine";
import type { LayoffClass } from "../layoffDetection";
import { getWeeklyRunTarget } from "@/lib/scheduleUtils";
import {
  MAX_ROLLOVER_WEEKS,
  RACE_LET_GO,
  nextRunWeek,
  regenerateRacePlan,
  rollLiftWeeks,
  rollRunWeeks,
  type RolledOver,
} from "../weekRollover";

/** A Monday. Weeks from here cross Auckland's change to summer time. */
const START = "2026-09-07";
const shift = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const weekOf = (date: string) => localWeekKey(parseLocalDate(date));

afterEach(() => {
  vi.useRealTimers();
});

/** Runs `run` with the clock at noon on `day`. */
function onDay<T>(day: string, run: () => T): T {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(parseLocalDate(day).getTime() + 12 * 3600 * 1000);
  try {
    return run();
  } finally {
    vi.useRealTimers();
  }
}

const draft: OnboardingDraft = {
  step: 7,
  primaryGoal: "hypertrophy",
  daysPerWeek: 4,
  equipment: "full_gym",
  runFrequency: "none",
  runMode: "freeform",
  weeklyRunDays: 0,
  raceDistance: "10k",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "male",
  heightCm: 175,
  weightKg: 81.5,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

/** The plan setup builds on START, as the loader reads it back. */
function build(answers: Partial<OnboardingDraft>) {
  return onDay(START, () => {
    const plan = buildOnboardingPlan({ ...draft, ...answers }, "recomp", START);
    return {
      state: migrateProgramState(
        normalizeProgramState(plan.programState),
        weekOf(START)
      ),
      profile: { uid: "u", ...plan.profileUpdates } as unknown as UserProfile,
    };
  });
}

/** One line per move: what a week moving on changes, without its ids. */
function trace(r: RolledOver): string {
  const s = r.state;
  let sets = 0;
  let load = 0;
  for (const day of s.workouts)
    for (const e of day.exercises) {
      sets += e.sets ?? 0;
      load += (e.weight ?? 0) * (e.sets ?? 0);
    }
  const runs = s.runDays ?? [];
  const plan = s.runPlan;
  return [
    `moved ${String(r.weeks)}`,
    `week ${String(s.weekNumber)} ${s.currentPhase}`,
    `lifts ${s.liftWeekKey ?? "-"}`,
    `history ${String(s.weekHistory?.length ?? 0)}`,
    `sets ${String(sets)} load ${load.toFixed(1)}`,
    `runs ${runs[0]?.weekKey ?? "-"} ${runs.map((d) => d.templateId).join(",")}`,
    `plan ${
      plan
        ? `${plan.mode} ${String(plan.currentWeek)}/${String(plan.totalWeeks)}${plan.phase ? ` ${plan.phase}` : ""}`
        : "-"
    }`,
  ].join(" | ");
}

/** The app's passes: run side, then lift side, again on what was saved. */
function catchUp(
  state: ProgramState,
  profile: UserProfile,
  today: string,
  layoff: LayoffClass
): string[] {
  const todayKey = weekOf(today);
  const lines: string[] = [];
  let s = state;
  for (let pass = 0; pass < 6; pass++) {
    const run = onDay(today, () =>
      rollRunWeeks(s, profile, today, layoff, null)
    );
    if (run.weeks > 0) {
      lines.push(`run  ${trace(run)}`);
      s = run.state;
      continue;
    }
    const lift = onDay(today, () => rollLiftWeeks(s, profile, todayKey));
    if (lift.weeks > 0) {
      lines.push(`lift ${trace(lift)}`);
      s = lift.state;
      continue;
    }
    break;
  }
  return lines;
}

const allDone = (s: ProgramState): ProgramState => ({
  ...s,
  workouts: s.workouts.map((d) => ({ ...d, completed: true })),
});

const race10k: Partial<OnboardingDraft> = {
  daysPerWeek: 3,
  runFrequency: "regular",
  runMode: "race_prep",
  weeklyRunDays: 3,
  raceDistance: "10k",
  raceTargetDate: shift(START, 12 * 7 + 5),
};

const cases: {
  name: string;
  answers: Partial<OnboardingDraft>;
  edit?: (s: ProgramState) => ProgramState;
  weeksBehind: number;
  layoff?: LayoffClass;
  expected: string[];
}[] = [
  {
    name: "a lifter three weeks behind, the week left trained",
    answers: {},
    edit: allDone,
    weeksBehind: 3,
    expected: [
      "lift moved 3 | week 2 progression | lifts 2026-09-28 | history 1 | sets 64 load 2948.0 | runs -  | plan -",
    ],
  },
  {
    name: "a lifter twenty weeks behind, in two moves",
    answers: { daysPerWeek: 3, experience: "beginner", primaryGoal: "general" },
    weeksBehind: 20,
    expected: [
      "lift moved 12 | week 1 progression | lifts 2026-11-30 | history 0 | sets 45 load 1746.5 | runs -  | plan -",
      "lift moved 8 | week 1 progression | lifts 2027-01-25 | history 0 | sets 45 load 1746.5 | runs -  | plan -",
    ],
  },
  {
    name: "a 10K plan two weeks behind, the week left trained",
    answers: race10k,
    edit: allDone,
    weeksBehind: 2,
    expected: [
      // Three lifts and three runs run on Tuesday, Wednesday and Sunday (H3), and the plan is opened on a Wednesday: Tuesday's easy run has passed, and the base week's fartlek (Run24 (5)) and long run are left.
      "run  moved 2 | week 2 progression | lifts 2026-09-21 | history 1 | sets 41 load 2262.5 | runs 2026-09-21 fartlek_30,long_6k | plan race_prep 2/13",
    ],
  },
  {
    name: "a 10K plan two weeks behind, after a long layoff",
    answers: race10k,
    weeksBehind: 2,
    layoff: "detrained",
    expected: [
      "run  moved 2 | week 1 progression | lifts 2026-09-21 | history 0 | sets 41 load 2262.5 | runs 2026-09-21 easy_30,long_6k | plan race_prep 2/13",
    ],
  },
  {
    name: "a marathon plan trimming leg work, five weeks behind",
    answers: {
      ...race10k,
      weeklyRunDays: 4,
      raceDistance: "marathon",
      raceTargetDate: shift(START, 16 * 7 + 6),
      raceLegTrim: true,
    },
    edit: allDone,
    weeksBehind: 5,
    expected: [
      "run  moved 5 | week 2 progression | lifts 2026-10-12 | history 1 | sets 41 load 2262.5 | runs 2026-10-12 hills_6x30s,easy_30_strides,long_20k | plan race_prep 5/17",
    ],
  },
  {
    name: "a half marathon plan rolled past race day, then the lifts on",
    answers: {
      ...race10k,
      daysPerWeek: 2,
      experience: "beginner",
      runFrequency: "occasional",
      raceDistance: "half",
      raceTargetDate: shift(START, 2 * 7 + 6),
    },
    weeksBehind: 4,
    // F6: the runs stop at race week and the plan stays, for the race's
    // own ending; the lifts carry the calendar on, to the same place.
    expected: [
      "run  moved 2 | week 1 deload | lifts 2026-09-21 | history 0 | sets 18 load 615.0 | runs 2026-09-21 easy_20,easy_20,half_race | plan race_prep 2/3",
      "lift moved 2 | week 4 progression | lifts 2026-10-05 | history 0 | sets 30 load 1177.5 | runs 2026-09-21 easy_20,easy_20,half_race | plan race_prep 2/3",
    ],
  },
  {
    name: "a 10K plan in a recovery that ends on the way",
    answers: race10k,
    edit: (s) => ({
      ...s,
      runPlan: {
        ...s.runPlan!,
        phase: "recovery",
        recoveryEndDate: shift(START, 10),
      },
    }),
    weeksBehind: 2,
    expected: [
      // Three lifts and three runs run on Tuesday, Wednesday and Sunday (H3), and the plan is opened on a Wednesday: Tuesday's easy run has passed, and the base week's fartlek (Run24 (5)) and long run are left.
      "run  moved 2 | week 1 progression | lifts 2026-09-21 | history 0 | sets 41 load 2262.5 | runs 2026-09-21 fartlek_30,long_6k | plan race_prep 1/13",
    ],
  },
  {
    name: "a 10K plan whose lifts are a week ahead",
    answers: race10k,
    edit: (s) => ({ ...s, liftWeekKey: shift(s.liftWeekKey ?? START, 7) }),
    weeksBehind: 2,
    expected: [
      // Three lifts and three runs run on Tuesday, Wednesday and Sunday (H3), and the plan is opened on a Wednesday: Tuesday's easy run has passed, and the base week's fartlek (Run24 (5)) and long run are left.
      "run  moved 2 | week 1 progression | lifts 2026-09-21 | history 0 | sets 41 load 2262.5 | runs 2026-09-21 fartlek_30,long_6k | plan race_prep 2/13",
    ],
  },
];

// Run24 (5): a base week on three run days holds its light session (a
// fartlek or short hills) where its strides run was, so the 10K base weeks'
// remaining runs are an easy run and the long run.
describe("a plan behind the calendar", () => {
  it.each(cases)("$name", (c) => {
    const built = build(c.answers);
    const state = c.edit ? c.edit(built.state) : built.state;
    const today = shift(START, c.weeksBehind * 7 + 2);
    expect(catchUp(state, built.profile, today, c.layoff ?? "none")).toEqual(
      c.expected
    );
  });
});

describe("the rollover functions", () => {
  const lifter = () => build({});
  const runner = () => build(race10k);
  const later = shift(START, 3 * 7 + 2);

  it("move only the side the plan follows", () => {
    const lift = lifter();
    const run = runner();
    expect(
      onDay(later, () =>
        rollRunWeeks(lift.state, lift.profile, weekOf(later), "none", null)
      ).weeks
    ).toBe(0);
    expect(
      onDay(later, () => rollLiftWeeks(run.state, run.profile, weekOf(later)))
        .weeks
    ).toBe(0);
  });

  it("leave a plan in this week's calendar alone", () => {
    const lift = lifter();
    const run = runner();
    const today = shift(START, 4);
    const sameLift = rollLiftWeeks(lift.state, lift.profile, weekOf(today));
    const sameRun = rollRunWeeks(
      run.state,
      run.profile,
      weekOf(today),
      "none",
      null
    );
    expect(sameLift).toEqual({ state: lift.state, weeks: 0 });
    expect(sameRun).toEqual({ state: run.state, weeks: 0 });
  });

  it(`move at most ${String(MAX_ROLLOVER_WEEKS)} weeks at a time`, () => {
    const lift = lifter();
    const far = shift(START, 30 * 7);
    const first = onDay(far, () =>
      rollLiftWeeks(lift.state, lift.profile, weekOf(far))
    );
    expect(first.weeks).toBe(MAX_ROLLOVER_WEEKS);
    expect(first.state.liftWeekKey).toBe(shift(START, MAX_ROLLOVER_WEEKS * 7));
  });

  it("never change the plan they are given", () => {
    for (const { state, profile } of [lifter(), runner()]) {
      const before = JSON.stringify(state);
      onDay(later, () => {
        rollRunWeeks(state, profile, weekOf(later), "none", null);
        rollLiftWeeks(state, profile, weekOf(later));
      });
      expect(JSON.stringify(state)).toBe(before);
    }
  });

  /* Engine audit, 30 November 2026, C6: the weekly review counts last week
     after the rollover, and read the new week's run days for it. */
  it("keep the run week left behind as it ended, with its marks", () => {
    const { state, profile } = runner();
    const first = state.runDays?.[0];
    expect(first?.id).toBeDefined();
    const marked: ProgramState = {
      ...state,
      manualCompletions: {
        [first!.id!]: { completedAt: 1 },
        "an-older-week": { completedAt: 2 },
      },
    };
    const monday = shift(START, 7);
    const moved = onDay(monday, () =>
      rollRunWeeks(marked, profile, monday, "none", null)
    );
    expect(moved.weeks).toBe(1);
    expect(moved.state.runWeekHistory).toEqual([
      {
        weekKey: START,
        runDays: state.runDays,
        manualCompletions: { [first!.id!]: { completedAt: 1 } },
      },
    ]);
    // Weeks on, up to four are kept (D3): the review's week, and the three
    // before it that "Plan for three?" counts with it.
    const caughtUp = onDay(later, () =>
      rollRunWeeks(marked, profile, weekOf(later), "none", null)
    );
    expect(caughtUp.weeks).toBe(3);
    expect(caughtUp.state.runWeekHistory?.map((w) => w.weekKey)).toEqual([
      START,
      shift(START, 7),
      shift(START, 14),
    ]);
    const muchLater = shift(START, 7 * 6);
    const sixOn = onDay(muchLater, () =>
      rollRunWeeks(marked, profile, muchLater, "none", null)
    );
    expect(sixOn.state.runWeekHistory?.map((w) => w.weekKey)).toEqual(
      [2, 3, 4, 5].map((w) => shift(START, 7 * w))
    );
  });

  it("lay Sunday's long run on the new week's Monday (D4)", () => {
    const { state, profile } = runner();
    const sunday = shift(START, 6);
    const monday = shift(START, 7);
    // The week's own long run, wherever the schedule put it.
    const long = state.runDays!.find((rd) => rd.type === "long")!;
    const week = state.runDays!.map((rd) =>
      rd === long ? { ...rd, date: sunday, dayIndex: 0 } : rd
    );
    const carried = carriedToMonday(
      { ...state, runDays: week },
      long.id!,
      sunday,
      profile.weekSchedule ?? []
    )!;
    const plain = onDay(monday, () =>
      rollRunWeeks({ ...state, runDays: week }, profile, monday, "none", null)
    ).state;
    const moved = onDay(monday, () =>
      rollRunWeeks(carried, profile, monday, "none", null)
    ).state;
    const own = plain.runDays!.filter((rd) => rd.date !== monday);
    expect(moved.runDays!.map((rd) => rd.id)).toEqual([
      long.id,
      ...own.map((rd) => rd.id),
    ]);
    expect(moved.runDays![0]).toMatchObject({
      date: monday,
      weekKey: monday,
      carried: { from: sunday },
    });
    expect(moved.runWeekHistory![0].runDays.map((rd) => rd.id)).toEqual(
      week.filter((rd) => rd.id !== long.id).map((rd) => rd.id)
    );
    // Opened a week later still, it is where it was planned: no Monday of
    // that run's was ever lived in the app.
    const late = shift(START, 14);
    const after = onDay(late, () =>
      rollRunWeeks(moved, profile, late, "none", null)
    ).state;
    expect(after.runDays!.some((rd) => rd.carried)).toBe(false);
    // Runs off that week: back on its Sunday, not lost.
    const paused = onDay(monday, () =>
      rollRunWeeks(
        {
          ...carried,
          runPlan: {
            ...carried.runPlan!,
            pause: { kind: "ill", since: sunday, askedWeek: START },
          } as ProgramState["runPlan"],
        },
        profile,
        monday,
        "none",
        null
      )
    ).state;
    expect(
      paused.runWeekHistory![0].runDays.find((rd) => rd.id === long.id)
    ).toMatchObject({ date: sunday, weekKey: START });
  });

  it("move a plan the same way every time, reading the clock only for updatedAt", () => {
    /* No ids are drawn and nothing else reads the clock, so the simulator
       needs no fake ids and only a pinned week key. */
    const withoutUpdatedAt = (r: RolledOver) =>
      JSON.stringify(r, (key, value: unknown) =>
        key === "updatedAt" ? 0 : value
      );
    for (const { state, profile } of [lifter(), runner()]) {
      const move = () =>
        profile.runMode === "race_prep"
          ? rollRunWeeks(state, profile, weekOf(later), "none", null)
          : rollLiftWeeks(state, profile, weekOf(later));
      const first = onDay(later, move);
      expect(first.weeks).toBe(3);
      expect(JSON.stringify(onDay(later, move))).toBe(JSON.stringify(first));
      expect(withoutUpdatedAt(onDay("2031-01-01", move))).toBe(
        withoutUpdatedAt(first)
      );
    }
  });
});

it("a race plan keeps the day it was made as its weeks roll on", () => {
  const { state, profile } = build(race10k);
  expect(state.runPlan?.startedOn).toBe(START);
  const later = shift(START, 21);
  const rolled = onDay(later, () =>
    rollRunWeeks(state, profile, weekOf(later), "none", null)
  );
  expect(rolled.weeks).toBe(3);
  expect(rolled.state.runPlan?.startedOn).toBe(START);
});

describe("a race week built mid-week (Run19, R21)", () => {
  /* The load-time rebuild of a stale race week and "Re-plan from today"
     rebuild this week through regenerateRacePlan. Built from the week's
     Monday, a rebuild on Saturday dated runs on days already gone, which
     then read as missed. */
  const saturday = shift(START, 5);
  const runner = () => build(race10k);
  const rebuild = (
    plan: ReturnType<typeof runner>,
    extra: Partial<Parameters<typeof regenerateRacePlan>[0]> = {}
  ) =>
    onDay(saturday, () =>
      regenerateRacePlan({
        record: null,
        profile: plan.profile,
        raceGoal: plan.profile.raceGoal!,
        weekSchedule: plan.profile.weekSchedule ?? [],
        weeklyRunDays: getWeeklyRunTarget(plan.profile) || 3,
        currentDate: saturday,
        weekStart: weekOf(saturday),
        recentLayoff: "none",
        recentRuns: null,
        // The plan it rebuilds, made on the week's Monday: a fresh plan made
        // on a Saturday would be a lead-in.
        carry: {
          currentWeek: plan.state.runPlan?.currentWeek,
          totalWeeks: plan.state.runPlan?.totalWeeks,
          blockInputs: plan.state.runPlan?.blockInputs,
          shortBase: plan.state.runPlan?.shortBase,
          startedOn: plan.state.runPlan?.startedOn,
        },
        ...extra,
      })
    );

  it("plans no run before the day it is built", () => {
    const plan = runner();
    // From the week's Monday, the week holds runs before Saturday.
    const fromMonday = rebuild(plan).runDays;
    expect(fromMonday.some((d) => (d.date ?? "") < saturday)).toBe(true);
    const fromToday = rebuild(plan, { plannedFrom: saturday }).runDays;
    expect(fromToday.filter((d) => (d.date ?? "") < saturday)).toEqual([]);
    // From today on, the week is the one built from Monday.
    expect(fromToday).toEqual(
      fromMonday.filter((d) => (d.date ?? "") >= saturday)
    );
  });

  it("keeps the plan's own days before today as they were", () => {
    const plan = runner();
    const week = rebuild(plan).runDays;
    const [first, second] = week.filter((d) => (d.date ?? "") < saturday);
    expect(second).toBeDefined();
    // The plan's own days differ from what a rebuild would make there: a
    // run done and a run missed, each on its own session.
    const doneDay = {
      ...first,
      id: "runday_done",
      templateId: "easy_20",
      status: "completed_exact" as const,
    };
    const missedDay = { ...second, id: "runday_missed", templateId: "easy_20" };
    const lastWeek = {
      ...second,
      id: "runday_last_week",
      date: shift(START, -3),
      weekKey: weekOf(shift(START, -3)),
    };
    const manualCompletions = { [doneDay.id]: { completedAt: 1 } };
    const rebuilt = rebuild(plan, {
      plannedFrom: saturday,
      prior: { runDays: [lastWeek, doneDay, missedDay], manualCompletions },
    });
    // The days already gone are the plan's: the done run and the missed
    // one, as they were. Last week's day isn't this week's.
    expect(rebuilt.runDays.filter((d) => (d.date ?? "") < saturday)).toEqual([
      doneDay,
      missedDay,
    ]);
    expect(rebuilt.runDays.some((d) => d.id === lastWeek.id)).toBe(false);
    expect(rebuilt.manualCompletions).toEqual(manualCompletions);
  });
});

/* G3-6 (20 October): a plan caught up partway through the week was planned
   from the week's Monday, so a 10K plan returned to on a Thursday had
   Tuesday's and Wednesday's runs, shown pending and graded missed by the
   Monday check. The week reached is today's, so it plans from today, as a
   plan made mid-week does (Run19). */
describe("a plan caught up partway through the week", () => {
  const thursday = shift(START, 2 * 7 + 3);
  const caughtUp = (today: string, trainingDays?: number[]) => {
    const { state, profile } = build({ ...race10k, trainingDays });
    return onDay(today, () => rollRunWeeks(state, profile, today, "none", null))
      .state.runDays;
  };

  it("plans no run before today", () => {
    // The anchor: from the week's Monday the same week has runs before
    // Thursday, so the cut below is not vacuous.
    const fromMonday = caughtUp(weekOf(thursday)) ?? [];
    expect(fromMonday.some((d) => (d.date ?? "") < thursday)).toBe(true);
    const fromThursday = caughtUp(thursday) ?? [];
    expect(fromThursday.filter((d) => (d.date ?? "") < thursday)).toEqual([]);
    // From today on, it is the week the Monday rollover plans.
    expect(fromThursday).toEqual(
      fromMonday.filter((d) => (d.date ?? "") >= thursday)
    );
  });

  it("starts on next week's runs when none of this week's run days is left", () => {
    const sunday = shift(thursday, 3);
    // Three lifts and three runs rest on Saturday since H3, so this person
    // keeps Sunday free.
    const days = [1, 2, 3, 4, 5, 6];
    const fromMonday = caughtUp(weekOf(sunday), days) ?? [];
    // The week's runs all fall before Sunday here; if one is on Sunday this
    // case says nothing, so it is checked first.
    expect(fromMonday.every((d) => (d.date ?? "") < sunday)).toBe(true);
    const fromSunday = caughtUp(sunday, days) ?? [];
    expect(fromSunday.length).toBeGreaterThan(0);
    expect(fromSunday.every((d) => (d.date ?? "") > sunday)).toBe(true);
  });

  it("keeps race day for the race's own ending when the race was this week", () => {
    // Raced on Tuesday, back on Thursday: race prep is the race's to end,
    // from race week's days, so the day stays planned.
    const tuesday = shift(thursday, -2);
    const { state, profile } = build({ ...race10k, raceTargetDate: tuesday });
    const days =
      onDay(thursday, () =>
        rollRunWeeks(state, profile, thursday, "none", null)
      ).state.runDays ?? [];
    expect(days.some((d) => d.date === tuesday)).toBe(true);
    // In race week: planned from Thursday, the race day was kept on its
    // date but filed under next week, which the rollover reads as the
    // plan's week.
    expect(days.map((d) => d.weekKey)).toEqual(
      days.map(() => weekOf(thursday))
    );
  });
});

/* F6 (the training-engine simulator): rolling into the week after race day
   dropped the race plan and race week's days before the server could read
   them. The server ends race prep from them (a no-show, the recovery exit,
   the return to free running) and starts recovery for a race logged late,
   so it never did: race prep went on for a race that was over, and the
   Monday check said "fell behind" every week. */
describe("after race day, the race plan waits for the race's own ending", () => {
  const raceDay = shift(START, 13); // a Sunday
  const mondayAfter = shift(START, 14);
  const racer = () =>
    build({
      runFrequency: "regular",
      runMode: "race_prep",
      weeklyRunDays: 3,
      raceDistance: "10k",
      raceTargetDate: raceDay,
    });

  /** The plan in race week: its runs built for the week holding the race. */
  const inRaceWeek = () => {
    const { state, profile } = racer();
    const raceWeek = onDay(shift(raceDay, -6), () =>
      rollRunWeeks(state, profile, weekOf(raceDay), "none", null)
    ).state;
    return { state: raceWeek, profile };
  };

  it("keeps the race plan and its run days, and plans no new runs", () => {
    const { state, profile } = racer();
    expect(state.runPlan?.raceGoal?.targetDate).toBe(raceDay);
    const next = onDay(mondayAfter, () =>
      nextRunWeek(
        state,
        { weekStart: weekOf(mondayAfter), date: mondayAfter },
        profile,
        "none",
        null
      )
    );
    expect(next.runPlan?.raceGoal?.targetDate).toBe(raceDay);
    expect(next.runDays).toEqual(state.runDays);
  });

  it("leaves race week where it is and lets the lifts carry the calendar", () => {
    const { state, profile } = inRaceWeek();
    expect(state.runDays?.some((rd) => rd.date === raceDay)).toBe(true);
    const later = shift(mondayAfter, 14);
    const runs = onDay(later, () =>
      rollRunWeeks(state, profile, weekOf(later), "none", null)
    );
    expect(runs.weeks).toBe(0);
    const lifts = onDay(later, () =>
      rollLiftWeeks(state, profile, weekOf(later))
    );
    expect(lifts.weeks).toBe(3);
    expect(lifts.state.liftWeekKey).toBe(weekOf(later));
    expect(lifts.state.runDays).toEqual(state.runDays);
    expect(lifts.state.runPlan?.raceGoal?.targetDate).toBe(raceDay);
  });

  it("moves the lifts into the week after the race, not into race week again", () => {
    // "Start next week" moves the lifts with this step's race block. The
    // plan kept for the race's ending still sits at its race week, which
    // read as the week moved into made it race week again for the lifts.
    const { state, profile } = inRaceWeek();
    expect(state.raceWeek).toBe("race");
    const next = onDay(shift(raceDay, -1), () =>
      nextRunWeek(
        state,
        { weekStart: weekOf(mondayAfter), date: mondayAfter },
        profile,
        "none",
        null
      )
    );
    expect(next.runDays).toEqual(state.runDays);
    expect(next.raceBlock).toBeNull();
    const lifts = advanceWeek(
      state,
      profile.experience,
      weekOf(mondayAfter),
      next.raceBlock
    );
    expect(lifts.raceWeek).toBe("after");
  });

  it("keeps a recovery that has ended, for the server's recovery exit", () => {
    const { state, profile } = racer();
    const recovered: ProgramState = {
      ...state,
      runPlan: {
        ...state.runPlan!,
        phase: "recovery",
        recoveryEndDate: shift(raceDay, 7),
      },
    };
    const weekAfter = shift(mondayAfter, 7);
    const next = onDay(weekAfter, () =>
      nextRunWeek(
        recovered,
        { weekStart: weekOf(weekAfter), date: weekAfter },
        profile,
        "none",
        null
      )
    );
    expect(next.runPlan?.phase).toBe("recovery");
    expect(next.runPlan?.recoveryEndDate).toBe(shift(raceDay, 7));
  });

  it("gives the plan's own lifts after a race let go on the run and walk (D2, G2)", () => {
    const { state, profile } = build({
      daysPerWeek: 3,
      runFrequency: "regular",
      runMode: "race_prep",
      weeklyRunDays: 3,
      raceDistance: "marathon",
      raceTargetDate: raceDay,
    });
    const raceWeek = weekOf(raceDay);
    const built = onDay(raceWeek, () =>
      rollRunWeeks(state, profile, raceWeek, "none", null)
    ).state;
    const paused = keepPause(
      built,
      {
        kind: "ladder",
        since: raceWeek,
        askedWeek: raceWeek,
        stage: 4,
        stageStartedWeek: raceWeek,
      },
      { from: raceWeek, weekSchedule: profile.weekSchedule! }
    );
    expect(paused.raceWeek).toBe("race");
    const rolled = onDay(mondayAfter, () =>
      rollRunWeeks(paused, profile, mondayAfter, "none", [])
    );
    // The race's goal is off the plan and the run and walk goes on.
    expect(rolled.isRaceLetGo).toBe(true);
    const after = rolled.state;
    expect(after.runPlan).toMatchObject({
      mode: "rolling",
      pause: { kind: "ladder" },
    });
    expect(after.runPlan?.raceGoal).toBeUndefined();
    expect(after.runDays!.map((run) => run.templateId)).toEqual([
      "run_walk_4",
      "run_walk_4",
    ]);
    // On the run and walk on race day with no run saved: the race wasn't run,
    // and the week after it is the plan's own.
    const own = new Map(
      resetToBaseSets(state.workouts).flatMap((d) =>
        d.exercises.map((e) => [`${d.dayName} ${e.exerciseId}`, e] as const)
      )
    );
    const legsOf = (plan: ProgramState) =>
      plan.workouts.flatMap((d) =>
        d.exercises.filter(loadsTheLegs).map((leg) => ({
          leg,
          plan: own.get(`${d.dayName} ${leg.exerciseId}`)!,
        }))
      );
    expect(after.raceWeek).toBeUndefined();
    expect(after.raceRun).toBeUndefined();
    expect(after.currentPhase).toBe("progression");
    expect(legsOf(after).length).toBeGreaterThan(4);
    for (const { leg, plan } of legsOf(after)) {
      expect(leg.weight, leg.exerciseId).toBe(plan.weight);
      expect(leg.sets, leg.exerciseId).toBe(plan.sets);
    }
    // And the week after that, with the run and walk still on.
    const free = { ...profile, ...RACE_LET_GO } as UserProfile;
    const next = onDay(shift(mondayAfter, 7), () =>
      rollRunWeeks(after, free, shift(mondayAfter, 7), "none", [])
    ).state;
    expect(next.raceWeek).toBeUndefined();
    expect(next.runPlan?.pause?.kind).toBe("ladder");

    // Any run saved on race day says it was run, whatever was said before.
    const ran = onDay(mondayAfter, () =>
      rollRunWeeks(paused, profile, mondayAfter, "none", [
        { date: raceDay, distance: 42_300, duration: 5 * 3600 },
      ])
    ).state;
    expect(ran.raceWeek).toBe("after");
    expect(ran.raceRun).toEqual({
      distance: "marathon",
      targetDate: raceDay,
      saved: true,
    });
    for (const { leg, plan } of legsOf(ran))
      expect(leg.weight, leg.exerciseId).toBeLessThanOrEqual(plan.weight * 0.6);
  });

  it("rolls on through a week off after a marathon (D10)", () => {
    // A marathon's recovery starts with a week of no runs. The rollover
    // moves a race plan on from its runs' week, so the empty week keeps its
    // key on the plan, and the weeks after it are planned as they come.
    const { state, profile } = inRaceWeek();
    const marathon = { distance: "marathon" as const, targetDate: raceDay };
    const recovering: ProgramState = {
      ...state,
      runPlan: {
        ...state.runPlan!,
        raceGoal: marathon,
        phase: "recovery",
        recoveryEndDate: shift(raceDay, 28),
      },
    };
    const marathoner = { ...profile, raceGoal: marathon };
    const weekOff = onDay(mondayAfter, () =>
      rollRunWeeks(recovering, marathoner, weekOf(mondayAfter), "none", null)
    );
    expect(weekOff.weeks).toBe(1);
    expect(weekOff.state.runDays).toEqual([]);
    expect(weekOff.state.runPlan?.emptyRunWeekKey).toBe(weekOf(mondayAfter));
    const later = shift(mondayAfter, 14);
    const back = onDay(later, () =>
      rollRunWeeks(weekOff.state, marathoner, weekOf(later), "none", null)
    );
    expect(back.weeks).toBe(2);
    expect(back.state.runDays?.length).toBeGreaterThan(0);
    expect(
      back.state.runDays?.every((run) => run.weekKey === weekOf(later))
    ).toBe(true);
    expect(back.state.runPlan?.emptyRunWeekKey).toBeUndefined();
    expect(back.state.runPlan?.phase).toBe("recovery");
  });

  /* K3 (engine audit, 30 November 2026): a recovery week reached partway
     through planned its runs on the days already gone, which then read as
     missed. It plans none before today, as a race or rolling week does
     (Run19), and stays a recovery week (RUN-H1). */
  it("plans a recovery week reached partway through from today", () => {
    const { state, profile } = inRaceWeek();
    const tenK = { distance: "10k" as const, targetDate: raceDay };
    const recovering: ProgramState = {
      ...state,
      runPlan: {
        ...state.runPlan!,
        raceGoal: tenK,
        phase: "recovery",
        recoveryEndDate: shift(raceDay, 14),
      },
    };
    const runner = { ...profile, raceGoal: tenK };
    const openedOn = (today: string) =>
      onDay(today, () => rollRunWeeks(recovering, runner, today, "none", null))
        .state;
    const saturday = shift(mondayAfter, 5);
    // The anchor: from the week's Monday the recovery week has runs before
    // Saturday, so the cut below is not vacuous.
    const fromMonday = openedOn(mondayAfter).runDays ?? [];
    expect(fromMonday.some((d) => (d.date ?? "") < saturday)).toBe(true);
    const fromSaturday = openedOn(saturday);
    expect(
      (fromSaturday.runDays ?? []).filter((d) => (d.date ?? "") < saturday)
    ).toEqual([]);
    expect(fromSaturday.runDays).toEqual(
      fromMonday.filter((d) => (d.date ?? "") >= saturday)
    );
    expect(fromSaturday.runPlan?.phase).toBe("recovery");
    expect(fromSaturday.runPlan?.recoveryEndDate).toBe(shift(raceDay, 14));
  });

  it("keeps a plan a newer build wrote, and its runs, as they are", () => {
    // A plan this build cannot build. Read as free running it was cleared
    // on the first rollover an older build ran.
    const { state, profile } = racer();
    const newer = {
      ...state,
      runPlan: { mode: "next_kind", step: 2 },
    } as unknown as ProgramState;
    const next = onDay(mondayAfter, () =>
      nextRunWeek(
        newer,
        { weekStart: weekOf(mondayAfter), date: mondayAfter },
        { ...profile, runMode: "next_kind" } as unknown as UserProfile,
        "none",
        null
      )
    );
    expect(next.runPlan).toEqual({ mode: "next_kind", step: 2 });
    expect(next.runDays).toEqual(newer.runDays);
    expect(next.runDays?.length).toBeGreaterThan(0);
  });

  it("is free running once race prep has ended", () => {
    const { state, profile } = racer();
    const ended = { ...profile, runMode: "freeform" } as UserProfile;
    const next = onDay(mondayAfter, () =>
      nextRunWeek(
        state,
        { weekStart: weekOf(mondayAfter), date: mondayAfter },
        ended,
        "none",
        null
      )
    );
    expect(next.runPlan).toBeUndefined();
    expect(next.runDays).toEqual([]);
  });
});
