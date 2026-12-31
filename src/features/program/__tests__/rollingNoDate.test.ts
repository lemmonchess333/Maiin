/**
 * Run24 (3), deep dive D7: plans with no race date. "Free running" planned
 * nothing, ever, and after a race's recovery the plan stopped. A plan with
 * no date now keeps going on a four-week cycle towards its goal's soft
 * horizon (build to 5K, build to 10K, get faster at 5K, keep fit), free on
 * every account, with the profile on free running and the plan on the
 * programme.
 */
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { generateSchedule } from "@/lib/scheduleUtils";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { UserProfile } from "@/lib/auth";
import { racePlanLocked } from "@/lib/racePlanAccess";
import { runHeaderLine } from "@/lib/runHeaderLine";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { generateRollingPlan } from "../runScheduler";
import { ROLLING_GOALS, ROLLING_SPECS, type RollingGoal } from "../rollingPlan";
import { regenerateRollingPlan, rollingRunPlan } from "../rollingWeek";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import {
  isRunPlanFromNewerBuild,
  rollingGoalOf,
  runModeWithPlan,
  weekRolloverAnchor,
} from "../programMaintenance";
import { nextRunWeek } from "../weekRollover";
import { plannedRunMinutes } from "../runTimeLimits";
import type { ProgramState, ScheduledRunDay } from "../programTypes";

/** A Monday. */
const START = "2026-03-09";
const PACE = 6 * 60;
const day = (offset: number) =>
  localDateString(addLocalDays(parseLocalDate(START), offset));

const template = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;
const longKm = (week: ScheduledRunDay[]) =>
  Math.max(
    0,
    ...week
      .filter((run) => run.type === "long")
      .map((run) => template(run.templateId).config.targetDistanceKm ?? 0)
  );
const minutes = (week: ScheduledRunDay[]) =>
  week.reduce(
    (sum, run) => sum + plannedRunMinutes(template(run.templateId), PACE),
    0
  );
const sessions = (week: ScheduledRunDay[]) =>
  week.filter((run) => run.type === "tempo" || run.type === "intervals");
const isTrial = (run: ScheduledRunDay) =>
  run.templateId.startsWith("time_trial");

function plan(
  goal: RollingGoal,
  options: {
    weeks?: number;
    pace?: number | null;
    layoff?: "none" | "detrained";
    newRunnerUntil?: string | null;
  } = {}
) {
  return generateRollingPlan({
    goal,
    weekSchedule: generateSchedule(0, 4),
    weeklyRunDays: 4,
    currentDate: START,
    weekStart: START,
    planWeek: 0,
    recentLayoff: options.layoff ?? "none",
    easyPaceSPerKm: options.pace === undefined ? PACE : options.pace,
    newRunnerUntil: options.newRunnerUntil ?? null,
    weeks: options.weeks ?? 24,
  });
}

