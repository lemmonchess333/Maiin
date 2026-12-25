/**
 * B8 — what each tuning choice does to a plan. Harder changed no week for a
 * regular runner on five days or more, and Bigger none of a marathon's; both
 * were offered. A choice is now a step in the plan or it is off, and says why.
 */
import { describe, expect, it } from "vitest";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { raceTuningEffect } from "@/lib/raceGoalPlanner";
import type { DayType, ScheduleDay } from "@/lib/scheduleUtils";
import { isTimeTrialTemplateId } from "@/lib/workoutTemplates";
import { ROLLING_GOALS, type RollingGoal } from "../rollingPlan";
import { rollingTuningEffect } from "../rollingWeek";
import type { RunningBaseline } from "../runningBaseline";
import {
  generateRacePlanV2,
  generateRollingPlan,
  type RunDifficultyPreset,
  type RunTuning,
  type RunVolumePreset,
} from "../runScheduler";
import { fasterRunsAWeek, weeksChanged } from "../tuningEffect";

/** A Monday. */
const START = "2026-03-09";
const RUN_DAYS: Record<number, number[]> = {
  2: [0, 3],
  3: [0, 2, 4],
  4: [0, 2, 4, 6],
  5: [0, 2, 3, 5, 6],
  6: [0, 1, 2, 3, 5, 6],
  7: [0, 1, 2, 3, 4, 5, 6],
};
type Distance = "5k" | "10k" | "half" | "marathon";
interface Runner {
  days: number;
  minutes: number;
  experience?: RunningBaseline["experience"];
  weeks?: number;
  /** No confirmed pace. */
  noPace?: boolean;
}
const at = (
  volume: RunVolumePreset,
  difficulty: RunDifficultyPreset
): RunTuning => ({ volume, difficulty });
const schedule = (days: number): ScheduleDay[] =>
  Array.from({ length: 7 }, (_, day) => ({
    day,
    type: (RUN_DAYS[days].includes(day) ? "run" : "rest") as DayType,
  }));
const baseline = (runner: Runner): RunningBaseline => ({
  version: 1,
  experience: runner.experience ?? "regular",
  weeklyMinutes: runner.minutes,
  longestRunMinutes: Math.max(
    30,
    Math.round((runner.minutes / Math.min(runner.days, 5)) * 1.4)
  ),
  confirmedAt: "2026-03-08",
  source: "self_reported",
});
/** The race's Sunday, `weeks` weeks on. */
const raceDay = (weeks: number) =>
  localDateString(addLocalDays(parseLocalDate(START), weeks * 7 - 1));

const race = (distance: Distance, runner: Runner, tuning: RunTuning) =>
  generateRacePlanV2({
    recentLayoff: "none",
    weekSchedule: schedule(runner.days),
    weeklyRunDays: runner.days,
    raceGoal: { distance, targetDate: raceDay(runner.weeks ?? 16) },
    currentDate: START,
    weekStart: START,
    easyPaceSPerKm: runner.noPace ? null : 345,
    runningBaseline: baseline(runner),
    tuning,
  }).weeks.slice(0, -1);
const raceEffect = (
  distance: Distance,
  runner: Runner,
  tuning = at("standard", "standard")
) =>
  raceTuningEffect({
    distance,
    targetDate: raceDay(runner.weeks ?? 16),
    currentDate: START,
    liftDays: 0,
    weeklyRunDays: runner.days,
    weekSchedule: schedule(runner.days),
    easyPaceSPerKm: runner.noPace ? null : 345,
    runningBaseline: baseline(runner),
    tuning,
  })!;
const rollingEffect = (goal: RollingGoal, runner: Runner) =>
  rollingTuningEffect({
    runner: {
      tuning: at("standard", "standard"),
      easyPaceSPerKm: 345,
      runningBaseline: baseline(runner),
      runTimeLimits: null,
      newRunnerUntil: null,
    },
    goal,
    planWeek: 0,
    weekSchedule: schedule(runner.days),
    weeklyRunDays: runner.days,
    today: START,
    recentLayoff: "none",
    recentRuns: null,
    distance: (km) => `${km} km`,
  });

const hard = (week: { type: string }[]) =>
  week.filter((run) => run.type === "tempo" || run.type === "intervals").length;

