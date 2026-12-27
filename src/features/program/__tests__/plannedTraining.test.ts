/**
 * G1: the week the food target counts is an ordinary one of the plan, the
 * same all the way through it, and the level setup saves is the level the
 * plan is read at afterwards.
 */
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import { manualRunFitness, benchmarkFromRaceTime } from "@/lib/runPaces";
import {
  activityLevelForPlan,
  planLevelMove,
} from "@/lib/trainingActivityLevel";
import { cutCrowdedRuns } from "@/lib/crowdedWeek";
import { layoutOn } from "@/lib/plannedRunDays";
import {
  comeBack,
  newRunner,
  raceIn,
  seasonDay,
  seasonMornings,
} from "@/test/runReturns";
import { asIfBetter, keepPause } from "../pausedRunWeek";
import { plannedTraining } from "../plannedTraining";
import type { ProgramState } from "../programTypes";
import { nextRunWeek, planShape } from "../planShape";
import { setupActivityLevel } from "../setupActivityLevel";
import { rollRunWeek } from "../weekRollover";

const { decideReconciliationActions, recoveryEndDateForRace } = createRequire(
  import.meta.url
)("../../../../functions/lib/raceReconciliation.js") as {
  decideReconciliationActions: (
    profile: unknown,
    programState: unknown,
    savedRunsForRaceDate: unknown[],
    nowMs: number
  ) => { payload: Partial<ProgramState>; profilePayload: object | null };
  recoveryEndDateForRace: (race: unknown) => string | null;
};

const TODAY = "2026-11-16"; // a Monday
const inWeeks = (n: number) =>
  localDateString(addLocalDays(parseLocalDate(TODAY), n * 7 - 1));

type Answers = Parameters<typeof buildOnboardingPlan>[0];
const ANSWERS: Answers = {
  primaryGoal: "general",
  daysPerWeek: 0,
  equipment: "full_gym",
  gender: "female",
  birthYearText: "1993",
  experience: "intermediate",
  runFrequency: "regular",
  runMode: "race_prep",
  weeklyRunDays: 5,
  raceDistance: "half",
  raceTargetDate: inWeeks(14),
  injuries: ["none"],
  weightKg: 62,
  sessionMinutes: 60,
} as Answers;

const benchmark = benchmarkFromRaceTime("10k", "50:00");
if ("error" in benchmark) throw new Error(benchmark.error);

function setUp(over: Partial<OnboardingDraft>, weeklyMinutes = 270) {
  const answers = { ...ANSWERS, ...over };
  const plan = buildOnboardingPlan(answers, "recomp", TODAY, {
    runningBaseline: {
      version: 1,
      experience: "regular",
      weeklyMinutes,
      longestRunMinutes: Math.round(weeklyMinutes / 3),
      confirmedAt: TODAY,
      source: "self_reported",
    },
    runFitness: benchmark as never,
  });
  // What the account stores: the plan's fields, the race typed, and the
  // server's stamp.
  const profile = {
    ...plan.profileUpdates,
    weightKg: 62,
    heightCm: 165,
    birthYear: 1993,
    sex: "female",
    runFrequency: answers.runFrequency,
    runFitness: manualRunFitness(benchmark as never, parseLocalDate(TODAY)),
    onboardingCompletedAt: {
      toMillis: () => parseLocalDate(TODAY).getTime(),
    },
  } as unknown as UserProfile;
  return { answers, plan, profile, state: plan.programState };
}