describe("the weeks of a plan with no race date (Run24 (3), D7)", () => {
  it("climbs each goal's long run to its horizon, then holds it, a lighter week every fourth", () => {
    for (const goal of ROLLING_GOALS) {
      const weeks = plan(goal);
      const longs = weeks.map(longKm);
      const horizon = ROLLING_SPECS[goal].horizon.longKm;
      expect(Math.max(...longs)).toBe(horizon);
      expect(longs.slice(-8).filter((km) => km === horizon).length).toBe(6);
      for (const back of [3, 7, 11, 15, 19, 23]) {
        expect(longs[back]).toBeLessThan(Math.max(...longs.slice(0, back)));
        expect(minutes(weeks[back])).toBeLessThan(minutes(weeks[back - 1]));
      }
      // Never more than a rung (2 km) past the longest so far: after a
      // lighter week the climb picks up where it was, a rung on.
      for (let w = 1; w < longs.length; w++)
        expect(longs[w] - Math.max(...longs.slice(0, w))).toBeLessThanOrEqual(
          2
        );
    }
  });

  it("holds each week to about 15% over the last week that was not lighter", () => {
    for (const goal of ROLLING_GOALS) {
      let last: number | null = null;
      plan(goal).forEach((week, w) => {
        const trial = week.some(isTrial);
        if (last !== null && !trial)
          // The long run's own rung may take a week over the hold, as in a
          // race block; the easy runs give way to the rest.
          expect(minutes(week)).toBeLessThanOrEqual(last * 1.15 + 25);
        if ((w + 1) % 4 !== 0 && !trial) last = minutes(week);
      });
    }
  });

  it("rotates each goal's sessions, and the trials, as the goal says", () => {
    const ids = (goal: RollingGoal, pace?: number | null) =>
      plan(goal, { pace })
        .flatMap(sessions)
        .map((run) => run.templateId);
    // Build to 5K: light sessions, a short tempo now and then, and no
    // trials. Run24 (5): the tempo is a 5K's in turn, the 20-minute tempo
    // and a progression run, and its other build weeks hold a fartlek or
    // short hills where they held strides alone.
    const build5k = ids("build_5k");
    expect(
      build5k.every((id) =>
        ["tempo_20", "progression_40", "fartlek_30", "hills_6x30s"].includes(id)
      )
    ).toBe(true);
    expect(build5k).toContain("tempo_20");
    expect(build5k).toContain("progression_40");
    // Get faster at 5K: intervals, a tempo and short reps. Run24 (5): the
    // intervals are a 5K's families in turn (1 km repeats, 5K pace, repeats
    // by time), and its short reps 200s at repetition pace in place of
    // 8 x 400 m.
    const faster = ids("faster_5k");
    expect(faster.some((id) => /^\dx1k$/.test(id))).toBe(true);
    expect(faster.some((id) => id.startsWith("5k_pace_"))).toBe(true);
    expect(faster.some((id) => /^\d+x200$/.test(id))).toBe(true);
    expect(faster).not.toContain("8x400");
    expect(faster.some((id) => id.startsWith("tempo_"))).toBe(true);
    // Without a benchmark, a 3 km trial in the second week, then 5 km ones.
    const noBenchmark = plan("faster_5k", { pace: null });
    expect(
      noBenchmark[1].some((run) => run.templateId === "time_trial_3k")
    ).toBe(true);
    expect(
      noBenchmark.flat().filter((run) => run.templateId === "time_trial_5k")
        .length
    ).toBeGreaterThanOrEqual(3);
    // With one, no 3 km trial, and the 5 km ones still come.
    const benchmarked = plan("faster_5k").flat();
    expect(benchmarked.some((run) => run.templateId === "time_trial_3k")).toBe(
      false
    );
    expect(benchmarked.some((run) => run.templateId === "time_trial_5k")).toBe(
      true
    );
  });

  it("keeps the plan's own session in place of a trial in the first weeks back from a break (Eng3 call 5)", () => {
    // Ten days away: back this week. Week 2 holds no 3 km trial; the 5 km
    // trials after it stay on their beat.
    const away = generateRollingPlan({
      goal: "faster_5k",
      weekSchedule: generateSchedule(0, 4),
      weeklyRunDays: 4,
      currentDate: START,
      weekStart: START,
      planWeek: 0,
      recentLayoff: "none",
      easyPaceSPerKm: null,
      newRunnerUntil: null,
      weeks: 24,
      recentRuns: Array.from({ length: 10 }, (_, i) => ({
        date: day(-10 - 2 * i),
        distance: 8000,
        duration: 2880,
      })),
      recentRunsAsOf: START,
    });
    const steady = plan("faster_5k", { pace: null });
    const trialsOf = (weeks: ScheduledRunDay[][]) =>
      weeks.flatMap((week, i) =>
        week.filter(isTrial).map((run) => `${i + 1}:${run.templateId}`)
      );
    expect(trialsOf(away)).toEqual(trialsOf(steady).slice(1));
    const trialDay = steady[1].find(isTrial)!.dayIndex;
    expect(away[1]).toHaveLength(steady[1].length);
    expect(away[1].some((run) => run.dayIndex === trialDay)).toBe(true);
  });

  it("holds a detrained runner at the opening with no sessions", () => {
    const weeks = plan("build_10k", { layoff: "detrained", weeks: 8 });
    expect(weeks.flatMap(sessions)).toEqual([]);
    expect(new Set(weeks.map(longKm)).size).toBe(1);
  });

  it("gives a new runner's first weeks their run-walk sessions and no quality", () => {
    const weeks = plan("build_5k", {
      newRunnerUntil: day(6 * 7),
      pace: null,
      weeks: 6,
    });
    expect(weeks.flatMap(sessions)).toEqual([]);
    expect(
      weeks.flat().every((run) => template(run.templateId).config.runWalk)
    ).toBe(true);
  });

  it("builds the same week from any week of the plan, the same plan and profile", () => {
    const whole = plan("keep_fit");
    const week9 = generateRollingPlan({
      goal: "keep_fit",
      weekSchedule: generateSchedule(0, 4),
      weeklyRunDays: 4,
      currentDate: day(9 * 7),
      weekStart: day(9 * 7),
      planWeek: 9,
      recentLayoff: "none",
      easyPaceSPerKm: PACE,
    });
    expect(week9[0]).toEqual(whole[9]);
  });
});

