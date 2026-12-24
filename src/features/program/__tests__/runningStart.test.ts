/**
 * R5 and R6 (owner, 1 November 2026): a race plan starts from the person's
 * own running and climbs, and a plan made partway through a week starts with
 * a lead-in. The owner set up a marathon on a Sunday evening, having run
 * 2.85 km that afternoon, and was handed "Due today: Long 12K".
 */
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { planWeekSchedule } from "@/lib/scheduleUtils";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { claimMapFor } from "@/lib/runClaims";
import { isRunDayComplete } from "@/lib/scheduledRunCompletion";
import type { UserProfile } from "@/lib/auth";
import { runningClimb, type RunningBaseline } from "../runningBaseline";
import { baselineFromRecentRunning } from "../runningStartDraft";
import { isWeekDone, recentRunning } from "../layoffDetection";
import { generateRacePlanV2 } from "../runScheduler";
import { plannedRunMinutes } from "../runTimeLimits";
import { buildPlan, type PlanBuilderInput } from "../planBuilder";
import { nextRunWeek, regenerateRacePlan } from "../weekRollover";
import { raceWeeksAhead } from "../raceWeeksAhead";
import type { ScheduledRunDay } from "../programTypes";

const minutesOf = (id: string) =>
  plannedRunMinutes(
    RUN_TEMPLATES.find((t) => t.id === id)!,
    null
  );
const shift = (key: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(key), days));

/** The owner's set-up: Sunday 1 November 2026, the London Marathon on
 *  24 April 2027, six run days and four lift days, every default. */
const SUNDAY = "2026-11-01";
const RACE = "2027-04-24";
const OWNER: RunningBaseline = {
  version: 1,
  experience: "building",
  weeklyMinutes: 25,
  longestRunMinutes: 25,
  confirmedAt: SUNDAY,
  source: "recorded",
};
const ownerPlan = (
  runningBaseline: RunningBaseline | null,
  currentDate = SUNDAY
): ReturnType<typeof generateRacePlanV2> =>
  generateRacePlanV2({
    weekSchedule: planWeekSchedule(4, 6, undefined),
    raceGoal: { distance: "marathon", targetDate: RACE },
    weeklyRunDays: 6,
    currentDate,
    weekStart: localWeekKey(parseLocalDate(currentDate)),
    recentLayoff: "none",
    runningBaseline,
  });