describe("the plan's ordinary week", () => {
  it("is under the biggest week and over the first, and leaves the taper out", () => {
    const { profile, state } = setUp({});
    const planned = plannedTraining({
      profile,
      programState: state,
      today: TODAY,
    });
    const weeks = planShape({
      profile,
      programState: state,
      recentLayoff: "none",
      today: TODAY,
    })!.weeks;
    const km = weeks.map((week) => week.runKm);
    expect(planned!.runs).toBe(5);
    expect(planned!.runKm).toBeLessThan(Math.max(...km));
    expect(planned!.runKm).toBeGreaterThan(
      weeks.filter((w) => w.phase === "taper").at(-1)!.runKm
    );
  });

  it("leaves out the weeks kept easy after a marathon, so a close race asks for no less food", () => {
    const { profile, state } = setUp({ raceTargetDate: inWeeks(8) });
    const marathon = {
      distance: "marathon",
      targetDate: localDateString(addLocalDays(parseLocalDate(TODAY), -1)),
    };
    const eased = {
      ...state,
      runPlan: { ...state.runPlan!, recoveryRace: marathon },
    } as ProgramState;
    const weeks = planShape({
      profile,
      programState: eased,
      recentLayoff: "none",
      today: TODAY,
    })!.weeks;
    const easy = weeks.filter((week) => /recover/.test(week.returnNote ?? ""));
    const built = weeks.filter(
      (week) =>
        !easy.includes(week) &&
        !week.raceWeek &&
        (week.phase === "base" || week.phase === "build")
    );
    // One easy week, one stepping back up and one or two to build in: the
    // middle was an easy one.
    expect(easy.length).toBeGreaterThan(0);
    expect(built.length).toBeGreaterThan(0);
    const planned = plannedTraining({
      profile,
      programState: eased,
      today: TODAY,
    })!;
    expect(planned.runs).toBe(5);
    expect(planned.runKm).toBeGreaterThanOrEqual(
      Math.min(...built.map((week) => week.runKm))
    );
  });

  it("does not move as the weeks go by, so nothing is asked mid-plan", () => {
    const { profile, plan, state } = setUp({});
    const level = activityLevelForPlan(
      profile,
      plannedTraining({ profile, programState: state, today: TODAY })!
    );
    let now = state;
    for (let week = 1; week < 14; week++) {
      const weekStart = localDateString(
        addLocalDays(parseLocalDate(TODAY), week * 7)
      );
      now = rollRunWeek(
        now,
        profile,
        { weekStart, date: weekStart },
        "none",
        null
      ).state;
      const planned = plannedTraining({
        profile,
        programState: now,
        today: weekStart,
      });
      expect(planned, `week ${week + 1}`).not.toBeNull();
      expect(planLevelMove(level, profile, planned!)).toBeNull();
    }
    expect(plan.programState.runPlan!.mode).toBe("race_prep");
  });

  it("counts lifts by the plan's days, and free running with no plan as none", () => {
    const lifter = setUp({ runFrequency: "none", daysPerWeek: 4 });
    expect(
      plannedTraining({
        profile: lifter.profile,
        programState: lifter.state,
        today: TODAY,
      })
    ).toEqual({ runs: 0, runKm: 0, liftDays: 4, sessionMinutes: 60 });
  });

  it("reads the 30-minute goal's own week", () => {
    const starter = setUp({
      runFrequency: "new",
      runMode: "starter",
      weeklyRunDays: 3,
    });
    const planned = plannedTraining({
      profile: starter.profile,
      programState: starter.state,
      today: TODAY,
    })!;
    expect(planned.runs).toBe(3);
    expect(planned.runKm).toBeGreaterThan(5);
    expect(planned.runKm).toBeLessThan(20);
  });

  it("is the same while runs are eased or off, so a cold asks nothing of Food", () => {
    // D2 beside G1: the pause changes this week's runs and the way back, not
    // the training the plan holds in an ordinary week.
    const kinds = ["sore", "cold", "stopped", "ill", "ladder"] as const;
    for (const over of [
      {},
      { runMode: "freeform", rollingGoal: "build_10k", weeklyRunDays: 4 },
      { runMode: "starter", runFrequency: "new", weeklyRunDays: 3 },
    ] as Partial<OnboardingDraft>[]) {
      const { profile, state } = setUp(over);
      const read = (programState: ProgramState, today = TODAY) =>
        plannedTraining({ profile, programState, today });
      const well = read(state)!;
      expect(well.runs).toBeGreaterThan(2);
      const level = activityLevelForPlan(profile, well);
      // A plan with no date reads one week fewer while its runs are off, so
      // its middle one can be the next: a little further, never another level.
      const same = (planned: ReturnType<typeof read>, when: string) => {
        expect(planned!.runs, when).toBe(well.runs);
        expect(planned!.runKm / well.runKm, when).toBeCloseTo(1, 1);
        expect(planLevelMove(level, profile, planned!), when).toBeNull();
      };
      for (const kind of kinds) {
        const paused = keepPause(
          state,
          {
            kind,
            since: TODAY,
            askedWeek: TODAY,
            ...(kind === "ladder" ? { stage: 1, stageStartedWeek: TODAY } : {}),
          },
          { from: TODAY, weekSchedule: profile.weekSchedule! }
        );
        expect(paused.runPlan?.pause?.kind).toBe(kind);
        same(read(paused), `${over.runMode ?? "race"} ${kind}`);
        // Better after two weeks: the easy weeks back are not a new plan.
        const back = asIfBetter(paused, TODAY, []);
        expect(back.runPlan?.comingBack).toBeDefined();
        same(read({ ...state, runPlan: back.runPlan }), `back from ${kind}`);
      }
    }
  });

  it("is the same in a crowded week, whose runs left out are still the plan's", () => {
    // D1 beside G1: "Not this week" is one week, not fewer runs a week.
    for (const over of [
      {},
      { runMode: "freeform", rollingGoal: "build_10k", weeklyRunDays: 4 },
      { runMode: "starter", runFrequency: "new", weeklyRunDays: 3 },
    ] as Partial<OnboardingDraft>[]) {
      const { profile, state } = setUp(over);
      const read = (programState: ProgramState) =>
        plannedTraining({ profile, programState, today: TODAY })!;
      const well = read(state);
      const runDays = state.runDays ?? [];
      expect(runDays.length).toBeGreaterThan(1);
      const crowded = read({
        ...state,
        runDays: cutCrowdedRuns(
          runDays,
          new Set(runDays.slice(1).map((run) => run.id!))
        ),
      });
      expect(crowded.runs, over.runMode).toBe(well.runs);
      expect(
        planLevelMove(activityLevelForPlan(profile, well), profile, crowded),
        over.runMode
      ).toBeNull();
    }
  });

  it("counts the runs a small week holds, not the days chosen (B2)", () => {
    // 60 minutes a week on five days is two runs for now. The day's food
    // already leaves the other three out (`layoutOn`); the target agrees.
    const { profile, state } = setUp(
      { runMode: "freeform", rollingGoal: "keep_fit", weeklyRunDays: 5 },
      60
    );
    const planned = plannedTraining({
      profile,
      programState: state,
      today: TODAY,
    })!;
    const weeks = planShape({
      profile,
      programState: state,
      recentLayoff: "none",
      today: TODAY,
    })!.weeks;
    expect(profile.weeklyRunDaysTarget).toBe(5);
    expect(planned.runs).toBeLessThan(5);
    expect(weeks.map((week) => week.runs)).toContain(planned.runs);
    const off = [0, 1, 2, 3, 4, 5, 6]
      .map((n) => localDateString(addLocalDays(parseLocalDate(TODAY), n)))
      .filter((day) => {
        const type = (layout: typeof profile.weekSchedule) =>
          layout!.find((d) => d.day === parseLocalDate(day).getDay())!.type;
        const planned = layoutOn(profile.weekSchedule!, state, day);
        return type(profile.weekSchedule) === "run" && type(planned) === "rest";
      });
    expect(off.length).toBe(5 - state.runDays!.length);
  });

  it("does not move when a new runner's plan waits for the runs they did (A3)", () => {
    // Weeks away move the build on, so the weeks left hold less. That is the
    // last month's runs again, not a smaller plan: Food would have asked to
    // take the target down for a month away.
    let waited = 0;
    for (const [answers, off] of [
      [raceIn(18, "10k", 3), 42],
      [raceIn(18, "10k", 3), 28],
      [raceIn(14, "5k", 3), 28],
      [{ runMode: "freeform", rollingGoal: "build_10k" }, 42],
    ] as const) {
      const mornings = seasonMornings(newRunner(answers as never), 8);
      const { at, back } = comeBack(mornings, seasonDay(8), off);
      const before = mornings.get(seasonDay(8))!;
      const read = (state: ProgramState, today: string) =>
        plannedTraining({ profile: at.profile, programState: state, today })!;
      const well = read(before.state, seasonDay(8));
      const now = read(at.state, back);
      const plan = at.state.runPlan;
      const ladder = plan?.runWalk ?? plan?.blockInputs?.runWalk;
      if (ladder?.buildFrom) waited += 1;
      expect(now.runs).toBe(well.runs);
      expect(now.runKm / well.runKm).toBeCloseTo(1, 1);
    }
    expect(waited).toBe(4);
  });

  it("does not move while Keep fit holds the week (B7)", () => {
    const { profile, state } = setUp(
      { runMode: "freeform", rollingGoal: "keep_fit", weeklyRunDays: 4 },
      200
    );
    const level = activityLevelForPlan(
      profile,
      plannedTraining({ profile, programState: state, today: TODAY })!
    );
    let now = state;
    for (let week = 1; week < 20; week++) {
      const weekStart = localDateString(
        addLocalDays(parseLocalDate(TODAY), week * 7)
      );
      now = rollRunWeek(
        now,
        profile,
        { weekStart, date: weekStart },
        "none",
        null
      ).state;
      const planned = plannedTraining({
        profile,
        programState: now,
        today: weekStart,
      })!;
      expect(planLevelMove(level, profile, planned)).toBeNull();
    }
  });

  it("counts none of a race's runs once the server has ended it", () => {
    // The race's run days stay on the plan when the server ends a recovery
    // or a race not run; Food went on counting them as next week's training.
    const { profile, state } = setUp({ daysPerWeek: 2 });
    const race = state.runPlan!.raceGoal!.targetDate;
    const recovering: ProgramState = {
      ...state,
      runPlan: {
        ...state.runPlan!,
        phase: "recovery",
        recoveryEndDate: recoveryEndDateForRace(state.runPlan!.raceGoal!)!,
      },
    };
    const notRun: ProgramState = {
      ...state,
      runDays: [
        { ...state.runDays![0], date: race, type: "race", status: "planned" },
      ],
    };
    for (const [before, days] of [
      [recovering, 60],
      [notRun, 16],
    ] as const) {
      const { payload, profilePayload } = decideReconciliationActions(
        profile,
        before,
        [],
        addLocalDays(parseLocalDate(race), days).getTime()
      );
      expect(profilePayload).toEqual({ runMode: "freeform", raceGoal: null });
      const after = {
        ...profile,
        ...profilePayload,
      } as unknown as UserProfile;
      const left = { ...before, ...payload } as ProgramState;
      expect(left.runDays!.length).toBeGreaterThan(0);
      expect(
        plannedTraining({ profile: after, programState: left, today: TODAY })
      ).toMatchObject({ runs: 0, runKm: 0, liftDays: 2 });
    }
  });

  it("says nothing in a race's recovery, nor with no plan", () => {
    const { profile, state } = setUp({});
    expect(
      plannedTraining({ profile, programState: null, today: TODAY })
    ).toBeNull();
    expect(
      plannedTraining({
        profile,
        programState: {
          ...state,
          runPlan: { ...state.runPlan!, phase: "recovery" },
        },
        today: TODAY,
      })
    ).toBeNull();
  });
});

