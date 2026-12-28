import { describe, expect, it } from "vitest";
import {
  generateRacePlanV2,
  type RunPlan,
} from "@/features/program/runScheduler";
import type { RunningBaseline } from "@/features/program/runningBaseline";
import {
  buildTempoAtRacePace,
  racePaceWorkFor,
  raceTargetFromProfile,
  type RaceTargetProfile,
} from "../racePace";
import { prescriptivePaceTableFromFitness } from "../runPaces";
import { segmentsFromTempo } from "../runSegments";
import { addLocalDays, localDateString, parseLocalDate } from "../dateHelpers";
import { generateSchedule } from "../scheduleUtils";
import { runSessionAbout } from "../runSessionAbout";
import { RUN_TEMPLATES } from "../workoutTemplates";

const template = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;
const confirmed = {
  benchmark: { distanceM: 5000, timeS: 25 * 60 },
  vdot: null,
};
const marathonPlan = (currentWeek: number): RunPlan =>
  ({
    mode: "race_prep",
    raceGoal: { distance: "marathon", targetDate: "2027-06-06" },
    totalWeeks: 18,
    currentWeek,
  }) as unknown as RunPlan;
const profile = (
  raceGoal: RaceTargetProfile["raceGoal"],
  runFitness: RaceTargetProfile["runFitness"] = confirmed
): RaceTargetProfile => ({ runMode: "race_prep", raceGoal, runFitness });

/* Run24 (9), deep dive D12: with a goal time every tempo was goal pace and
   threshold was never run; without one a marathon plan had no race-pace
   work at all. */
describe("a build's tempos", () => {
  it("alternate race pace and threshold, in pairs of weeks", () => {
    expect(
      [0, 1, 2, 3, 4, 5, 6, 7].map((week) =>
        buildTempoAtRacePace(week, "tempo_20")
      )
    ).toEqual([true, true, false, false, true, true, false, false]);
  });

  it("take every other tempo, when tempos come every other week", () => {
    const tempoWeeks = [4, 6, 8, 10];
    expect(
      tempoWeeks.map((week) => buildTempoAtRacePace(week, "tempo_20"))
    ).toEqual([true, false, true, false]);
  });

  it("run at the goal pace on race-pace weeks, and at threshold between", () => {
    const goal = profile({ distance: "marathon", targetTimeS: 4 * 3600 });
    // An 18-week marathon's build runs from week 6 to week 13.
    expect(
      racePaceWorkFor(template("tempo_30"), goal, marathonPlan(8))
    ).toEqual({
      kind: "tempo",
      goalPaceS: (4 * 3600) / 42.195,
      source: "goal",
    });
    expect(
      racePaceWorkFor(template("tempo_30"), goal, marathonPlan(10))
    ).toBeNull();
  });

  it("keep every taper tempo at race pace", () => {
    const goal = profile({ distance: "marathon", targetTimeS: 4 * 3600 });
    for (const week of [14, 15, 16]) {
      expect(
        racePaceWorkFor(template("tempo_20"), goal, marathonPlan(week))?.kind
      ).toBe("tempo");
    }
  });
});

/* B3 (training build list): by the week alone, every steady tempo and every
   cruise session of an 18-week marathon with a goal time landed on a
   race-pace week, and the plan held 25 minutes at threshold. */