describe("the starting point is where the plan starts, and it climbs (R5, R6)", () => {
  it("climbs a rung a week from the rung at or under the longest run", () => {
    const start = { ...OWNER, confirmedAt: "2026-11-02" }; // a Monday
    const weeks = [0, 1, 2, 3, 4, 5, 6].map(
      (n) => runningClimb(start, shift("2026-11-02", n * 7)).longestMinutes
    );
    // easy 20, easy 30, then the long runs' ladder: 6, 8, 10, 12 and 14 km.
    expect(weeks).toEqual([20, 30, 35, 45, 55, 65, 75]);
    // The rest of the week starts at what was reported beside that run,
    // and climbs ten minutes a week.
    expect(
      [0, 1, 2].map(
        (n) => runningClimb(start, shift("2026-11-02", n * 7)).otherMinutes
      )
    ).toEqual([5, 15, 25]);
  });

  it("holds a rung under in the plan's step-back weeks, and doesn't move on", () => {
    const start = { ...OWNER, confirmedAt: "2026-11-02" };
    const stepBack = (key: string) => key === "2026-11-16";
    const at = (n: number) =>
      runningClimb(start, shift("2026-11-02", n * 7), {
        isStepBack: stepBack,
      }).longestMinutes;
    expect([at(0), at(1), at(2), at(3)]).toEqual([20, 30, 20, 35]);
  });

  it("counts from the Monday after a start given Thursday to Sunday", () => {
    // Given on the Sunday, the week it was given in is a lead-in.
    expect(runningClimb(OWNER, "2026-10-26").longestMinutes).toBe(20);
    expect(runningClimb(OWNER, "2026-11-02").longestMinutes).toBe(20);
    expect(runningClimb(OWNER, "2026-11-09").longestMinutes).toBe(30);
  });

  it("starts the owner's marathon from their own running, never past the race's plan", () => {
    const withStart = ownerPlan(OWNER);
    const without = ownerPlan(null);
    // Not a 14 km long run in the first week: the first long run is a
    // 20-minute run, on the next weekend.
    const firstWeek = withStart.weeks[1];
    expect(firstWeek.find((run) => run.date === "2026-11-08")?.templateId).toBe(
      "easy_20"
    );
    expect(without.weeks[1].some((run) => run.templateId === "long_14k")).toBe(
      true
    );
    // The race's plan stays the upper bound: no run, any day, is longer.
    const curve = new Map(
      without.weeks.flat().map((run) => [run.date, run.templateId])
    );
    for (const run of withStart.weeks.flat())
      expect(minutesOf(run.templateId), run.date).toBeLessThanOrEqual(
        minutesOf(curve.get(run.date)!)
      );
    // The long run climbs a rung a week at most, 15 minutes on the time
    // ladder, and reaches the race plan's peak before the taper.
    const longest = withStart.weeks
      .slice(1, -1)
      .map((week) => Math.max(...week.map((run) => minutesOf(run.templateId))));
    let highest = longest[0];
    for (const minutes of longest) {
      expect(minutes).toBeLessThanOrEqual(highest + 15);
      highest = Math.max(highest, minutes);
    }
    // The race plan's 32 km, by time while no pace is known (C1).
    expect(withStart.weeks.flat().map((run) => run.templateId)).toContain(
      "long_time_180"
    );
  });

  it("keeps a regular runner's tempo while their running builds, and a building runner's to one a week after four easy ones", () => {
    const at = (experience: RunningBaseline["experience"]) =>
      ownerPlan({
        ...OWNER,
        experience,
        weeklyMinutes: 120,
        longestRunMinutes: 50,
      })
        .weeks.flat()
        .filter((run) => run.date! < "2027-03-01");
    const quality = (runs: ScheduledRunDay[]) =>
      runs.filter((run) => run.type === "tempo" || run.type === "intervals");
    expect(quality(at("regular")).length).toBeGreaterThan(0);
    const building = at("building");
    // Easy for the first four weeks, then one faster session a week while
    // the start still holds the week under the plan's (B2).
    expect(quality(building.filter((run) => run.date! < "2026-11-30"))).toEqual(
      []
    );
    const held = quality(building.filter((run) => run.date! < "2027-01-01"));
    expect(held.length).toBeGreaterThan(0);
    expect(new Set(held.map((run) => run.weekKey)).size).toBe(held.length);
  });

  it("a lower report the person confirms caps the plan", () => {
    const higher = ownerPlan({
      ...OWNER,
      weeklyMinutes: 90,
      longestRunMinutes: 45,
    });
    const lower = ownerPlan(OWNER);
    const total = (week: ScheduledRunDay[]) =>
      week.reduce((sum, run) => sum + minutesOf(run.templateId), 0);
    for (let i = 1; i < 6; i++)
      expect(total(lower.weeks[i])).toBeLessThanOrEqual(total(higher.weeks[i]));
  });

  it("no longer turns a week easy four weeks on for want of a review", () => {
    // Given six weeks before a week that holds a tempo, by someone who runs
    // regularly: their running has climbed past the plan by then.
    const regular: RunningBaseline = {
      ...OWNER,
      experience: "regular",
      weeklyMinutes: 200,
      longestRunMinutes: 80,
      confirmedAt: "2026-09-14",
    };
    const plan = ownerPlan(regular);
    // The plan's long runs are by time, with no pace known (C1), and
    // nothing else is changed.
    const changed = plan.weeks.flat().filter((run) => run.trainingBasis);
    expect(changed.length).toBeGreaterThan(1);
    for (const run of changed)
      expect(run.trainingBasis?.reason, run.date).toBe("timed");
    const planned = (weeks: ScheduledRunDay[][]) =>
      weeks.map((week) =>
        week.map((run) => [
          run.date,
          run.type,
          // A run by time holds no blocks at marathon pace.
          (run.trainingBasis?.originalTemplateId ?? run.templateId).replace(
            "_mp",
            ""
          ),
        ])
      );
    expect(planned(plan.weeks)).toEqual(planned(ownerPlan(null).weeks));
  });

  it("fills a starting point from the runs recorded in the last four weeks", () => {
    // One 25-minute run in four weeks: about 25 a week, not 6.
    expect(
      baselineFromRecentRunning(
        {
          count: 1,
          averageWeeklyMinutes: 25.3 / 4,
          longestMinutes: 25.3,
          longestKm: 2.85,
        },
        SUNDAY,
        "building"
      )
    ).toEqual({ ...OWNER, longestRunKm: 2.9 });
    expect(
      baselineFromRecentRunning(
        {
          count: 0,
          averageWeeklyMinutes: 0,
          longestMinutes: 0,
          longestKm: 0,
        },
        SUNDAY,
        "building"
      )
    ).toBeNull();
  });
});