describe("around a race", () => {
  const read = (over: Partial<OnboardingDraft>, today = TODAY) => {
    const { profile, state } = setUp(over);
    return plannedTraining({ profile, programState: state, today });
  };

  it("reads no week from race day on, until the race is logged or cleared", () => {
    const race = inWeeks(14);
    const on = (days: number) =>
      read({}, localDateString(addLocalDays(parseLocalDate(race), days)));
    expect(on(-1)).not.toBeNull();
    for (const days of [0, 1, 5]) expect(on(days)).toBeNull();
  });

  it("says when a plan is a race's last weeks alone", () => {
    expect(read({ raceDistance: "10k", raceTargetDate: inWeeks(1) })).toEqual(
      expect.objectContaining({ lastWeeksOnly: true })
    );
    expect(read({})).not.toHaveProperty("lastWeeksOnly");
  });
});

describe("next week's running", () => {
  const input = (over: Partial<OnboardingDraft>) => {
    const { profile, state } = setUp(over);
    return {
      profile,
      programState: state,
      recentLayoff: "none" as const,
      today: TODAY,
    };
  };

  it("is the week the plan's picture draws next", () => {
    for (const over of [
      {},
      { raceDistance: "marathon", weeklyRunDays: 6 },
      { runMode: "freeform", rollingGoal: "build_10k", weeklyRunDays: 4 },
    ] as Partial<OnboardingDraft>[]) {
      const plan = input(over);
      const drawn = planShape(plan)!.weeks.find((w) => w.when === "ahead")!;
      expect(nextRunWeek(plan)).toMatchObject({
        weekKey: drawn.weekKey,
        phase: drawn.phase,
        runKm: drawn.runKm,
      });
      expect(drawn.runKm).toBeGreaterThan(10);
    }
  });

  it("is none for lifting alone, the 30-minute goal and no plan", () => {
    expect(
      nextRunWeek(input({ runFrequency: "none", daysPerWeek: 4 }))
    ).toBeNull();
    expect(
      nextRunWeek(
        input({ runFrequency: "new", runMode: "starter", weeklyRunDays: 3 })
      )
    ).toBeNull();
    expect(nextRunWeek({ ...input({}), programState: null })).toBeNull();
  });
});

