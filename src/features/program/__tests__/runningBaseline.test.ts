import { computePlanMetadata } from "@/lib/runPlanMetadata";
import { describe, expect, it } from "vitest";
import {
  fitWeekToRunningBaseline,
  isRunningBaseline,
  readyForOneFaster,
  runningClimb,
  type RunningBaseline,
} from "../runningBaseline";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { generateRacePlanV2 } from "../runScheduler";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { runDaysForNowLine } from "@/lib/runDaysForNow";
import { generateSchedule } from "@/lib/scheduleUtils";
import { getRaceGoalPlannerState } from "@/lib/raceGoalPlanner";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { ScheduledRunDay } from "../programTypes";

const baseline: RunningBaseline = {
  version: 1,
  experience: "building",
  weeklyMinutes: 90,
  longestRunMinutes: 40,
  confirmedAt: "2026-09-07",
  source: "self_reported",
};
const input: PlanBuilderInput = {
  primaryGoal: "general",
  nutritionPhase: "recomp",
  experience: "intermediate",
  liftDays: 2,
  preferredSplit: "full_body",
  runMode: "race_prep",
  weeklyRunDays: 3,
  equipment: "full_gym",
  injuries: [],
  currentDate: "2026-09-07",
  raceGoal: { distance: "marathon", targetDate: "2026-12-06" },
};
const duration = (row: ScheduledRunDay) =>
  RUN_TEMPLATES.find((t) => t.id === row.templateId)!.estimatedDuration;

