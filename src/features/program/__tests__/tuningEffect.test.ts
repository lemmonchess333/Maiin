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
import type { ScheduledRunDay } from "../programTypes";
import { fasterRunsAWeek, tuningEffectOf, weeksChanged } from "../tuningEffect";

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
const rollingEffect = (
  goal: RollingGoal,
  runner: Runner,
  longestRunMinutes?: number
) =>
  rollingTuningEffect({
    runner: {
      tuning: at("standard", "standard"),
      easyPaceSPerKm: runner.noPace ? null : 345,
      runningBaseline: {
        ...baseline(runner),
        ...(longestRunMinutes && { longestRunMinutes }),
      },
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

/* Setup said "Your longest run will be 1 h 45 min" and Train "Long 1 h 45";
   Settings said "Longest run 18 km" of the same plan. */
describe("the longest run of a plan with no pace known (C1)", () => {
  const holds = (effect: ReturnType<typeof raceEffect>) => {
    const { lighter, standard, bigger } = effect.volume;
    return [lighter.holds, standard.holds, bigger.holds];
  };

  it("is in minutes, as setup says it, and each choice has its own", () => {
    const runner = { days: 4, minutes: 200, noPace: true };
    expect(holds(raceEffect("half", runner))).toEqual([
      "Longest run 1 h 15 min.",
      "Longest run 1 h 45 min.",
      "Longest run 2 h 15 min.",
    ]);
    for (const distance of RACES)
      for (const line of holds(raceEffect(distance, runner)))
        expect(line, distance).not.toMatch(/ km/);
    // With a pace the same runs have a distance.
    for (const line of holds(raceEffect("half", { ...runner, noPace: false })))
      expect(line).toMatch(/^Longest run \d+ km\.$/);
  });

  it("is in minutes in a plan with no race date", () => {
    const runner = { days: 4, minutes: 150, noPace: true };
    expect(rollingEffect("keep_fit", runner, 45).volume.standard.holds).toBe(
      "Longest run 45 min."
    );
    expect(holds(rollingEffect("build_10k", runner, 45))).toEqual([
      "Longest run 45 min.",
      "Longest run 1 h.",
      "Longest run 1 h 15 min.",
    ]);
  });

  it("says where a choice that reaches the same run differs", () => {
    const week = (templateId: string, weekKey: string): ScheduledRunDay[] => [
      { id: weekKey, weekKey, dayIndex: 0, templateId, type: "long" },
    ];
    const effect = tuningEffectOf({
      tuning: at("standard", "standard"),
      weeksAt: ({ volume }) => [
        week("long_10k", START),
        week(volume === "lighter" ? "long_10k" : "long_12k", "2026-03-16"),
        week("long_15k", "2026-03-23"),
      ],
      hasRaceDate: true,
      shortRunway: false,
      runDays: 3,
      distance: (km) => `${km} km`,
    });
    expect(effect.volume.standard.holds).toBe("Longest run 15 km.");
    expect(effect.volume.lighter).toEqual({
      holds: "Longest run 15 km, shorter in 1 week.",
      off: null,
    });
  });
});

describe("faster runs that start some weeks in (B2)", () => {
  /** Weeks from `START`, each with this many tempos beside an easy run. */
  const weeks = (...tempos: number[]): ScheduledRunDay[][] =>
    tempos.map((held, i) => {
      const weekKey = localDateString(
        addLocalDays(parseLocalDate(START), i * 7)
      );
      return ["easy_30", ...Array<string>(held).fill("tempo_20")].map(
        (templateId, day) => ({
          id: `${weekKey}-${day}`,
          weekKey,
          dayIndex: day,
          templateId,
          type: day === 0 ? "easy" : "tempo",
        })
      );
    });
  const reads = (...tempos: number[]) =>
    tuningEffectOf({
      tuning: at("standard", "standard"),
      weeksAt: () => weeks(...tempos),
      hasRaceDate: true,
      shortRunway: false,
      runDays: 5,
      distance: (km) => `${km} km`,
    }).difficulty.standard.holds;

  /* One a week from week five, a lighter week and a taper week without one:
     Settings said "every other week". */
  it("counts them from the week they start, and says which", () => {
    expect(reads(0, 0, 0, 0, 1, 1, 1, 0, 1, 1, 0)).toBe(
      "1 faster run a week from 6\u00a0Apr."
    );
    expect(reads(0, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0)).toBe(
      "1 faster run every other week from 30\u00a0Mar."
    );
    expect(reads(0, 0, 0, 1, 1, 2, 2, 2, 1)).toBe(
      "2 faster runs a week from 30\u00a0Mar."
    );
  });

  it("says no start for one in the first weeks, and no rate for the last few", () => {
    expect(reads(0, 1, 1, 1, 1, 1, 1)).toBe("1 faster run a week.");
    expect(reads(1, 0, 1, 0, 1, 0, 1)).toBe("1 faster run every other week.");
    expect(reads(0, 0, 0, 0, 0, 0, 1, 1)).toBe(
      "2 faster runs in the next 8 weeks."
    );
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