/* B7: a regular runner's Keep fit went from 105 minutes a week to 162 by
   week 11, with an all-out 5 km every five weeks. */
describe("Keep fit for someone who already runs", () => {
  const keepFit = (
    weeklyMinutes: number,
    longestRunMinutes: number,
    more: {
      experience?: "regular" | "building" | "returning";
      runDays?: number;
      pace?: number | null;
    } = {}
  ) =>
    generateRollingPlan({
      goal: "keep_fit",
      weekSchedule: generateSchedule(0, more.runDays ?? 4),
      weeklyRunDays: more.runDays ?? 4,
      currentDate: START,
      weekStart: START,
      planWeek: 0,
      recentLayoff: "none",
      easyPaceSPerKm: more.pace === undefined ? PACE : more.pace,
      runningBaseline: {
        version: 1,
        experience: more.experience ?? "regular",
        weeklyMinutes,
        longestRunMinutes,
        confirmedAt: START,
        source: "self_reported",
      },
      weeks: 27,
    });

  it("105 minutes a week never passes 126 in 27 weeks", () => {
    const weeks = keepFit(105, 40).map(minutes);
    expect(Math.max(...weeks)).toBeLessThanOrEqual(126);
    // It still climbs, and holds what it climbed to, a lighter week in four.
    expect(Math.min(...weeks.slice(24))).toBeGreaterThan(110);
    expect(weeks[23]).toBeLessThan(weeks[22]);
  });

  it("stops a fifth over the start for any regular runner", () => {
    for (const own of [60, 90, 105, 160, 240, 320])
      for (const runDays of [2, 3, 4, 5, 6])
        for (const share of [0.35, 0.5]) {
          const weeks = keepFit(own, Math.round(own * share), { runDays });
          expect(
            Math.max(...weeks.map(minutes)),
            `${own} min, ${runDays} days, longest ${share}`
          ).toBeLessThanOrEqual(own * 1.2 + 0.5);
          expect(weeks.every((week) => week.length > 0)).toBe(true);
        }
  });

  it("reaches the month that asks, and Build up climbs from there", () => {
    const weeks = keepFit(105, 40).map(minutes);
    const top = [...weeks.slice(8, 12)].sort((x, y) => y - x).slice(0, 3);
    const held = Math.round(top.reduce((sum, n) => sum + n, 0) / 3);
    // `keepFitHeldMinutes` counts nine tenths of the top week as held.
    expect(held).toBeGreaterThanOrEqual(126 * 0.9);
    const next = keepFit(held, 48).map(minutes);
    expect(Math.max(...next)).toBeGreaterThan(126);
    expect(Math.max(...next)).toBeLessThanOrEqual(held * 1.2);
  });

  it("still climbs for someone building the habit", () => {
    const weeks = keepFit(90, 30, { experience: "building" }).map(minutes);
    expect(Math.max(...weeks)).toBeGreaterThan(90 * 1.2);
  });

  it("offers its trials after the first, as easy runs", () => {
    const weeks = keepFit(105, 40, { pace: null });
    expect(weeks.flat().filter(isTrial)).toHaveLength(1);
    expect(weeks[1].some((run) => run.templateId === "time_trial_3k")).toBe(
      true
    );
    const offers = weeks.map((week) =>
      week.filter((run) => run.trainingBasis?.reason === "trialOffer")
    );
    expect(offers.flatMap((week, w) => (week.length ? [w + 1] : []))).toEqual([
      7, 11, 17, 22, 27,
    ]);
    for (const run of offers.flat()) {
      expect(run.type).toBe("easy");
      expect(run.trainingBasis?.originalTemplateId).toMatch(/^time_trial_/);
    }
    // Whoever they are, and with a benchmark there is no first one either.
    expect(plan("keep_fit").flat().filter(isTrial)).toEqual([]);
    expect(plan("build_10k").flat().filter(isTrial).length).toBeGreaterThan(0);
  });
});

