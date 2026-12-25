/**
 * B4: a runner already running what a full plan would have reached keeps its
 * faster runs when their race is under the plan's minimum weeks. A week
 * short took a marathon plan from 17 faster sessions to 3 whoever ran it.
 * Everyone else keeps the short plan as it was.
 */
import { describe, expect, it } from "vitest";
import { getRaceGoalPlannerState } from "@/lib/raceGoalPlanner";
import { plannedRepeatPace } from "@/lib/intervalRest";
import { intervalPaceFromEasyPace } from "@/lib/runPaces";
import { generateSchedule } from "@/lib/scheduleUtils";
import { BASE_LIGHT_TEMPLATE_IDS, RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { DatedRun } from "../layoffDetection";
import type { RunningBaseline } from "../runningBaseline";
import { generateRacePlanV2, type RacePlanV2Input } from "../runScheduler";
import { ranFasterSessionLately, readyForShortRunway } from "../sessionDose";

/** A Monday. */
const START = "2026-03-09";
const day = (n: number, from = START) =>
  localDateString(addLocalDays(parseLocalDate(from), n));
const EASY = 300;
type Distance = RacePlanV2Input["raceGoal"]["distance"];

/** Four weeks before `before` of seven hours on six days, two hours the
 *  longest, with the kind of run on a Tuesday the test asks for. */
function month(
  tuesday: string,
  { weekly = 420, longest = 120, before = START } = {}
): DatedRun[] {
  const run = (date: string, minutes: number, activityType: string) => ({
    date,
    duration: minutes * 60,
    distance: ((minutes * 60) / EASY) * 1000,
    activityType,
  });
  return [1, 2, 3, 4]
    .flatMap((w) => [
      run(day(-7 * w + 6, before), longest, "long"),
      ...[0, 1, 2, 3, 4].map((d) =>
        run(
          day(-7 * w + d, before),
          (weekly - longest) / 5,
          d === 1 ? tuesday : "easy"
        )
      ),
    ])
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 20);
}

const FIT: RunningBaseline = {
  version: 1,
  experience: "regular",
  weeklyMinutes: 420,
  longestRunMinutes: 120,
  confirmedAt: day(-1),
  source: "self_reported",
};

const plan = (
  distance: Distance,
  weeks: number,
  more: Partial<RacePlanV2Input> = {}
) =>
  generateRacePlanV2({
    recentLayoff: "none",
    weekSchedule: generateSchedule(0, 6),
    weeklyRunDays: 6,
    raceGoal: { distance, targetDate: day(weeks * 7 - 1) },
    currentDate: START,
    weekStart: START,
    easyPaceSPerKm: EASY,
    runningBaseline: FIT,
    recentRuns: month("tempo"),
    ...more,
  });

/** The minutes at tempo, at repeats and at race pace in a plan. */
function fasterMinutes(weeks: ReturnType<typeof plan>["weeks"]): number {
  let seconds = 0;
  for (const run of weeks.flat()) {
    const template = RUN_TEMPLATES.find((t) => t.id === run.templateId)!;
    if ((BASE_LIGHT_TEMPLATE_IDS as readonly string[]).includes(template.id))
      continue;
    const { tempo, progression, intervals, racePaceBlocks } = template.config;
    seconds += tempo?.workSecs.reduce((a, b) => a + b, 0) ?? 0;
    seconds += progression?.finishSec ?? 0;
    if (racePaceBlocks)
      seconds += racePaceBlocks.reps * racePaceBlocks.blockKm * (EASY - 35);
    if (intervals) {
      const pace = plannedRepeatPace(template, intervalPaceFromEasyPace(EASY));
      seconds +=
        intervals.reps *
        (intervals.workDuration ??
          ((intervals.workDistance ?? 0) / 1000) * (pace ?? 0));
    }
  }
  return Math.round(seconds / 60);
}