describe("a plan made partway through a week starts with a lead-in (D)", () => {
  it("holds the days left in the owner's week as easy runs, and the first long run is the next weekend's", () => {
    for (const start of [null, OWNER]) {
      const plan = ownerPlan(start);
      expect(plan.leadInWeek).toBe("2026-10-26");
      const leadIn = plan.weeks[0];
      // Sunday, the day it was made, and nothing before it.
      expect(leadIn.map((run) => run.date)).toEqual([SUNDAY]);
      expect(leadIn.every((run) => run.type === "easy")).toBe(true);
      expect(
        plan.weeks[1].some(
          (run) => run.date === "2026-11-08" && run.dayIndex === 0
        )
      ).toBe(true);
    }
  });

  it("doesn't count the lead-in as one of the race's weeks", () => {
    const plan = ownerPlan(null);
    // 25 weeks from Monday 2 November to race week, the runway the editor
    // gives as "25 weeks out", with the lead-in before them.
    expect(plan.totalWeeks).toBe(25);
    expect(plan.weeks).toHaveLength(26);
    expect(plan.weeks[25].some((run) => run.type === "race")).toBe(true);
  });

  it("has no lead-in for a plan made Monday to Wednesday", () => {
    for (const day of ["2026-10-26", "2026-10-27", "2026-10-28"])
      expect(ownerPlan(null, day).leadInWeek, day).toBeNull();
    for (const day of ["2026-10-29", "2026-10-30", "2026-10-31", SUNDAY])
      expect(ownerPlan(null, day).leadInWeek, day).toBe("2026-10-26");
  });

  it("counts a run already done that day for the lead-in's run", () => {
    const leadIn = ownerPlan(OWNER).weeks[0];
    const claims = claimMapFor(
      leadIn,
      [{ id: "afternoon", date: SUNDAY, distance: 2850, duration: 1516 }],
      {},
      SUNDAY
    );
    expect(isRunDayComplete(leadIn[0].id!, claims)).toBe(true);
  });

  const input: PlanBuilderInput = {
    primaryGoal: "general",
    nutritionPhase: "recomp",
    experience: "intermediate",
    liftDays: 4,
    preferredSplit: "full_body",
    runMode: "race_prep",
    weeklyRunDays: 6,
    equipment: "full_gym",
    injuries: [],
    currentDate: SUNDAY,
    raceGoal: { distance: "marathon", targetDate: RACE },
    runningBaseline: OWNER,
  };

  it("saves the lead-in and its week, and the rollover makes the next week the plan's first", () => {
    const made = buildPlan(input);
    const plan = made.programState.runPlan!;
    expect(plan.leadInWeek).toBe("2026-10-26");
    expect(plan.currentWeek).toBe(0);
    expect(plan.totalWeeks).toBe(25);
    const profile = {
      uid: "u",
      ...made.profileUpdates,
    } as unknown as UserProfile;
    const week1 = nextRunWeek(
      made.programState,
      { weekStart: "2026-11-02", date: "2026-11-02" },
      profile,
      "none",
      null
    );
    expect(week1.runPlan?.currentWeek).toBe(0);
    expect(week1.runPlan?.leadInWeek).toBeUndefined();
    expect(week1.runDays?.some((run) => run.date === "2026-11-08")).toBe(true);
    const week2 = nextRunWeek(
      { ...made.programState, ...week1 },
      { weekStart: "2026-11-09", date: "2026-11-09" },
      profile,
      "none",
      null
    );
    expect(week2.runPlan?.currentWeek).toBe(1);
  });

  it("stays a lead-in when the week is built again before it ends", () => {
    const made = buildPlan(input);
    const plan = made.programState.runPlan!;
    const profile = {
      uid: "u",
      ...made.profileUpdates,
    } as unknown as UserProfile;
    const rebuilt = regenerateRacePlan({
      record: null,
      profile,
      raceGoal: input.raceGoal!,
      weekSchedule: made.weekSchedule,
      weeklyRunDays: 6,
      currentDate: SUNDAY,
      weekStart: "2026-10-26",
      recentLayoff: "none",
      recentRuns: null,
      plannedFrom: SUNDAY,
      carry: {
        currentWeek: plan.currentWeek,
        totalWeeks: plan.totalWeeks,
        leadInWeek: plan.leadInWeek,
        blockInputs: plan.blockInputs,
        shortBase: plan.shortBase,
        startedOn: plan.startedOn,
      },
      prior: { runDays: made.programState.runDays ?? [] },
    });
    expect(rebuilt.runDays).toEqual(made.programState.runDays);
    expect(rebuilt.runPlan.leadInWeek).toBe("2026-10-26");
    expect(rebuilt.runPlan.totalWeeks).toBe(25);
  });
});