const runner = {
  tuning: { volume: "standard", difficulty: "standard" },
  easyPaceSPerKm: PACE,
  runningBaseline: null,
  runTimeLimits: null,
  newRunnerUntil: null,
} as const;

describe("a plan's week from today (Run19, as a race plan's)", () => {
  it("plans no run before today, and starts next week when none of this week's is left", () => {
    const thursday = regenerateRollingPlan({
      record: null,
      runner: { ...runner },
      goal: "keep_fit",
      planWeek: 0,
      weekSchedule: generateSchedule(0, 4),
      weeklyRunDays: 4,
      currentDate: day(3),
      weekStart: START,
      recentLayoff: "none",
      recentRuns: null,
      plannedFrom: day(3),
    });
    expect(thursday.runDays.every((run) => run.date! >= day(3))).toBe(true);
    expect(thursday.runDays.length).toBeGreaterThan(0);
    expect(thursday.runPlan).toEqual(rollingRunPlan("keep_fit", 0, START));
    // Made on the Sunday after the week's last run day: the plan starts on
    // next week's runs, at its first week (the empty week was never one of
    // its weeks)...
    const sundaySchedule = [
      { day: 0, type: "rest" },
      { day: 1, type: "run" },
      { day: 2, type: "run" },
      { day: 3, type: "rest" },
      { day: 4, type: "run" },
      { day: 5, type: "rest" },
      { day: 6, type: "run" },
    ] as const;
    const madeSunday = regenerateRollingPlan({
      record: null,
      runner: { ...runner },
      goal: "keep_fit",
      planWeek: 0,
      fresh: true,
      weekSchedule: [...sundaySchedule],
      weeklyRunDays: 4,
      currentDate: day(6),
      weekStart: START,
      recentLayoff: "none",
      recentRuns: null,
      plannedFrom: day(6),
    });
    expect(madeSunday.runPlan).toEqual(rollingRunPlan("keep_fit", 0, day(7)));
    expect(madeSunday.runDays.every((run) => run.weekKey === day(7))).toBe(
      true
    );
    // ...while a plan already running moves on a week with the calendar.
    const lateSunday = regenerateRollingPlan({
      record: null,
      runner: { ...runner },
      goal: "keep_fit",
      planWeek: 0,
      weekSchedule: [
        { day: 0, type: "rest" },
        { day: 1, type: "run" },
        { day: 2, type: "run" },
        { day: 3, type: "rest" },
        { day: 4, type: "run" },
        { day: 5, type: "rest" },
        { day: 6, type: "run" },
      ],
      weeklyRunDays: 4,
      currentDate: day(6),
      weekStart: START,
      recentLayoff: "none",
      recentRuns: null,
      plannedFrom: day(6),
    });
    expect(lateSunday.runPlan.rollingWeekKey).toBe(day(7));
    expect(lateSunday.runPlan.currentWeek).toBe(1);
    expect(lateSunday.runDays.every((run) => run.weekKey === day(7))).toBe(
      true
    );
  });

  it("reads a new runner's run-walk ladder from the plan of the same goal, and begins it for another", () => {
    // Two weeks not done have moved the plan's ladder two weeks later.
    const calendar = day(8 * 7);
    const held = {
      until: day(10 * 7),
      stageStartedWeek: START,
      weighedTo: START,
    };
    const ladderOf = (goal: "keep_fit" | "build_10k") =>
      regenerateRollingPlan({
        record: {
          runPlan: { ...rollingRunPlan("keep_fit", 2, START), runWalk: held },
        },
        runner: { ...runner, newRunnerUntil: calendar },
        goal,
        planWeek: 2,
        weekSchedule: generateSchedule(0, 3),
        weeklyRunDays: 3,
        currentDate: START,
        weekStart: START,
        recentLayoff: "none",
        recentRuns: null,
      }).runPlan.runWalk;
    expect(ladderOf("keep_fit")).toMatchObject(held);
    expect(ladderOf("build_10k")).toMatchObject({ until: calendar });
  });
});

