/**
 * C1 (training build list): a plan's first long run is no longer than the
 * longest run the person gave. With no pace known, minutes became
 * kilometres at the template's 5:30 /km, so a runner at 8:22 /km whose
 * longest run was 90 minutes was handed 16 km, 133 minutes of running.
 */
import { describe, expect, it } from "vitest";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import {
  benchmarkFromRaceTime,
  planningEasyPaceSPerKm,
  type RunFitnessInput,
} from "@/lib/runPaces";
import { isTimedLongRun } from "@/lib/returnRunWhy";
import { longRunPaceSPerKm, statedPaceSPerKm } from "@/lib/sizingPace";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  isRunningBaseline,
  longestRunKmIsOff,
  runningClimb,
  type RunningBaseline,
} from "../runningBaseline";
import type { ScheduledRunDay } from "../programTypes";
import { raceLongRunReach, raceWeeksAhead, weekHolds } from "../raceWeeksAhead";
import { rollingWeeksAhead } from "../rollingWeeksAhead";
import { raceOutOfReach } from "../runPlanTiming";
import { nextRunWeek } from "../weekRollover";

const MONDAY = "2026-11-02";
const shift = (key: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(key), days));

const DRAFT: OnboardingDraft = {
  step: 7,
  primaryGoal: "general",
  daysPerWeek: 0,
  equipment: "full_gym",
  runFrequency: "regular",
  runMode: "race_prep",
  weeklyRunDays: 4,
  raceDistance: "half",
  raceTargetDate: shift(MONDAY, 16 * 7 - 1),
  injuries: ["none"],
  gender: "female",
  heightCm: 165,
  weightKg: 65,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

const start = (
  longestRunMinutes: number,
  longestRunKm?: number,
  weeklyMinutes = Math.round(longestRunMinutes * 2.5)
): RunningBaseline => ({
  version: 1,
  experience: "regular",
  weeklyMinutes,
  longestRunMinutes,
  ...(longestRunKm === undefined ? {} : { longestRunKm }),
  confirmedAt: MONDAY,
  source: "self_reported",
});

const templateOf = (run: ScheduledRunDay) =>
  RUN_TEMPLATES.find((t) => t.id === run.templateId)!;
/** A run's minutes at the pace the runner really runs easy at. */
const minutesAt = (run: ScheduledRunDay, paceSPerKm: number) => {
  const km = templateOf(run).config.targetDistanceKm;
  return templateOf(run).type === "long" && km
    ? (km * paceSPerKm) / 60
    : templateOf(run).estimatedDuration;
};

const setUp = (
  answers: Partial<OnboardingDraft>,
  runningBaseline: RunningBaseline,
  runFitness?: RunFitnessInput
) =>
  buildOnboardingPlan({ ...DRAFT, ...answers }, "recomp", MONDAY, {
    runningBaseline,
    ...(runFitness ? { runFitness } : {}),
  });
const longRunOf = (runs: readonly ScheduledRunDay[]) =>
  runs.find((run) => run.date === "2026-11-08")!;

const GOALS: [string, Partial<OnboardingDraft>][] = [
  ...(["5k", "10k", "half", "marathon"] as const).map(
    (raceDistance): [string, Partial<OnboardingDraft>] => [
      raceDistance,
      {
        raceDistance,
        raceTargetDate: shift(
          MONDAY,
          { "5k": 10, "10k": 12, half: 14, marathon: 20 }[raceDistance] * 7 - 1
        ),
      },
    ]
  ),
  ...(["keep_fit", "build_10k", "faster_5k"] as const).map(
    (rollingGoal): [string, Partial<OnboardingDraft>] => [
      rollingGoal,
      { runMode: "freeform", raceTargetDate: "", rollingGoal },
    ]
  ),
];

/** A sweep makes 108 plans; CI's slowest jobs run several suites at once. */
const SWEEP_TIMEOUT = 60_000;

describe("a first long run is no longer than the longest given (C1)", () => {
  const paces = [300, 360, 420, 480, 540, 600];
  const longests = [45, 60, 75, 90, 120, 150];

  describe.each(GOALS)("%s", (_goal, answers) => {
    it.each([3, 4, 5, 6])(
      "on %i run days",
      (weeklyRunDays) => {
        for (const pace of paces)
          for (const longest of longests) {
            const km = Math.round(((longest * 60) / pace) * 10) / 10;
            const race = benchmarkFromRaceTime(
              "10k",
              // An easy pace is about a fifth slower than a 10K's.
              `${Math.floor((pace * 10) / 1.22 / 60)}:00`
            );
            if ("error" in race) throw new Error("not a race time");
            const cases: [string, RunningBaseline, RunFitnessInput?][] = [
              ["with its distance", start(longest, km)],
              ["with a race", start(longest), race],
              ["with neither", start(longest)],
            ];
            for (const [name, baseline, fitness] of cases) {
              const runs = setUp(
                { ...answers, weeklyRunDays },
                baseline,
                fitness
              ).programState.runDays!;
              const truePace = fitness
                ? planningEasyPaceSPerKm(fitness)!
                : pace;
              for (const run of runs)
                expect(
                  minutesAt(run, truePace),
                  `${name}: ${String(longest)} min at ${String(pace)} s/km, ${run.templateId}`
                ).toBeLessThanOrEqual(longest * 1.05);
            }
          }
      },
      SWEEP_TIMEOUT
    );
  });

  it("a longest run of 14 km in 120 minutes opens on 14 km, said in both", () => {
    // Aged 63, a 2:35 half, a marathon in 20 weeks on 4 days: it was 22 km.
    const answers = {
      raceDistance: "marathon",
      raceTargetDate: shift(MONDAY, 20 * 7 - 1),
    } as const;
    const plan = setUp(answers, start(120, 14, 280));
    expect(longRunOf(plan.programState.runDays!).templateId).toBe("long_14k");
    expect(
      longRunPaceSPerKm(
        plan.profileUpdates as unknown as UserProfile,
        plan.programState.runPlan
      )
    ).toBe(514);
  });

  it("minutes alone open on a run by time, which says what it stands in for", () => {
    const run = longRunOf(setUp({}, start(90)).programState.runDays!);
    expect(run.templateId).toBe("long_time_90");
    expect(run.type).toBe("long");
    expect(run.trainingBasis).toEqual({
      originalTemplateId: "long_16k",
      confirmedAt: MONDAY,
      reason: "timed",
    });
    // Under the time ladder's first rung, an easy run.
    expect(
      longRunOf(setUp({}, start(42)).programState.runDays!).templateId
    ).toBe("easy_40");
  });

  it("a long run by time keeps to the runner's own limit", () => {
    const run = longRunOf(
      buildOnboardingPlan(DRAFT, "recomp", MONDAY, {
        runningBaseline: start(120),
        runTimeLimits: { sessionMinutes: null, longRunMinutes: 75 },
      }).programState.runDays!
    );
    expect(templateOf(run).estimatedDuration).toBeLessThanOrEqual(75);
  });

  it("sizes the second week at the pace of the runs saved in the first", () => {
    const made = setUp({}, start(90));
    const profile = {
      uid: "u",
      ...made.profileUpdates,
      runningBaseline: start(90),
    } as unknown as UserProfile;
    const secondWeek = (runs: { distance: number; duration: number }[]) =>
      nextRunWeek(
        made.programState,
        { weekStart: "2026-11-09", date: "2026-11-09" },
        profile,
        "none",
        runs.map((run, i) => ({
          id: `r${String(i)}`,
          date: shift(MONDAY, i * 2),
          ...run,
        }))
      );
    // Four runs at 8:22 /km, the last the 90 minutes.
    const next = secondWeek(
      [40, 40, 50, 90].map((min) => ({
        distance: ((min * 60) / 502) * 1000,
        duration: min * 60,
      }))
    );
    const long = next.runDays!.find((run) => run.type === "long")!;
    // 10 km is 84 minutes at 8:22 /km, where this half's build opens.
    expect(long.templateId).toBe("long_10k");
    expect(next.runPlan?.blockInputs?.runsPaceSPerKm).toBeCloseTo(502, 0);
  });

  it("stays by time until a run is saved, whoever misses or hand-marks week 1", () => {
    // Ill in week 1, or every run marked done by hand: week 2 was 16 km,
    // 133 minutes for a runner at 8:20 /km.
    const made = setUp({}, start(90));
    const profile = {
      uid: "u",
      ...made.profileUpdates,
      runningBaseline: start(90),
    } as unknown as UserProfile;
    const marked = {
      ...made.programState,
      runDays: made.programState.runDays!.map((run) => ({
        ...run,
        completed: true,
        status: "completed_exact" as const,
      })),
    };
    for (const before of [made.programState, marked]) {
      const next = nextRunWeek(
        before,
        { weekStart: "2026-11-09", date: "2026-11-09" },
        profile,
        "none",
        []
      );
      const long = next.runDays!.find((run) => run.trainingBasis)!;
      expect(long.trainingBasis?.reason).toBe("timed");
      expect(templateOf(long).estimatedDuration).toBeLessThanOrEqual(90);
    }
  });

  it("shows the weeks ahead by time too, as each week then gives them", () => {
    // Setup said "Long 18K" for week 2, and the Monday gave 90 minutes.
    for (const [name, answers] of GOALS) {
      const made = setUp(answers, start(90));
      const profile = {
        uid: "u",
        ...made.profileUpdates,
        runningBaseline: start(90),
      } as unknown as UserProfile;
      const outlook = {
        profile,
        programState: made.programState,
        recentLayoff: "none" as const,
        recentRuns: [],
        today: MONDAY,
      };
      const ahead = answers.raceTargetDate
        ? raceWeeksAhead(outlook)
        : rollingWeeksAhead(outlook).weeks;
      let state = made.programState;
      let byTime = 0;
      for (const week of ahead.slice(0, 8)) {
        const moved = nextRunWeek(
          state,
          { weekStart: week.weekKey, date: week.weekKey },
          profile,
          "none",
          []
        );
        state = { ...state, runDays: moved.runDays, runPlan: moved.runPlan };
        const given = weekHolds(moved.runDays ?? [], {
          profile,
          runPlan: moved.runPlan,
        });
        expect(week.holds.long, `${name}, ${week.weekKey}`).toEqual(given.long);
        expect(
          (moved.runDays ?? []).filter(
            (run) =>
              templateOf(run).type === "long" &&
              templateOf(run).config.targetDistanceKm
          ),
          `${name}, ${week.weekKey}`
        ).toEqual([]);
        if (moved.runDays?.some(isTimedLongRun)) byTime += 1;
      }
      expect(byTime, name).toBeGreaterThan(1);
    }
  });

  it("weighs a race against long runs by time, and says them in minutes", () => {
    const made = setUp(
      { raceDistance: "marathon", raceTargetDate: shift(MONDAY, 6 * 7 - 1) },
      start(45)
    );
    const reach = raceLongRunReach({
      profile: {
        uid: "u",
        ...made.profileUpdates,
        runningBaseline: start(45),
      } as unknown as UserProfile,
      programState: made.programState,
      recentLayoff: "none",
      recentRuns: [],
      today: MONDAY,
    });
    expect(reach!.longestMinutes).toBeGreaterThanOrEqual(45);
    expect(raceOutOfReach(reach)).toBe(true);
  });

  it("typing the distance never gives a longer long run than leaving it empty", () => {
    // A 17:40 5K, and 15.8 km in 90 minutes: she climbed to 20 km with it
    // typed and to 16 without.
    const race = benchmarkFromRaceTime("5k", "17:40");
    if ("error" in race) throw new Error("not a race time");
    const pace = planningEasyPaceSPerKm(race)!;
    for (let week = 0; week < 12; week++) {
      const on = shift(MONDAY, week * 7);
      const typed = runningClimb(start(90, 15.8), on, {
        easyPaceSPerKm: pace,
        atRacePace: true,
      });
      const empty = runningClimb(start(90), on, {
        easyPaceSPerKm: pace,
        atRacePace: true,
      });
      expect(typed.longestMinutes).toBeLessThanOrEqual(empty.longestMinutes);
    }
  });

  it("takes the runs' own pace over the one given, once there is one", () => {
    const profile = { runFitness: null, runningBaseline: start(120, 14, 280) };
    expect(longRunPaceSPerKm(profile, null)).toBe(514);
    expect(longRunPaceSPerKm(profile, { runsPaceSPerKm: 430 })).toBe(430);
    expect(longRunPaceSPerKm({ runningBaseline: start(120) }, null)).toBeNull();
  });
});

describe("a longest run's distance (C1)", () => {
  it("takes a pace from 3:00 to 15:00 a km, and no other", () => {
    expect(statedPaceSPerKm(start(60, 20))).toBe(180);
    expect(statedPaceSPerKm(start(60, 4))).toBe(900);
    for (const km of [20.1, 3.9, 0, -5, 8.25, NaN, "8"]) {
      const value = { ...start(60), longestRunKm: km } as RunningBaseline;
      expect(isRunningBaseline(value), String(km)).toBe(false);
      expect(longestRunKmIsOff(value), String(km)).toBe(true);
      expect(statedPaceSPerKm(value)).toBeNull();
    }
    expect(isRunningBaseline(start(60, 8.2))).toBe(true);
    // Minutes that are wrong by themselves are said as that.
    expect(longestRunKmIsOff(start(60, 0, 30))).toBe(false);
  });

  it("holds the start by distance where a race makes them quicker", () => {
    // 14 km in 120 minutes, planned at 6:00 /km from an old race: by
    // minutes the start was 20 km.
    const climb = runningClimb(start(120, 14, 280), MONDAY, {
      easyPaceSPerKm: 360,
    });
    expect(climb.longestMinutes).toBe(84);
    // The rest of their week is what they run besides it, at their pace.
    expect(climb.otherMinutes).toBeCloseTo(160, 0);
  });
});