describe("confirmed running starting point", () => {
  it("changes a real plan, commits the report and agrees with the exact preview", () => {
    const original = buildPlan(input);
    const plan = buildPlan({
      ...input,
      runningBaseline: baseline,
      preserveHistory: true,
      existingState: original.programState,
    });
    const preview = getRaceGoalPlannerState({
      distance: "marathon",
      targetDate: input.raceGoal!.targetDate,
      currentDate: input.currentDate,
      liftDays: 2,
      weeklyRunDays: 3,
      runningBaseline: baseline,
    });
    expect(plan.profileUpdates.runningBaseline).toEqual(baseline);
    expect(plan.programState.runDays).not.toEqual(
      original.programState.runDays
    );
    expect(
      plan.programState.runDays!.reduce((sum, row) => sum + duration(row), 0)
    ).toBe(preview.firstWeekMinutes);
    expect(preview.firstWeekMinutes).toBeLessThanOrEqual(90);
    // With no pace known, the first week's long run is by time, at or under
    // the longest run given: 40 minutes, where it was 6 km (C1). The rest
    // are easy.
    const runs = plan.programState.runDays!;
    expect(
      runs.find((row) => row.trainingBasis?.reason === "timed")
    ).toMatchObject({
      templateId: "easy_40",
      trainingBasis: { originalTemplateId: "long_14k" },
    });
    expect(runs.every((row) => row.type === "easy")).toBe(true);
    expect(Math.max(...runs.map(duration))).toBeLessThanOrEqual(40);
    expect(plan.programState.runDays!.map((row) => row.date)).toEqual(
      original.programState.runDays!.map((row) => row.date)
    );
    expect(plan.programState.workouts).toEqual(original.programState.workouts);
  });
  it("carries a short timed prescription into launch and tracking", () => {
    const plan = buildPlan({
      ...input,
      runningBaseline: {
        ...baseline,
        weeklyMinutes: 30,
        longestRunMinutes: 10,
      },
    });
    const row = plan.programState.runDays![0];
    const result = computePlanMetadata({
      profileRunMode: "race_prep",
      todayDayIndex: row.dayIndex,
      todayDate: row.date,
      runPlan: plan.programState.runPlan,
      runDays: plan.programState.runDays,
      urlTemplateId: row.templateId,
      urlType: null,
      displayUnit: "km",
    });
    expect(result.prefill.target).toEqual({ type: "time", value: 600 });
    expect(result.prefill.segments).toEqual([
      expect.objectContaining({
        type: "easy",
        target: { kind: "duration", seconds: 600 },
      }),
    ]);
    expect(result.metadata.scheduledRunId).toBe(row.id);
  });
  it("keeps legacy output and removal explicit", () => {
    expect(
      buildPlan({ ...input, runningBaseline: null }).programState.runDays
    ).toEqual(buildPlan(input).programState.runDays);
    expect(
      buildPlan({ ...input, runningBaseline: null }).profileUpdates
        .runningBaseline
    ).toBeNull();
  });
  it("keeps completed, moved, skipped and explicitly swapped history after a reviewed save", () => {
    const original = buildPlan(input);
    const rows = original.programState.runDays!;
    rows[0] = { ...rows[0], completed: true, status: "completed_exact" };
    rows[1] = { ...rows[1], userOverride: "easy_50" };
    rows[2] = {
      ...rows[2],
      movedFromDate: rows[2].date,
      date: "2026-09-12",
      dayIndex: 6,
    };
    const saved = buildPlan({
      ...input,
      runningBaseline: baseline,
      preserveHistory: true,
      existingState: original.programState,
    });
    for (const row of rows)
      expect(saved.programState.runDays).toContainEqual(row);
  });
  it("preserves race day and regenerates the same future weeks, and a start above the race's curve starts the plan from it", () => {
    const weekSchedule = buildPlan(input).weekSchedule;
    const args = {
      weekSchedule,
      raceGoal: input.raceGoal!,
      weeklyRunDays: 3,
      currentDate: input.currentDate,
      weekStart: input.currentDate,
      recentLayoff: "none" as const,
      runningBaseline: {
        ...baseline,
        experience: "regular" as const,
        weeklyMinutes: 400,
        longestRunMinutes: 150,
      },
    };
    const block = generateRacePlanV2(args);
    const unrestricted = generateRacePlanV2({ ...args, runningBaseline: null });
    expect(block.weeks.flat().filter((row) => row.type === "race")).toEqual(
      unrestricted.weeks.flat().filter((row) => row.type === "race")
    );
    // Each rebuild carries the block and what it is sized from, as the
    // rollover does (Run24 (1), (2), (8)).
    let blockInputs = block.blockInputs;
    const byDistance = (row: ScheduledRunDay) => {
      if (row.trainingBasis?.reason !== "timed") return row;
      const { trainingBasis, ...rest } = row;
      const templateId = trainingBasis.originalTemplateId;
      return {
        ...rest,
        templateId,
        id: row.id?.replace(row.templateId, templateId),
      };
    };
    for (let i = 0; i < block.totalWeeks; i++) {
      const date = localDateString(
        addLocalDays(parseLocalDate(input.currentDate), 7 * i)
      );
      const regenerated = generateRacePlanV2({
        ...args,
        currentDate: date,
        weekStart: date,
        planTotalWeeks: block.totalWeeks,
        blockInputs,
        // Run24 (2): the block's shorter base, carried as the record does.
        shortBase: block.shortBase,
      });
      // C1: begun with no pace known, a week's long run is by time.
      expect(regenerated.weeks[0].map(byDistance)).toEqual(
        block.weeks[i].map(byDistance)
      );
      blockInputs = regenerated.blockInputs;
    }
    // Run24 (2): 400 minutes a week and a 150-minute run are past where
    // this marathon's plan starts, so the plan starts from them: a longer
    // first long run and longer weekday runs, and no week turns easy for
    // want of a review.
    const minutesOf = (week: ScheduledRunDay[]) =>
      week.reduce(
        (sum, run) =>
          sum +
          (RUN_TEMPLATES.find((t) => t.id === run.templateId)
            ?.estimatedDuration ?? 0),
        0
      );
    expect(minutesOf(block.weeks[0])).toBeGreaterThan(
      minutesOf(unrestricted.weeks[0])
    );
    expect(Math.max(...block.weeks.map(minutesOf))).toBeGreaterThan(
      Math.max(...unrestricted.weeks.map(minutesOf))
    );
    // A build's quality: not a base week's light session (Run24 (5)).
    const quality = (weeks: ScheduledRunDay[][]) =>
      weeks
        .flat()
        .filter(
          (run) =>
            (run.type === "tempo" || run.type === "intervals") &&
            !/^(fartlek_30|hills_6x30s)$/.test(run.templateId)
        ).length;
    // One more: a regular runner above the base gets a shorter base, so its
    // build starts sooner (Run24 (2)).
    expect(block.shortBase).toBe(true);
    expect(quality(block.weeks)).toBe(quality(unrestricted.weeks) + 1);
  });
  it("runs two days of the three where the report holds no more, and shows a floor over it", () => {
    const week: ScheduledRunDay[] = [0, 1, 2].map((dayIndex) => ({
      dayIndex,
      templateId: "easy_30",
      type: "easy",
    }));
    const start = { ...baseline, weeklyMinutes: 10, longestRunMinutes: 10 };
    const result = fitWeekToRunningBaseline(
      week,
      start,
      runningClimb(start, start.confirmedAt)
    );
    // B2: fewer days, never fewer than two. It was three 10-minute runs.
    expect(result).toHaveLength(2);
    expect(result.reduce((sum, row) => sum + duration(row), 0)).toBe(20);
    expect(week.every((row) => row.templateId === "easy_30")).toBe(true);
  });

  it.each([
    null,
    {},
    { ...baseline, weeklyMinutes: 0 },
    { ...baseline, longestRunMinutes: 100 },
    { ...baseline, experience: "expert" },
    { ...baseline, confirmedAt: "2026-02-30" },
    { ...baseline, weeklyMinutes: Infinity },
  ])("rejects invalid report %#", (value) =>
    expect(isRunningBaseline(value)).toBe(false)
  );
});