const RACES: Distance[] = ["5k", "10k", "half", "marathon"];
const sweep = (
  check: (distance: Distance, runner: Runner, name: string) => void
) => {
  for (const distance of RACES)
    for (const days of [3, 4, 5, 7])
      for (const minutes of [100, 250, 500])
        check(
          distance,
          { days, minutes },
          `${distance}, ${days} days, ${minutes} min`
        );
};

describe("a race plan's choices (B8)", () => {
  it("each one offered changes a week of the plan, and each that changes none is off", () => {
    sweep((distance, runner, name) => {
      const effect = raceEffect(distance, runner);
      const plain = race(distance, runner, at("standard", "standard"));
      for (const volume of ["lighter", "bigger"] as const)
        expect(
          weeksChanged(race(distance, runner, at(volume, "standard")), plain) >
            0,
          `${name}, ${volume}`
        ).toBe(effect.volume[volume].off === null);
      for (const difficulty of ["gentler", "harder"] as const)
        if (effect.difficulty[difficulty].off === null)
          expect(
            weeksChanged(
              race(distance, runner, at("standard", difficulty)),
              plain
            ),
            `${name}, ${difficulty}`
          ).toBeGreaterThan(0);
      expect(effect.volume.standard.off).toBeNull();
      expect(effect.difficulty.standard.off).toBeNull();
    });
  }, 60_000);

  it("Gentler never goes two weeks without a faster run that Standard has, and holds no time trial", () => {
    sweep((distance, runner, name) => {
      const plain = race(distance, runner, at("standard", "standard"));
      const gentler = race(distance, runner, at("standard", "gentler"));
      gentler.forEach((week, i) => {
        if (i > 0 && hard(plain[i]) > 0 && hard(plain[i - 1]) > 0)
          expect(
            hard(week) + hard(gentler[i - 1]),
            `${name}, weeks ${i} and ${i + 1}`
          ).toBeGreaterThan(0);
        expect(week.some((r) => isTimeTrialTemplateId(r.templateId))).toBe(
          false
        );
        // Never more than Standard holds, but for the light session that
        // stands in for a trial it takes.
        expect(hard(week)).toBeLessThanOrEqual(Math.max(1, hard(plain[i])));
      });
    });
  }, 60_000);

  it("Harder never holds fewer faster runs than Standard", () => {
    sweep((distance, runner, name) => {
      const count = (difficulty: RunDifficultyPreset) =>
        race(distance, runner, at("standard", difficulty)).reduce(
          (sum, week) => sum + hard(week),
          0
        );
      expect(count("harder"), name).toBeGreaterThanOrEqual(count("standard"));
    });
  }, 60_000);

  it("is one, two and two larger faster runs a week for a regular runner on five days", () => {
    const runner = { days: 5, minutes: 350 };
    const effect = raceEffect("half", runner);
    expect(effect.difficulty).toEqual({
      gentler: { holds: "1 faster run a week, no time trial.", off: null },
      standard: { holds: "2 faster runs a week.", off: null },
      harder: { holds: "2 faster runs a week, longer in 3 weeks.", off: null },
    });
    // Two days between the session and the long run after it (Sunday).
    for (const week of race("half", runner, at("standard", "gentler")))
      for (const run of week)
        if (run.type === "tempo" || run.type === "intervals")
          expect([2, 3, 4]).toContain(run.dayIndex);
  });

  it("is one every other week, one, and two on four days", () => {
    const effect = raceEffect("half", { days: 4, minutes: 250 });
    expect(effect.difficulty.gentler.holds).toBe(
      "1 faster run every other week, no time trial."
    );
    expect(effect.difficulty.standard.holds).toBe("1 faster run a week.");
    expect(effect.difficulty.harder).toEqual({
      holds: "2 faster runs a week.",
      off: null,
    });
  });

  it("says why a choice is off", () => {
    expect(
      raceEffect("half", { days: 3, minutes: 200 }).difficulty.harder.off
    ).toBe(
      "Three run days have room for one faster run. Four have room for two."
    );
    // Small runs: the plan's own two are the size the week has room for.
    expect(
      raceEffect("10k", { days: 7, minutes: 200 }).difficulty.harder.off
    ).toBe("Your plan already holds two hard sessions a week.");
    expect(
      raceEffect("marathon", { days: 5, minutes: 465 }).volume.bigger.off
    ).toBe("Your long run is already at its longest.");
    expect(
      raceEffect("marathon", { days: 5, minutes: 350, weeks: 9 }).difficulty
        .harder.off
    ).toBe("This close to the race, the plan holds faster running down.");
  });

  it("weighs each knob with the other where the person has it", () => {
    const runner = { days: 5, minutes: 350 };
    const effect = raceEffect("10k", runner, at("bigger", "gentler"));
    expect(effect.volume.bigger.holds).toMatch(/^Longest run \d+ km\.$/);
    expect(effect.difficulty.gentler.holds).toBe(
      "1 faster run a week, no time trial."
    );
    expect(
      weeksChanged(
        race("10k", runner, at("bigger", "gentler")),
        race("10k", runner, at("bigger", "standard"))
      )
    ).toBeGreaterThan(0);
  });

  it("offers a runner with no paces the trial on the day when they choose Gentler", () => {
    const [, second] = race(
      "half",
      { days: 4, minutes: 250, noPace: true },
      at("standard", "gentler")
    );
    const offers = second.filter(
      (run) => run.trainingBasis?.reason === "trialOffer"
    );
    expect(offers).toHaveLength(1);
    expect(offers[0].type).toBe("easy");
    expect(offers[0].trainingBasis?.originalTemplateId).toBe("time_trial_3k");
  });

  it("is null with no race date to plan to", () => {
    expect(
      raceTuningEffect({
        distance: "10k",
        targetDate: "",
        currentDate: START,
        liftDays: 0,
        weeklyRunDays: 3,
      })
    ).toBeNull();
  });
});