/* The coordinator's review of the first build: without a benchmark the
   climb's long-run rungs were the templates' minutes (6 km in 35), so the
   owner's step from a 30-minute run onto 6 km was 1.67 times in distance at
   their 8:52 /km; and the climb went by the calendar, so long runs skipped
   still built it (the 90th percentile run 2.81 times the month's longest). */
describe("the climb from what was done, at the runner's own pace", () => {
  const setupInput: PlanBuilderInput = {
    primaryGoal: "general",
    nutritionPhase: "recomp",
    experience: "intermediate",
    liftDays: 4,
    preferredSplit: "full_body",
    runMode: "race_prep",
    weeklyRunDays: 6,
    equipment: "full_gym",
    injuries: [],
    currentDate: SUNDAY,
    raceGoal: { distance: "marathon", targetDate: RACE },
    runningBaseline: OWNER,
  };
  /** The owner's afternoon: 2.85 km in 25:16. */
  const afternoon = { date: SUNDAY, distance: 2850, duration: 1516 };
  const MONDAY = "2026-11-02";
  const weekOf = (
    runs: { date: string; distance: number; duration: number }[],
    currentDate: string,
    benchmark: number | null = null
  ) =>
    generateRacePlanV2({
      weekSchedule: planWeekSchedule(4, 6, undefined),
      raceGoal: { distance: "marathon", targetDate: RACE },
      weeklyRunDays: 6,
      currentDate,
      weekStart: localWeekKey(parseLocalDate(currentDate)),
      recentLayoff: "none",
      runningBaseline: OWNER,
      recentRuns: runs,
      easyPaceSPerKm: benchmark,
      planTotalWeeks: 25,
    }).weeks[0];
  const longest = (week: ScheduledRunDay[]) =>
    Math.max(...week.map((run) => minutesOf(run.templateId)));

  it("finds a week done with two saved runs in it, and the recent longest and pace", () => {
    const runs = [
      afternoon,
      { date: "2026-11-03", distance: 1200, duration: 600 },
      { date: "2026-11-05", distance: 1500, duration: 800, isInvalid: true },
    ];
    expect(isWeekDone(runs, "2026-10-26")).toBe(false);
    expect(isWeekDone(runs, MONDAY)).toBe(false);
    expect(
      isWeekDone(
        [...runs, { date: "2026-11-08", distance: 1, duration: 1 }],
        MONDAY
      )
    ).toBe(false);
    expect(
      isWeekDone(
        [...runs, { date: "2026-11-08", distance: 2400, duration: 1200 }],
        MONDAY
      )
    ).toBe(true);
    const recent = recentRunning(runs, "2026-11-04");
    expect(recent.longestMinutes).toBeCloseTo(25.27, 1);
    expect(recent.paceSPerKm).toBeCloseTo((1516 + 600) / 4.05, 0);
    expect(recent.longestKm).toBeCloseTo(2.85, 2);
    // The week of 28 October ran 10 minutes besides its longest, in two
    // runs, so it was done.
    expect(recent.otherMinutes).toBeCloseTo(10, 5);
    expect(recent.lastWeekDone).toBe(true);
    expect(recentRunning(runs, SUNDAY)).toEqual({
      longestMinutes: null,
      longestKm: null,
      otherMinutes: null,
      paceSPerKm: null,
      lastWeekDone: false,
    });
    expect(
      recentRunning(
        [...runs, { date: "2026-11-08", distance: 2400, duration: 1200 }],
        "2026-11-09"
      ).lastWeekDone
    ).toBe(true);
  });

  it("reads the longest recent run from the 30 days before, and the weeks and pace from four (Eng1 call 15)", () => {
    // A 90-minute run 29 days before the Monday, and a 30-minute run in
    // the week before it.
    const runs = [
      { date: "2026-10-04", distance: 15000, duration: 5400 },
      { date: "2026-10-28", distance: 5000, duration: 1800 },
    ];
    const recent = recentRunning(runs, MONDAY);
    expect(recent.longestMinutes).toBe(90);
    expect(recent.longestKm).toBe(15);
    // The pace and the rest of the week are the four weeks', which hold
    // only the 30-minute run.
    expect(recent.paceSPerKm).toBe(360);
    expect(recent.otherMinutes).toBe(0);
    // A day further back is outside the window.
    expect(
      recentRunning(
        [{ date: "2026-10-02", distance: 15000, duration: 5400 }],
        MONDAY
      )
    ).toMatchObject({ longestMinutes: null, otherMinutes: null });
    // With only the old run: its length, and no pace or week from it.
    expect(recentRunning([runs[0]], MONDAY)).toMatchObject({
      longestMinutes: 90,
      otherMinutes: null,
      paceSPerKm: null,
    });
    // For the week's Sunday long run, the 30 days before the Sunday: the
    // run 29 days before the Monday is 35 days before it, and out.
    expect(
      recentRunning(runs, MONDAY, undefined, "2026-11-08").longestMinutes
    ).toBe(30);
    // A run 24 days before the Monday is 30 days before the Sunday, in.
    expect(
      recentRunning(
        [{ date: "2026-10-09", distance: 15000, duration: 5400 }],
        MONDAY,
        undefined,
        "2026-11-08"
      ).longestMinutes
    ).toBe(90);
  });

  it("builds a Sunday long run on the 30 days before the Sunday, not before its Monday (Eng1 call 15)", () => {
    // A regular runner, four 40-minute runs a week for five weeks, and one
    // 16 km run on a Wednesday 26 days before the Monday: 32 days before
    // the week's Sunday long run, outside the evidence's month.
    const regular: RunningBaseline = {
      version: 1,
      experience: "regular",
      weeklyMinutes: 200,
      longestRunMinutes: 60,
      confirmedAt: "2026-08-02",
      source: "self_reported",
    };
    const easy = Array.from({ length: 5 }, (_, w) =>
      [1, 3, 5, 6].map((d) => ({
        date: shift("2026-09-28", w * 7 + d),
        distance: 7000,
        duration: 2400,
      }))
    ).flat();
    const long = { date: "2026-10-07", distance: 16000, duration: 5760 };
    const week = (runs: typeof easy) =>
      generateRacePlanV2({
        weekSchedule: planWeekSchedule(0, 4, undefined),
        raceGoal: { distance: "marathon", targetDate: RACE },
        weeklyRunDays: 4,
        currentDate: MONDAY,
        weekStart: MONDAY,
        recentLayoff: "none",
        runningBaseline: regular,
        recentRuns: runs,
        easyPaceSPerKm: 343,
        planTotalWeeks: 25,
      }).weeks[0];
    const longOf = (w: ScheduledRunDay[]) =>
      w.find((run) => run.type === "long")?.templateId ??
      w.find((run) => run.trainingBasis?.originalTemplateId)?.templateId;
    // The 16 km is not the runner's longest of the month before Sunday: the
    // week builds on the 40-minute runs, as it does without it.
    expect(longOf(week([...easy, long]))).toBe(longOf(week(easy)));
    // Moved into the 30 days (24 before the Monday), it counts.
    expect(longOf(week([...easy, { ...long, date: "2026-10-09" }]))).not.toBe(
      longOf(week(easy))
    );
  });

  it("climbs by the calendar for a person with no saved runs at all (Eng1 call 13 STATUS)", () => {
    // Eight weeks on from the starting point, with nothing ever saved or
    // imported: the climb is the calendar's, as with no runs read, not
    // held at the starting point.
    const eightWeeksOn = shift(MONDAY, 56);
    const plannedWith = (recentRuns: [] | null) =>
      generateRacePlanV2({
        weekSchedule: planWeekSchedule(4, 6, undefined),
        raceGoal: { distance: "marathon", targetDate: RACE },
        weeklyRunDays: 6,
        currentDate: eightWeeksOn,
        weekStart: eightWeeksOn,
        recentLayoff: "none",
        runningBaseline: OWNER,
        recentRuns,
        planTotalWeeks: 25,
      }).weeks[0];
    const none = plannedWith([]);
    expect(longest(none)).toBe(longest(plannedWith(null)));
    expect(longest(none)).toBeGreaterThan(OWNER.longestRunMinutes);
  });

  it("sizes the long-run rungs at the recent runs' pace, so 6 km waits for a 50-minute run", () => {
    const pace = 1516 / 2.85;
    const at = (n: number, done: boolean) =>
      runningClimb(OWNER, shift(MONDAY, n * 7), {
        easyPaceSPerKm: pace,
        done: { longestMinutes: null, lastWeekDone: done },
      }).longestMinutes;
    // With no benchmark the templates say 6 km is 35 minutes; at their
    // pace it is 53, so 40 and 50 minutes come first.
    expect(
      [0, 1, 2, 3, 4, 5].map(
        (n) =>
          runningClimb(OWNER, shift(MONDAY, n * 7), { easyPaceSPerKm: pace })
            .longestMinutes
      )
    ).toEqual([20, 30, 40, 50, 53, 71].map((m) => expect.closeTo(m, 0)));
    expect(at(0, false)).toBe(20);
  });

  it("holds a missed week, and climbs a rung above the longest run done after a done week", () => {
    const pace = 1516 / 2.85;
    const climb = (
      weeks: number,
      longestMinutes: number | null,
      lastWeekDone: boolean
    ) =>
      runningClimb(OWNER, shift(MONDAY, weeks * 7), {
        easyPaceSPerKm: pace,
        done: { longestMinutes, lastWeekDone },
      }).longestMinutes;
    // Three weeks on, the calendar would give 50 minutes.
    expect(climb(3, 30, true)).toBe(40);
    expect(climb(3, 30, false)).toBe(30);
    // The starting point's own 25 minutes count as done for four weeks...
    expect(climb(3, null, true)).toBe(30);
    // ...and after them nothing done holds it at the start, never under.
    expect(climb(5, null, true)).toBe(20);
    expect(climb(5, null, false)).toBe(20);
    // A long run done well past the climb doesn't hurry it.
    expect(climb(3, 140, true)).toBe(50);
  });

  it("holds the rest of the week at what was run besides the long run, not at the long run's rung", () => {
    // Ten weeks on, long runs skipped and an hour run besides them in a
    // week: the long run is a rung above 30 minutes, the rest of the week a
    // step above the hour, and held at the hour after a missed week.
    const climb = (lastWeekDone: boolean) =>
      runningClimb(OWNER, shift(MONDAY, 10 * 7), {
        easyPaceSPerKm: 1516 / 2.85,
        done: { longestMinutes: 30, otherMinutes: 60, lastWeekDone },
      });
    expect(climb(true)).toEqual({ longestMinutes: 40, otherMinutes: 70 });
    expect(climb(false)).toEqual({ longestMinutes: 30, otherMinutes: 60 });
  });

  it("counts a long run done by its distance, however quickly it was run", () => {
    // At their 8:52 /km the 6 km rung is 53 minutes; 6 km run in 40 has
    // done it, so five weeks on the climb is a rung past it.
    const climb = (done: { longestMinutes: number; longestKm?: number }) =>
      runningClimb(OWNER, shift(MONDAY, 5 * 7), {
        easyPaceSPerKm: 1516 / 2.85,
        done: { ...done, lastWeekDone: true },
      }).longestMinutes;
    expect(climb({ longestMinutes: 40, longestKm: 6 })).toBeCloseTo(71, 0);
    expect(climb({ longestMinutes: 40 })).toBe(50);
  });

  /* Engine audit, 30 November 2026 (item 10): a slow long run's minutes
     did the next distance rung, and after a missed week the long run went
     24 km to 28. The plan with no starting point reads the distance
     (`holdLongRunToDone`), and so does the climb now. */
  it("doesn't count a slow long run as the next distance rung", () => {
    const climb = (done: { longestMinutes: number; longestKm?: number }) =>
      runningClimb(OWNER, shift(MONDAY, 10 * 7), {
        easyPaceSPerKm: 1516 / 2.85,
        done: { ...done, lastWeekDone: true },
      }).longestMinutes;
    // Ten weeks on, the plan's own climb is well past these. 6 km in 75
    // minutes is past the 8 km rung's 71 minutes and still 6 km, so the
    // climb is the 8 km rung, a step past it, not the 10 km one.
    expect(climb({ longestMinutes: 75, longestKm: 6 })).toBeCloseTo(71, 0);
    // A run with no distance is read by its minutes, as before.
    expect(climb({ longestMinutes: 75 })).toBeCloseTo(89, 0);
  });

  it("holds the owner's week after one run, and builds it after two", () => {
    // Monday after the lead-in: one run, last week not done.
    const held = weekOf([afternoon], MONDAY);
    expect(longest(held)).toBe(20);
    // A week later with two runs done in the first week.
    const runs = [
      afternoon,
      { date: "2026-11-03", distance: 1200, duration: 600 },
      { date: "2026-11-08", distance: 2400, duration: 1200 },
    ];
    expect(longest(weekOf(runs, "2026-11-09"))).toBe(30);
    // The same week with the first week missed holds at 25 minutes' rung.
    expect(longest(weekOf([afternoon], "2026-11-09"))).toBe(20);
    // Two weeks done, the longest 30 minutes: next is 40 minutes at their
    // pace, where the templates' minutes would have made it 6 km (53
    // minutes for them).
    const third = weekOf(
      [
        ...runs,
        { date: "2026-11-10", distance: 1200, duration: 600 },
        { date: "2026-11-15", distance: 3400, duration: 1800 },
      ],
      "2026-11-16"
    );
    expect(third.some((run) => run.templateId === "easy_40")).toBe(true);
    expect(third.some((run) => run.type === "long")).toBe(false);
  });

  // A plan on one run day a week (kept from before two were the least) is
  // done with its one run. Held to two, it stayed on its first rung.
  it("climbs a one-run-day plan from its one run a week, run as given", () => {
    const oneDay = (runs: (typeof afternoon)[], currentDate: string) =>
      generateRacePlanV2({
        weekSchedule: planWeekSchedule(3, 1, undefined),
        raceGoal: { distance: "half", targetDate: RACE },
        weeklyRunDays: 1,
        currentDate,
        weekStart: localWeekKey(parseLocalDate(currentDate)),
        recentLayoff: "none",
        runningBaseline: OWNER,
        recentRuns: runs,
        planTotalWeeks: 25,
      }).weeks[0];
    expect(longest(oneDay([afternoon], MONDAY))).toBe(20);
    // The week's one run, its 20 minutes as given.
    const given = { date: "2026-11-07", distance: 2400, duration: 1200 };
    expect(isWeekDone([given], MONDAY, 1)).toBe(true);
    expect(isWeekDone([given], MONDAY)).toBe(false);
    expect(longest(oneDay([afternoon, given], "2026-11-09"))).toBe(30);
  });

  it("holds the rollover's week when the week before was missed", () => {
    const made = buildPlan({ ...setupInput, recentRuns: [afternoon] });
    const profile = {
      uid: "u",
      ...made.profileUpdates,
    } as unknown as UserProfile;
    const week1 = nextRunWeek(
      made.programState,
      { weekStart: MONDAY, date: MONDAY },
      profile,
      "none",
      [afternoon]
    );
    const into = (runs: (typeof afternoon)[] | null) =>
      nextRunWeek(
        { ...made.programState, ...week1 },
        { weekStart: "2026-11-09", date: "2026-11-09" },
        profile,
        "none",
        runs
      ).runDays ?? [];
    // Nothing run in the first week: the long run holds at 20 minutes.
    expect(longest(into([afternoon]))).toBe(20);
    // As if followed (no runs known), the calendar's 30.
    expect(longest(into(null))).toBe(30);
  });

  it("outlines the weeks ahead at the runs' pace, as if followed", () => {
    const made = buildPlan({ ...setupInput, recentRuns: [afternoon] });
    const profile = {
      uid: "u",
      ...made.profileUpdates,
    } as unknown as UserProfile;
    const outline = (recentRuns: (typeof afternoon)[] | null) =>
      raceWeeksAhead({
        profile,
        programState: made.programState,
        recentLayoff: "none",
        recentRuns,
        today: SUNDAY,
      })
        .slice(0, 8)
        .map((week) => week.holds.long?.templateId ?? null);
    // Each week a rung up from their 25 minutes, at their 8:52 /km, so
    // 6 km comes after 50 minutes; the weeks ahead aren't held for runs
    // not yet run. The marathon is 25 weeks out: five weeks of rolling base
    // before its 20-week block, whose step-backs run on the block's cycle
    // (Run24 (3)), so the first is the fifth week.
    expect(outline([afternoon])).toEqual([
      "easy_20",
      "easy_30",
      "easy_40",
      "easy_50",
      "easy_40",
      "long_6k",
      "long_8k",
      "long_10k",
    ]);
    // Without the runs, the same weeks: the plan keeps the pace it was made
    // at (Run24 (2), `RaceBlockInputs`), where a failed read put the
    // templates' minutes back and 6 km in the third week.
    expect(outline(null)).toEqual(outline([afternoon]));
    // A 25-week plan and two outlines of it: 1.6 s on a laptop, and past
    // the 5 s default on a busy CI runner (Auckland, 30 November 2026).
  }, 30_000);

  it("keeps a benchmark's pace: the recent runs' pace sizes nothing for a benchmarked runner", () => {
    // Runs at 4:00 /km, a benchmark at 8:00: the climb's 6 km is 48
    // minutes, after 10, 20, 30 and 40.
    // The latest is last week's: three weeks after it the plan would climb
    // back from a break instead (A1).
    const fast = [
      { date: shift(MONDAY, 3 * 7 - 5), distance: 7500, duration: 1800 },
      { date: shift(MONDAY, 3 * 7 - 3), distance: 7500, duration: 1800 },
    ];
    const pace = 480;
    const sized = runningClimb(OWNER, shift(MONDAY, 3 * 7), {
      easyPaceSPerKm: pace,
    }).longestMinutes;
    const plan = generateRacePlanV2({
      weekSchedule: planWeekSchedule(4, 6, undefined),
      raceGoal: { distance: "marathon", targetDate: RACE },
      weeklyRunDays: 6,
      currentDate: shift(MONDAY, 3 * 7),
      weekStart: shift(MONDAY, 3 * 7),
      recentLayoff: "none",
      runningBaseline: OWNER,
      easyPaceSPerKm: pace,
      planTotalWeeks: 25,
    });
    const withRuns = generateRacePlanV2({
      weekSchedule: planWeekSchedule(4, 6, undefined),
      raceGoal: { distance: "marathon", targetDate: RACE },
      weeklyRunDays: 6,
      currentDate: shift(MONDAY, 3 * 7),
      weekStart: shift(MONDAY, 3 * 7),
      recentLayoff: "none",
      runningBaseline: OWNER,
      easyPaceSPerKm: pace,
      planTotalWeeks: 25,
      recentRuns: fast,
    });
    // The weeks ahead, which go by the calendar, run the same either way.
    // (The plan's own record of the long run it climbs to, under the fit,
    // follows this week's runs, as Run23's climb does.)
    const runs = (p: typeof plan) =>
      p.weeks
        .slice(1)
        .map((week) => week.map((r) => `${r.date} ${r.templateId}`));
    expect(runs(withRuns)).toEqual(runs(plan));
    expect(sized).toBe(48);
  });
});