describe("a short run-up for a runner already there (B4)", () => {
  it.each([
    ["marathon", 11, 280, 70],
    ["marathon", 8, 185, 25],
    ["half", 7, 140, 25],
    ["10k", 5, 95, 25],
  ] as const)(
    "%s in %i weeks keeps its faster running",
    (distance, weeks, atLeast, shortPlan) => {
      const ready = plan(distance, weeks);
      expect(ready.compressed).toBe(true);
      expect(ready.blockInputs?.readyShort).toBe(true);
      expect(fasterMinutes(ready.weeks)).toBeGreaterThanOrEqual(atLeast);
      // The short plan, for the same runner without a faster session.
      const held = plan(distance, weeks, { recentRuns: month("easy") });
      expect(held.blockInputs?.readyShort).toBeUndefined();
      expect(fasterMinutes(held.weeks)).toBeLessThanOrEqual(shortPlan);
    }
  );

  it("peaks no higher than the full-length plan of the same runner", () => {
    const peak = (weeks: number) =>
      Math.max(
        ...plan("marathon", weeks).weeks.map((week) =>
          week.reduce(
            (sum, run) =>
              sum +
              RUN_TEMPLATES.find((t) => t.id === run.templateId)!
                .estimatedDuration *
                (run.type === "race" ? 0 : 1),
            0
          )
        )
      );
    const full = peak(12);
    for (const weeks of [11, 10, 9, 8, 7, 6])
      expect(peak(weeks), `${weeks} weeks`).toBeLessThanOrEqual(full * 1.05);
  });

  it("leaves every other runner's short plan as it was", () => {
    const templates = (out: ReturnType<typeof plan>) =>
      out.weeks.map((week) => week.map((r) => `${r.dayIndex}:${r.templateId}`));
    const base: RunningBaseline = {
      ...FIT,
      weeklyMinutes: 180,
      longestRunMinutes: 60,
    };
    const light = { weekly: 180, longest: 60 };
    for (const [who, more] of [
      ["no base behind them", { runningBaseline: base }],
      [
        "building a routine",
        { runningBaseline: { ...FIT, experience: "building" } },
      ],
      [
        "back from a break",
        { runningBaseline: { ...FIT, experience: "returning" } },
      ],
      ["with no starting point", { runningBaseline: null }],
    ] as const) {
      const at = (tuesday: string) =>
        plan("marathon", 10, {
          ...more,
          recentRuns: month(
            tuesday,
            who === "no base behind them" ? light : undefined
          ),
        } as Partial<RacePlanV2Input>);
      const withSession = at("tempo");
      expect(withSession.blockInputs?.readyShort, who).toBeUndefined();
      expect(templates(withSession), who).toEqual(templates(at("easy")));
    }
  });

  it("is never read below the taper-safe floor, nor in a full-length plan", () => {
    expect(plan("marathon", 3).blockInputs?.readyShort).toBeUndefined();
    expect(plan("marathon", 12).blockInputs?.readyShort).toBeUndefined();
  });

  it("is kept when a week is skipped, and asked only in the first four weeks", () => {
    const made = plan("marathon", 11);
    const rebuilt = (
      week: number,
      blockInputs: typeof made.blockInputs,
      recentRuns: DatedRun[]
    ) =>
      plan("marathon", 11, {
        currentDate: day(week * 7),
        weekStart: day(week * 7),
        planTotalWeeks: 11,
        shortBase: made.shortBase,
        blockInputs,
        recentRuns,
      });
    // Nothing in the last week, and no session in the month.
    const quiet = month("easy", { before: day(-7, day(35)) });
    expect(rebuilt(5, made.blockInputs, quiet).blockInputs?.readyShort).toBe(
      true
    );
    // Setup read no runs: the first session run in the plan's opening weeks
    // shows it, and one run later does not change the plan.
    const { readyShort: _, ...unasked } = made.blockInputs!;
    const big = { weekly: 460, longest: 150 };
    expect(
      rebuilt(3, unasked, month("tempo", { ...big, before: day(21) }))
        .blockInputs?.readyShort
    ).toBe(true);
    expect(
      rebuilt(5, unasked, month("tempo", { ...big, before: day(35) }))
        .blockInputs?.readyShort
    ).toBeUndefined();
  });

  it("asks for all three: regular running, the full plan's level, a faster session", () => {
    const at = {
      experience: "regular",
      ranFasterSession: true,
      now: { longestMinutes: 100, weeklyMinutes: 300 },
      planHolds: () => ({ longestMinutes: 100, weeklyMinutes: 300 }),
    };
    expect(readyForShortRunway(at)).toBe(true);
    expect(readyForShortRunway({ ...at, experience: "building" })).toBe(false);
    expect(readyForShortRunway({ ...at, ranFasterSession: false })).toBe(false);
    expect(
      readyForShortRunway({
        ...at,
        now: { longestMinutes: 80, weeklyMinutes: 300 },
      })
    ).toBe(false);
    expect(
      readyForShortRunway({
        ...at,
        now: { longestMinutes: 100, weeklyMinutes: 200 },
      })
    ).toBe(false);
  });

  it("reads a faster session from the run's type or its plan's session, in four weeks", () => {
    const run = (ago: number, more: Partial<DatedRun>): DatedRun[] => [
      { date: day(-ago), duration: 2400, distance: 8000, ...more },
    ];
    const ran = (runs: DatedRun[]) => ranFasterSessionLately(runs, START);
    for (const activityType of ["tempo", "intervals"])
      expect(ran(run(3, { activityType })), activityType).toBe(true);
    // A race is what someone recovers from, not a sign they are ready.
    expect(ran(run(3, { activityType: "race" }))).toBe(false);
    expect(ran(run(3, { templateId: "time_trial_5k" }))).toBe(true);
    expect(ran(run(27, { activityType: "tempo" }))).toBe(true);
    expect(ran(run(28, { activityType: "tempo" }))).toBe(false);
    expect(ran(run(3, { activityType: "easy" }))).toBe(false);
    // A base week's fartlek is by feel, not a faster session.
    expect(
      ran(run(3, { activityType: "intervals", templateId: "fartlek_30" }))
    ).toBe(false);
  });
});

describe("what setup says to them (B4)", () => {
  const state = (tuesday: string) =>
    getRaceGoalPlannerState({
      distance: "marathon",
      targetDate: day(76),
      currentDate: START,
      liftDays: 0,
      weeklyRunDays: 6,
      easyPaceSPerKm: EASY,
      runningBaseline: FIT,
      recentLayoff: "none",
      recentRuns: month(tuesday),
    });
  it("says the plan keeps its faster runs, and why", () => {
    const ready = state("tempo");
    expect(ready.statusTitle).toBe("Short runway");
    expect(ready.statusDescription).toContain(
      "11 weeks is short, and your running is already where a full marathon plan would be by now. The plan keeps its faster runs."
    );
    expect(ready.ctaLabel).toBe("Save race plan");
  });
  it("says the plan has fewer to anyone else", () => {
    const held = state("easy");
    expect(held.statusDescription).toContain(
      "Fewer quality sessions than a full plan."
    );
    expect(held.ctaLabel).toBe("Save compressed plan");
  });
});