const profile = (over: Partial<UserProfile> = {}): UserProfile =>
  ({
    uid: "u",
    runMode: "freeform",
    weeklyRunDaysTarget: 4,
    weekSchedule: generateSchedule(0, 4),
    ...over,
  }) as UserProfile;

function makeInput(over: Partial<PlanBuilderInput> = {}): PlanBuilderInput {
  return {
    primaryGoal: "general",
    nutritionPhase: "recomp",
    experience: "intermediate",
    liftDays: 0,
    preferredSplit: "full_body",
    runMode: "freeform",
    weeklyRunDays: 4,
    equipment: "full_gym",
    injuries: [],
    currentDate: day(1),
    ...over,
  };
}

describe("a plan with no race date in the programme", () => {
  it("is built by a save, on free running, with run days and the plan's first week", () => {
    const out = buildPlan(makeInput({ rollingGoal: "build_10k" }));
    expect(out.profileUpdates.runMode).toBe("freeform");
    expect(out.profileUpdates.weeklyRunDaysTarget).toBe(4);
    expect(out.weekSchedule.filter((d) => d.type !== "rest").length).toBe(4);
    expect(out.programState.runPlan).toEqual(
      rollingRunPlan("build_10k", 0, START)
    );
    expect(out.programState.runDays!.length).toBeGreaterThan(0);
    expect(out.programState.runDays!.every((run) => run.date! >= day(1))).toBe(
      true
    );
    // Free, as only half and full marathon race plans are Pro after week 1.
    expect(
      racePlanLocked({ isPro: false, runPlan: { ...out.programState.runPlan } })
    ).toBe(false);
  });

  it("made on a Sunday after the week's last run day, starts next week at its first week", () => {
    // In any time zone: Kiritimati's Sunday 00:22 is UTC's Saturday.
    const out = buildPlan(
      makeInput({
        rollingGoal: "keep_fit",
        currentDate: day(6),
        weekSchedule: [
          { day: 0, type: "rest" },
          { day: 1, type: "run" },
          { day: 2, type: "run" },
          { day: 3, type: "rest" },
          { day: 4, type: "run" },
          { day: 5, type: "rest" },
          { day: 6, type: "run" },
        ],
      })
    );
    expect(out.programState.runPlan).toEqual(
      rollingRunPlan("keep_fit", 0, day(7))
    );
  });

  it("is kept by a lifting save that says nothing of it, and taken away by null", () => {
    const made = buildPlan(makeInput({ rollingGoal: "keep_fit" }));
    const state: ProgramState = {
      ...made.programState,
      runPlan: { ...made.programState.runPlan!, currentWeek: 5 },
    };
    const kept = buildPlan(
      makeInput({ existingState: state, preserveHistory: true })
    );
    expect(kept.programState.runPlan).toMatchObject({
      mode: "rolling",
      rollingGoal: "keep_fit",
      currentWeek: 5,
    });
    expect(kept.profileUpdates.weeklyRunDaysTarget).toBe(4);
    const gone = buildPlan(
      makeInput({
        existingState: state,
        preserveHistory: true,
        rollingGoal: null,
      })
    );
    expect(gone.programState.runPlan).toBeUndefined();
    expect(gone.programState.runDays).toEqual([]);
    expect(gone.profileUpdates.weeklyRunDaysTarget).toBe(0);
    // Eng2 call 1: a new goal carries the plan's level. From keep_fit's
    // opening long run, faster_5k's own opening is the week at that level.
    const changed = buildPlan(
      makeInput({
        existingState: state,
        preserveHistory: true,
        rollingGoal: "faster_5k",
      })
    );
    expect(changed.programState.runPlan?.currentWeek).toBe(0);
  });

  it("is read only on free running: a race or the starter goal takes its place", () => {
    const state = { runPlan: rollingRunPlan("keep_fit", 2, START) };
    expect(rollingGoalOf(state, profile())).toBe("keep_fit");
    expect(runModeWithPlan(profile(), state)).toBe("rolling");
    expect(rollingGoalOf(state, profile({ runMode: "race_prep" }))).toBeNull();
    expect(rollingGoalOf(state, profile({ runMode: "starter" }))).toBeNull();
    expect(
      rollingGoalOf(
        { runPlan: { mode: "rolling", rollingGoal: "run_far" as RollingGoal } },
        profile()
      )
    ).toBeNull();
    expect(isRunPlanFromNewerBuild(state.runPlan)).toBe(false);
  });

  it("rolls on a week at a time from its runs' week", () => {
    const made = buildPlan(makeInput({ rollingGoal: "keep_fit" }));
    const who = profile();
    expect(weekRolloverAnchor(made.programState, who)).toEqual({
      side: "run",
      weekKey: START,
    });
    const next = nextRunWeek(
      made.programState,
      { weekStart: day(7), date: day(7) },
      who,
      "none"
    );
    expect(next.runPlan).toEqual(rollingRunPlan("keep_fit", 1, day(7)));
    expect(next.runDays!.length).toBe(4);
    expect(next.runDays!.every((run) => run.weekKey === day(7))).toBe(true);
    expect(next.raceBlock).toBeNull();
  });

  it("names the goal and its week on Train", () => {
    expect(
      runHeaderLine({
        runMode: "freeform",
        raceGoal: null,
        currentWeek: 2,
        todayKey: START,
        rollingGoal: "build_10k",
      })
    ).toBe("Build to 10K · Week 3");
  });

  it("is chosen at setup, for someone who runs", () => {
    const draft = {
      primaryGoal: "running",
      daysPerWeek: 0,
      equipment: "full_gym",
      gender: "male",
      experience: "intermediate",
      runFrequency: "regular",
      runMode: "freeform",
      rollingGoal: "build_5k",
      weeklyRunDays: 3,
      raceDistance: "10k",
      raceTargetDate: "",
      injuries: [],
      weightKg: 70,
    } as unknown as OnboardingDraft;
    const made = buildOnboardingPlan(draft, "recomp", day(1));
    expect(made.programState.runPlan?.mode).toBe("rolling");
    expect(made.programState.runPlan?.rollingGoal).toBe("build_5k");
    expect(made.profileUpdates.weeklyRunDaysTarget).toBe(3);
    const none = buildOnboardingPlan(
      { ...draft, runFrequency: "none" },
      "recomp",
      day(1)
    );
    expect(none.programState.runPlan).toBeUndefined();
  });
});