describe("someone building a routine keeps one faster session (B2)", () => {
  const START = "2026-03-09";
  const race = (
    weeklyMinutes: number,
    longestRunMinutes: number,
    days: number,
    {
      experience = "building" as RunningBaseline["experience"],
      distance = "10k" as "10k" | "half",
      weeks = 12,
    } = {}
  ) =>
    generateRacePlanV2({
      weekSchedule: generateSchedule(0, days),
      raceGoal: {
        distance,
        targetDate: localDateString(
          addLocalDays(parseLocalDate(START), weeks * 7 - 1)
        ),
      },
      weeklyRunDays: days,
      currentDate: START,
      weekStart: START,
      recentLayoff: "none",
      easyPaceSPerKm: 390,
      runningBaseline: {
        ...baseline,
        experience,
        weeklyMinutes,
        longestRunMinutes,
        confirmedAt: "2026-03-08",
      },
    }).weeks;
  /** The base's light sessions are strides by another name, and stay as
   *  they were. */
  const faster = (week: readonly ScheduledRunDay[]) =>
    week.filter(
      (run) =>
        (run.type === "tempo" || run.type === "intervals") &&
        !/^(fartlek_30|hills_6x30s)$/.test(run.templateId)
    );
  const fasterWeeks = (weeks: ScheduledRunDay[][]) =>
    weeks.filter((week) => faster(week).length > 0).length;
  /** The weeks with any faster running, the gentle first ones among them
   *  (`buildingRunner`). */
  const sessionWeeks = (weeks: ScheduledRunDay[][]) =>
    weeks.filter((week) =>
      week.some((run) => run.type === "tempo" || run.type === "intervals")
    ).length;

  it("gives 90 minutes a week five faster weeks or more on 3, 4 and 5 days, none in the first four", () => {
    for (const longest of [30, 45])
      for (const days of [3, 4, 5]) {
        const weeks = race(90, longest, days);
        const said = `${days} days from ${longest}`;
        expect(sessionWeeks(weeks), said).toBeGreaterThanOrEqual(5);
        expect(fasterWeeks(weeks.slice(0, 4)), said).toBe(0);
        // One a week, wherever the week is held.
        for (const week of weeks)
          expect(faster(week).length, said).toBeLessThanOrEqual(1);
      }
  });

  it("never loses more than one faster week to a day added", () => {
    for (const [minutes, longest] of [
      [60, 25],
      [90, 30],
      [90, 45],
      [120, 50],
    ])
      for (const distance of ["10k", "half"] as const) {
        const counts = [3, 4, 5].map((days) =>
          fasterWeeks(race(minutes, longest, days, { distance, weeks: 14 }))
        );
        for (let i = 1; i < counts.length; i++)
          expect(
            counts[i],
            `${distance} ${minutes} min: ${counts}`
          ).toBeGreaterThanOrEqual(counts[i - 1] - 1);
      }
  }, 60_000);

  it("runs fewer days rather than 10-minute runs, two at least", () => {
    for (const minutes of [40, 60, 75])
      for (const days of [3, 4, 5, 6])
        for (const week of race(minutes, 25, days)) {
          expect(week.map((run) => run.templateId)).not.toContain("easy_10");
          expect(week.length).toBeGreaterThanOrEqual(2);
        }
    const [first] = race(60, 25, 5);
    expect(first.map((run) => run.templateId)).toEqual([
      "easy_20",
      "easy_20_strides",
      "easy_20",
    ]);
    // The days come back as the running grows.
    expect(race(60, 25, 5).at(-2)).toHaveLength(5);
  });

  it("offers the time trial of a week not ready for one, and gives a 3 km one after", () => {
    const week: ScheduledRunDay[] = [
      { dayIndex: 2, templateId: "easy_30_strides", type: "easy" },
      { dayIndex: 4, templateId: "time_trial_5k", type: "intervals" },
      { dayIndex: 0, templateId: "long_10k", type: "long" },
    ];
    const climb = { longestMinutes: 50, otherMinutes: 60 };
    const fit = (ready: boolean, experience = baseline.experience) =>
      fitWeekToRunningBaseline(week, { ...baseline, experience }, climb, null, {
        ready,
      });
    expect(fit(false)[0].templateId).toBe("easy_30_strides");
    expect(fit(false)[1]).toMatchObject({
      type: "easy",
      trainingBasis: { reason: "trial", originalTemplateId: "time_trial_5k" },
    });
    expect(fit(true)[1].templateId).toBe("time_trial_3k");
    // Someone returning stays easy, and is offered no trial.
    for (const run of fit(false, "returning").slice(0, 2)) {
      expect(run.type).toBe("easy");
      expect(run.templateId).not.toContain("strides");
      expect(run.trainingBasis?.reason).not.toBe("trial");
    }
  });

  it("is ready after four weeks, with a run of 40 minutes behind them", () => {
    const start = { ...baseline, longestRunMinutes: 30 };
    const later = localDateString(
      addLocalDays(parseLocalDate(start.confirmedAt), 6 * 7)
    );
    const ready = (weeksIn: number, longestMinutes: number, over = {}) =>
      readyForOneFaster({ ...start, ...over }, later, weeksIn, {
        done: { longestMinutes, lastWeekDone: true },
      });
    expect(ready(4, 40)).toBe(true);
    // A watch stops a little short.
    expect(ready(4, 38)).toBe(true);
    expect(ready(3, 60)).toBe(false);
    // By what was run, where that is known: a run asked for is not one done.
    expect(ready(8, 30)).toBe(false);
    expect(ready(8, 60, { experience: "returning" })).toBe(false);
    // The weeks ahead, as if followed.
    expect(readyForOneFaster(start, later, 6)).toBe(true);
  });

  it("takes the minutes from the easy runs, longest first, before the faster one", () => {
    const week: ScheduledRunDay[] = [
      { dayIndex: 1, templateId: "easy_40", type: "easy" },
      { dayIndex: 2, templateId: "easy_30", type: "easy" },
      { dayIndex: 4, templateId: "tempo_20", type: "tempo" },
      { dayIndex: 0, templateId: "long_6k", type: "long" },
    ];
    const tempo = duration(week[2]);
    const fitted = fitWeekToRunningBaseline(
      week,
      { ...baseline, experience: "regular", weeklyMinutes: 120 },
      { longestMinutes: 60, otherMinutes: tempo + 50 }
    );
    expect(fitted.map((run) => run.templateId)).toEqual([
      "easy_30",
      "easy_20",
      "tempo_20",
      "long_6k",
    ]);
  });

  it("the line under the days says the runs a week holds", () => {
    const line = (minutes: number, longest: number, runDays: number) =>
      runDaysForNowLine({
        runningBaseline: {
          ...baseline,
          weeklyMinutes: minutes,
          longestRunMinutes: longest,
          confirmedAt: "2026-03-08",
        },
        runDays,
        today: START,
        easyPaceSPerKm: 390,
      });
    expect(line(60, 25, 5)).toBe(
      "Your week fits 3 runs for now. A fourth joins as your runs get longer."
    );
    expect(line(60, 25, 3)).toBeNull();
    expect(line(200, 60, 5)).toBeNull();
    // The count is the plan's own first week.
    for (const minutes of [40, 60, 90, 120])
      for (const longest of [20, 30, 40])
        for (const days of [3, 5, 7]) {
          const held = race(minutes, longest, days)[0].length;
          const said = line(minutes, longest, days);
          expect(
            said ? Number(/fits (\d)/.exec(said)![1]) : days,
            `${minutes}/${longest} on ${days}`
          ).toBe(held);
        }
  }, 60_000);
});