describe("threshold work in a plan with a goal time", () => {
  const START = "2026-03-09";
  const regular: RunningBaseline = {
    version: 1,
    experience: "regular",
    weeklyMinutes: 420,
    longestRunMinutes: 120,
    confirmedAt: "2026-03-08",
    source: "self_reported",
  };
  const goalFor = {
    half: { distance: "half", targetTimeS: 100 * 60 },
    marathon: { distance: "marathon", targetTimeS: 210 * 60 },
  } as const;

  /** Minutes at threshold in the whole plan: a tempo's blocks where they
   *  are not run at the goal pace, and a progression run's finish. */
  function thresholdMinutes(
    distance: "half" | "marathon",
    weeks: number,
    days: number,
    runningBaseline: RunningBaseline | null
  ): number {
    const plan = generateRacePlanV2({
      recentLayoff: "none",
      weekSchedule: generateSchedule(0, days),
      weeklyRunDays: days,
      raceGoal: {
        distance,
        targetDate: localDateString(
          addLocalDays(parseLocalDate(START), weeks * 7 - 1)
        ),
      },
      currentDate: START,
      weekStart: START,
      easyPaceSPerKm: 300,
      runningBaseline,
    });
    const runner = profile(
      { ...goalFor[distance] },
      {
        benchmark: { distanceM: 5000, timeS: 21 * 60 },
        vdot: null,
      }
    );
    let seconds = 0;
    plan.weeks.forEach((week, currentWeek) => {
      const runPlan = {
        mode: "race_prep",
        raceGoal: { distance },
        totalWeeks: weeks,
        currentWeek,
      } as unknown as RunPlan;
      for (const run of week) {
        const t = RUN_TEMPLATES.find((x) => x.id === run.templateId);
        if (!t || racePaceWorkFor(t, runner, runPlan)) continue;
        seconds += (t.config.tempo?.workSecs ?? []).reduce((a, b) => a + b, 0);
        seconds += t.config.progression?.finishSec ?? 0;
      }
    });
    return seconds / 60;
  }

  it("is at least 30 minutes, 12 to 20 weeks, 3 to 7 days", () => {
    for (const distance of ["half", "marathon"] as const)
      for (let weeks = 12; weeks <= 20; weeks++)
        for (const days of [3, 4, 5, 6, 7])
          expect(
            thresholdMinutes(distance, weeks, days, regular),
            `${distance}, ${weeks} weeks, ${days} days`
          ).toBeGreaterThanOrEqual(30);
  });

  it("is there with no starting point given, from 13 weeks to a marathon", () => {
    for (let weeks = 13; weeks <= 20; weeks++)
      expect(
        thresholdMinutes("marathon", weeks, 4, null),
        `${weeks} weeks`
      ).toBeGreaterThanOrEqual(30);
    // Twelve weeks hold one tempo before the taper, and it is at race pace.
    expect(thresholdMinutes("marathon", 12, 4, null)).toBe(0);
    for (let weeks = 12; weeks <= 20; weeks++)
      expect(
        thresholdMinutes("half", weeks, 4, null),
        `${weeks} weeks`
      ).toBeGreaterThanOrEqual(30);
  });

  it("runs cruise intervals at threshold in every week", () => {
    const goal = profile({ ...goalFor.marathon });
    for (let week = 0; week < 18; week++)
      for (const id of ["cruise_3x8", "cruise_3x10"])
        expect(
          racePaceWorkFor(template(id), goal, marathonPlan(week)),
          `${id}, week ${week + 1}`
        ).toBeNull();
  });
});

describe("a marathon with no goal time", () => {
  const band = prescriptivePaceTableFromFitness(confirmed)!.marathon;
  const bandPace = (band[0] + band[1]) / 2;

  it("races its race-pace work at the middle of the marathon band", () => {
    const target = raceTargetFromProfile(profile({ distance: "marathon" }));
    expect(target?.source).toBe("band");
    expect(target!.targetTimeS / 42.195).toBeCloseTo(bandPace, 0);
    const work = racePaceWorkFor(
      template("long_20k_mp"),
      profile({ distance: "marathon" }),
      marathonPlan(8)
    );
    expect(work).toMatchObject({ kind: "blocks", source: "band" });
  });

  /* Eng1 call 12 (owner, 28 November 2026): race pace in a long run is the
     plan's alone (its race-pace blocks); a plain long run stays easy. The
     launch used to give every build long run of 12 km or more a goal-pace
     finish, the peak and the step-back weeks too. */
  it("leaves a plain long run easy, in every build week (Eng1 call 12)", () => {
    for (const week of [6, 8, 10])
      for (const id of ["long_12k", "long_16k", "long_20k", "long_24k"])
        expect(
          racePaceWorkFor(
            template(id),
            profile({ distance: "marathon" }),
            marathonPlan(week)
          )
        ).toBeNull();
  });

  it("has none while the benchmark waits to be confirmed, or without one", () => {
    expect(
      raceTargetFromProfile(
        profile(
          { distance: "marathon" },
          { ...confirmed, pendingConfirmation: true }
        )
      )
    ).toBeNull();
    expect(
      raceTargetFromProfile(profile({ distance: "marathon" }, null))
    ).toBeNull();
  });

  it("is a marathon's alone: a half with no goal time has none", () => {
    expect(raceTargetFromProfile(profile({ distance: "half" }))).toBeNull();
  });

  it("names marathon pace, never a goal the runner did not set", () => {
    const work = racePaceWorkFor(
      template("tempo_30"),
      profile({ distance: "marathon" }),
      marathonPlan(8)
    );
    const about = runSessionAbout(template("tempo_30"), { racePace: work });
    expect(about.what).toMatch(/marathon pace/);
    expect(`${about.what} ${about.feel} ${about.ifWrong}`).not.toMatch(/goal/);
    const blocks = segmentsFromTempo(
      template("tempo_30").config.tempo!,
      "km",
      Math.round(bandPace),
      { atGoalPace: true, marathonBand: true }
    ).filter((s) => s.type === "moderate");
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block.label).toMatch(/marathon pace/);
      expect(`${block.label} ${block.instruction} ${block.cue}`).not.toMatch(
        /goal/
      );
    }
  });
});