/* Eng1 call 13: one climb rule for every plan. A rolling plan's long run
   climbs at most a rung every two build weeks (its spec's top rate), and
   this week's is held a rung past the runs done after a week that was
   done, as a race block's is. */
describe("another goal with no race date keeps the plan's level (Eng2 call 1)", () => {
  /** A state on `goal`, its runs this week the plan's week `week`. */
  const heldAt = (goal: RollingGoal, week: number): ProgramState => {
    const made = buildPlan(makeInput({ rollingGoal: goal }));
    return {
      ...made.programState,
      runPlan: { ...made.programState.runPlan!, currentWeek: week },
      runDays: plan(goal, { weeks: week + 1 })[week],
    };
  };
  const switchTo = (
    state: ProgramState,
    goal: RollingGoal,
    over: Partial<PlanBuilderInput> = {}
  ) =>
    buildPlan(
      makeInput({
        existingState: state,
        preserveHistory: true,
        rollingGoal: goal,
        ...over,
      })
    ).programState;
  /** The first week of `goal`'s own plan whose long run is `km`. */
  const firstWeekAt = (goal: RollingGoal, km: number) =>
    plan(goal).findIndex((week, w) => w % 4 !== 3 && longKm(week) === km);

  it("starts the new goal at its week whose long run is the one held", () => {
    const from = plan("build_10k");
    const week = from.findIndex((w) => longKm(w) === 8);
    expect(week).toBeGreaterThan(0);
    const out = switchTo(heldAt("build_10k", week), "faster_5k");
    expect(longKm(out.runDays!)).toBe(8);
    expect(out.runPlan?.currentWeek).toBe(firstWeekAt("faster_5k", 8));
    expect(out.runPlan?.currentWeek).toBeGreaterThan(0);
    expect(out.runPlan?.rollingGoal).toBe("faster_5k");
  });

  it("keeps the level of a runner with no confirmed pace (C1)", () => {
    // Their longest run in minutes, no pace known: the weeks searched read
    // as holding no long run, so a change of goal went back to the opening.
    const runningBaseline = {
      version: 1,
      experience: "regular",
      weeklyMinutes: 90,
      longestRunMinutes: 35,
      confirmedAt: day(-56),
      source: "self_reported",
    } as const;
    const week = plan("build_10k").findIndex((w) => longKm(w) === 8);
    const held = heldAt("build_10k", week);
    const switched = (state: ProgramState) =>
      switchTo(state, "faster_5k", { runningBaseline, runFitness: null });
    const fromKm = switched(held).runPlan?.currentWeek;
    expect(fromKm).toBe(firstWeekAt("faster_5k", 8));
    // The same long run by time is the same level.
    const byTime = switched({
      ...held,
      runDays: held.runDays!.map((run) =>
        run.type === "long"
          ? {
              ...run,
              templateId: "long_time_45",
              trainingBasis: {
                originalTemplateId: run.templateId,
                confirmedAt: day(-56),
                reason: "timed" as const,
              },
            }
          : run
      ),
    });
    expect(byTime.runPlan?.currentWeek).toBe(fromKm);
    expect(
      byTime.runDays!.some((run) => run.trainingBasis?.reason === "timed")
    ).toBe(true);
  });

  it("starts at the new goal's own peak when the long run held is past it", () => {
    const from = plan("build_10k");
    const peak = ROLLING_SPECS.keep_fit.horizon.longKm;
    const week = from.findIndex((w) => longKm(w) > peak);
    expect(week).toBeGreaterThan(0);
    const out = switchTo(heldAt("build_10k", week), "keep_fit");
    expect(longKm(out.runDays!)).toBe(peak);
    expect(out.runPlan?.currentWeek).toBe(firstWeekAt("keep_fit", peak));
  });

  it("starts at the opening for a runner back from a long break", () => {
    const week = plan("build_10k").findIndex((w) => longKm(w) === 8);
    const out = switchTo(heldAt("build_10k", week), "faster_5k", {
      recentLayoff: "detrained",
    });
    expect(out.runPlan?.currentWeek).toBe(0);
  });

  it("is held to a rung past the longest run done, as every rolling week is", () => {
    const week = plan("build_10k").findIndex((w) => longKm(w) === 8);
    const out = switchTo(heldAt("build_10k", week), "faster_5k", {
      // Last week's four runs, none longer than 4 km.
      recentRuns: [-7, -5, -3, -1].map((d) => ({
        date: day(d),
        distance: 4000,
        duration: 4 * PACE,
      })),
    });
    expect(longKm(out.runDays!)).toBe(6);
  });
});