describe("a plan with no race date (B8)", () => {
  it("has Harder off, and Gentler at a session every other week", () => {
    for (const goal of ROLLING_GOALS) {
      const effect = rollingEffect(goal, { days: 4, minutes: 200 });
      expect(effect.difficulty.harder.off, goal).toBe(
        "With no race date, a week holds one faster run at most."
      );
      expect(effect.difficulty.gentler.off, goal).toBeNull();
      expect(effect.difficulty.gentler.holds, goal).toMatch(
        /^1 faster run every other week/
      );
    }
  });

  it("says why Bigger is off on a held Keep fit", () => {
    expect(
      rollingEffect("keep_fit", { days: 4, minutes: 200 }).volume.bigger.off
    ).toBe("Keep fit holds your long run near the one you started from.");
  });

  /* A new runner whose faster runs wait for longer ones read "No faster
     runs.", and could not keep Gentler for when they come. */
  it("says the plan is easy for now while its faster runs wait", () => {
    const { difficulty } = rollingTuningEffect({
      runner: {
        tuning: at("standard", "standard"),
        easyPaceSPerKm: 420,
        runningBaseline: baseline({
          days: 3,
          minutes: 90,
          experience: "building",
        }),
        runTimeLimits: null,
        newRunnerUntil: "2026-02-02",
      },
      goal: "keep_fit",
      planWeek: 8,
      weekSchedule: schedule(3),
      weeklyRunDays: 3,
      today: START,
      recentLayoff: "none",
      recentRuns: [{ date: "2026-03-06", duration: 1800, distance: 4300 }],
      distance: (km) => `${km} km`,
    });
    expect(difficulty.standard).toEqual({
      holds: "Easy running for now.",
      off: null,
    });
    expect(difficulty.gentler.off).toBeNull();
    expect(difficulty.harder.off).toBe("Your plan is easy running for now.");
  });

  it("holds no all-out trial under Gentler", () => {
    for (const goal of ROLLING_GOALS) {
      const weeks = generateRollingPlan({
        goal,
        planWeek: 0,
        weeks: 24,
        weekSchedule: schedule(4),
        weeklyRunDays: 4,
        currentDate: START,
        weekStart: START,
        recentLayoff: "none",
        runningBaseline: baseline({ days: 4, minutes: 200 }),
        tuning: at("standard", "gentler"),
      });
      expect(
        weeks.flat().some((run) => isTimeTrialTemplateId(run.templateId)),
        goal
      ).toBe(false);
      expect(fasterRunsAWeek(weeks), goal).toBe("everyOther");
    }
  });
});