describe("setup's activity level", () => {
  const saved = (over: Partial<OnboardingDraft>, weeklyMinutes?: number) => {
    const { answers, plan, profile, state } = setUp(over, weeklyMinutes);
    const setup = setupActivityLevel({
      plan,
      liftDays: answers.daysPerWeek,
      body: { weightKg: 62, heightCm: 165, age: 33, sex: "female" },
      runFrequency: answers.runFrequency,
      runFitness: benchmark as never,
      today: TODAY,
      unit: "km",
    });
    return { setup, profile, state };
  };

  it("six runs a week and no lifting is not light", () => {
    const { setup } = saved(
      {
        raceDistance: "marathon",
        weeklyRunDays: 6,
        raceTargetDate: inWeeks(18),
      },
      360
    );
    expect(setup.activityLevel).not.toBe("light");
    expect(setup.line).toMatch(/^Set for 6 runs a week, about \d+\u00a0km\.$/);
    expect(setup.typicalLine).toMatch(
      /^Set for a typical week of your plan: 6 runs, about \d+\u00a0km\.$/
    );
  });

  it("is the level the stored plan is read at, so Food asks nothing on day one", () => {
    for (const over of [
      {},
      { raceDistance: "marathon", weeklyRunDays: 6 },
      { raceDistance: "10k", weeklyRunDays: 3, daysPerWeek: 3 },
      { runMode: "freeform", rollingGoal: "build_10k", weeklyRunDays: 4 },
      { runMode: "starter", runFrequency: "new", weeklyRunDays: 3 },
      { runFrequency: "none", daysPerWeek: 5 },
    ] as Partial<OnboardingDraft>[]) {
      const { setup, profile, state } = saved(over);
      const planned = plannedTraining({
        profile,
        programState: state,
        today: TODAY,
      })!;
      expect(activityLevelForPlan(profile, planned), JSON.stringify(over)).toBe(
        setup.activityLevel
      );
    }
  });

  it("stands in the lift days' level before a step that shows it", () => {
    expect(
      setupActivityLevel({
        plan: null,
        liftDays: 4,
        body: {},
        runFrequency: "none" as never,
        runFitness: null,
        today: TODAY,
        unit: "km",
      })
    ).toEqual({ activityLevel: "moderate", line: null, typicalLine: null });
  });
});