describe("a rolling plan's long run and the runs done (Eng1 call 13)", () => {
  /** Week 12 of build to 10K, whose calendar long run is 12 km. */
  const MONDAY = day(84);
  /** Four weeks of three 5 km runs and a Sunday run of `sundayKm`, the
   *  last week with only `lastWeekRuns` of them. */
  const runs = (sundayKm: number, lastWeekRuns = 4) =>
    [4, 3, 2, 1].flatMap((weeksBack) =>
      [0, 2, 4, 6].slice(0, weeksBack === 1 ? lastWeekRuns : 4).map((d) => {
        const km = d === 6 ? sundayKm : 5;
        return {
          date: localDateString(
            addLocalDays(parseLocalDate(MONDAY), d - 7 * weeksBack)
          ),
          distance: km * 1000,
          duration: km * PACE,
        };
      })
    );
  const week = (recentRuns?: ReturnType<typeof runs>) =>
    generateRollingPlan({
      goal: "build_10k",
      weekSchedule: generateSchedule(0, 4),
      weeklyRunDays: 4,
      currentDate: MONDAY,
      weekStart: MONDAY,
      planWeek: 12,
      recentLayoff: "none",
      easyPaceSPerKm: PACE,
      recentRuns,
      recentRunsAsOf: MONDAY,
      weeks: 2,
    });
  const longRun = (w: ScheduledRunDay[]) => w.find((r) => r.type === "long");

  it("keeps the slower top rate as each goal's setting", () => {
    for (const goal of ROLLING_GOALS)
      expect(ROLLING_SPECS[goal].weeksPerLongRung).toBe(2);
  });

  it("holds this week's long run a rung past the longest run done", () => {
    expect(longRun(week()[0])?.templateId).toBe("long_12k");
    const [now, ahead] = week(runs(6));
    expect(longRun(now)).toMatchObject({
      templateId: "long_8k",
      trainingBasis: {
        originalTemplateId: "long_12k",
        confirmedAt: MONDAY,
        reason: "runs",
      },
    });
    // The weeks ahead, not yet run, climb by the plan's own calendar.
    expect(longRun(ahead)?.templateId).toBe("long_12k");
    expect(longRun(ahead)?.trainingBasis).toBeUndefined();
  });

  it("climbs by the calendar for a person with no saved runs at all", () => {
    // Eng1 call 13 STATUS (owner): none saved, none imported, ever.
    const [now] = week([]);
    expect(longRun(now)?.templateId).toBe("long_12k");
    expect(longRun(now)?.trainingBasis).toBeUndefined();
  });

  it("holds it at the longest run done after a week not done", () => {
    expect(longRun(week(runs(8, 1))[0])?.templateId).toBe("long_8k");
  });

  it("reads the longest run done from the 30 days before the long run's own day (Eng1 call 15)", () => {
    // Runs on Monday, Wednesday, Friday and Saturday: the long run is
    // Saturday's. A 12 km run 29 days before the Monday is in the 30 days
    // before it, and 34 days before the long run: out, as the climb reads
    // it, so the hold stays a rung past the 6 km runs.
    const old = {
      date: localDateString(addLocalDays(parseLocalDate(MONDAY), -29)),
      distance: 12000,
      duration: 12 * PACE,
    };
    const [now] = generateRollingPlan({
      goal: "build_10k",
      weekSchedule: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
        day: d,
        type: [1, 3, 5, 6].includes(d) ? ("run" as const) : ("rest" as const),
      })),
      weeklyRunDays: 4,
      currentDate: MONDAY,
      weekStart: MONDAY,
      planWeek: 12,
      recentLayoff: "none",
      easyPaceSPerKm: PACE,
      recentRuns: [old, ...runs(6)],
      recentRunsAsOf: MONDAY,
      weeks: 2,
    });
    expect(longRun(now)?.date).toBe(
      localDateString(addLocalDays(parseLocalDate(MONDAY), 5))
    );
    expect(longRun(now)?.templateId).toBe("long_8k");
  });

  it("leaves a runner who has run the plan's long runs on the plan", () => {
    expect(longRun(week(runs(12))[0])?.templateId).toBe("long_12k");
  });
});
