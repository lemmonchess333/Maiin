/**
 * B1: a runner whose kilometre repeat takes over five minutes is given hard
 * repeats by time. 6 × 1 km was 38 hard minutes and about 75 in all at a
 * 33-minute 5K, while the week's hold counted it as 46.
 */
import { describe, expect, it } from "vitest";
import {
  generateRacePlanV2,
  generateRollingPlan,
  type RacePlanV2Input,
} from "../runScheduler";
import { ROLLING_GOALS } from "../rollingPlan";
import {
  fitsPace,
  holdsTimeTrials,
  rungForPace,
  sessionDoseFor,
  trialWithin,
  weekMinutesOf,
} from "../sessionDose";
import { limitMinutes, plannedRunMinutes } from "../runTimeLimits";
import type { RunningBaseline } from "../runningBaseline";
import { plannedRepeatPace } from "@/lib/intervalRest";
import {
  intervalPaceFromEasyPace,
  planningEasyPaceSPerKm,
  vdotFromRace,
} from "@/lib/runPaces";
import { generateSchedule } from "@/lib/scheduleUtils";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";

const START = "2026-03-09";
const template = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;
/** The easy pace a plan is sized at for a 5K of `seconds`. */
const easyAt = (seconds: number) =>
  planningEasyPaceSPerKm({
    source: "manual",
    updatedAt: "2026-03-01",
    confirmedAt: "2026-03-01",
    benchmark: { distanceM: 5000, timeS: seconds },
    vdot: vdotFromRace(5000, seconds),
  } as never)!;
const intervalAt = (seconds: number) =>
  intervalPaceFromEasyPace(easyAt(seconds));
const regular: RunningBaseline = {
  version: 1,
  experience: "regular",
  weeklyMinutes: 240,
  longestRunMinutes: 80,
  confirmedAt: "2026-03-01",
  source: "self_reported",
};

/** Every week a runner of this 5K could be planned, over the race
 *  distances, the plans with no date and three to seven days. */
function weeksAt(seconds: number) {
  const easyPaceSPerKm = easyAt(seconds);
  const out: { plan: string; ids: string[] }[] = [];
  for (const days of [3, 4, 5, 6, 7])
    for (const runningBaseline of [null, regular]) {
      for (const [distance, weeks] of [
        ["5k", 14],
        ["10k", 12],
        ["10k", 16],
        ["half", 18],
        ["marathon", 20],
      ] as const satisfies readonly [
        RacePlanV2Input["raceGoal"]["distance"],
        number,
      ][])
        generateRacePlanV2({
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
          easyPaceSPerKm,
          runningBaseline,
        }).weeks.forEach((week, w) =>
          out.push({
            plan: `${distance}, ${weeks} weeks, ${days} days, week ${w + 1}`,
            ids: week.map((run) => run.templateId),
          })
        );
      for (const goal of ROLLING_GOALS)
        generateRollingPlan({
          goal,
          weekSchedule: generateSchedule(0, days),
          weeklyRunDays: days,
          currentDate: START,
          weekStart: START,
          planWeek: 0,
          recentLayoff: "none",
          easyPaceSPerKm,
          runningBaseline,
          weeks: 20,
        }).forEach((week, w) =>
          out.push({
            plan: `${goal}, ${days} days, week ${w + 1}`,
            ids: week.map((run) => run.templateId),
          })
        );
    }
  return out;
}

/** Minutes of hard running in an interval session, at the runner's pace. */
const hardMinutes = (id: string, intervalPace: number | null) => {
  const t = template(id);
  const iv = t.config.intervals;
  const pace = plannedRepeatPace(t, intervalPace);
  if (t.type !== "intervals" || !iv || !pace) return 0;
  const rep = iv.workDuration ?? ((iv.workDistance ?? 0) / 1000) * pace;
  return (iv.reps * rep) / 60;
};

describe("a session for the runner's pace (B1)", () => {
  it("goes by time where a repeat would pass five minutes", () => {
    const at33 = intervalAt(33 * 60);
    expect(["4x1k", "5x1k", "6x1k"].map((id) => rungForPace(id, at33))).toEqual(
      ["4x4min", "5x4min", "5x4min"]
    );
    expect(
      ["10k_pace_3x2k", "10k_pace_4x2k"].map((id) => rungForPace(id, at33))
    ).toEqual(["cruise_3x8", "cruise_3x10"]);
    expect(rungForPace("5k_pace_6x800", at33)).toBe("5x4min");
    // An 800 m repeat is still under five minutes at a 30-minute 5K.
    const at30 = intervalAt(30 * 60);
    expect(rungForPace("6x1k", at30)).toBe("5x4min");
    expect(rungForPace("5k_pace_6x800", at30)).toBe("5k_pace_6x800");
    // Short repeats, hills and sessions already by time stand.
    for (const id of ["12x200", "hills_8x60s", "5x3min", "sharpener_5k"])
      expect(rungForPace(id, at33), id).toBe(id);
  });

  it("holds a trial of 3 km once a 5K takes over 30 minutes", () => {
    expect(rungForPace("time_trial_5k", intervalAt(30 * 60))).toBe(
      "time_trial_5k"
    );
    expect(rungForPace("time_trial_5k", intervalAt(31 * 60))).toBe(
      "time_trial_3k"
    );
  });

  it("changes nothing at 26 minutes or quicker, or with no pace", () => {
    const ladders = {
      all: RUN_TEMPLATES.map((t) => t.id),
    };
    for (const pace of [
      easyAt(20 * 60),
      easyAt(23 * 60),
      easyAt(26 * 60),
      null,
    ]) {
      const dose = sessionDoseFor(ladders, pace);
      expect(dose.ladders, String(pace)).toEqual(ladders);
      for (const t of RUN_TEMPLATES) {
        expect(weekMinutesOf(t, pace), t.id).toBe(plannedRunMinutes(t, pace));
        expect(fitsPace(t, pace), t.id).toBe(true);
      }
    }
  });

  it("holds no session past 24 hard interval minutes at a 33-minute 5K", () => {
    const pace = intervalAt(33 * 60);
    // What it replaces: 38 hard minutes in 6 × 1 km.
    expect(hardMinutes("6x1k", pace)).toBeGreaterThan(37);
    const weeks = weeksAt(33 * 60);
    for (const { plan, ids } of weeks)
      for (const id of ids)
        expect(hardMinutes(id, pace), `${plan}: ${id}`).toBeLessThanOrEqual(24);
    const all = new Set(weeks.flatMap(({ ids }) => ids));
    for (const id of ["4x4min", "5x4min", "time_trial_3k"])
      expect(all.has(id), id).toBe(true);
    expect(all.has("time_trial_5k")).toBe(false);
  });

  it("never holds two threshold sessions in a week that has a tempo's turn", () => {
    for (const { plan, ids } of weeksAt(33 * 60))
      expect(
        ids.filter((id) => template(id).type === "tempo").length,
        `${plan}: ${ids.join(", ")}`
      ).toBeLessThanOrEqual(1);
  });

  it("weighs a slower runner's week at the minutes it takes them", () => {
    const pace = easyAt(33 * 60);
    const week = ["long_6k", "easy_30", "easy_30_strides", "time_trial_5k"];
    const total = (of: (id: string) => number) =>
      week.reduce((sum, id) => sum + of(id), 0);
    const counted = total((id) => plannedRunMinutes(template(id), pace));
    const taken = total((id) => limitMinutes(template(id), pace));
    expect(taken).toBeGreaterThan(counted + 10);
    expect(total((id) => weekMinutesOf(template(id), pace))).toBe(taken);
  });

  it("never cuts a session by time to repeats that take longer", () => {
    const pace = easyAt(33 * 60);
    expect(fitsPace(template("4x1k"), pace)).toBe(false);
    expect(fitsPace(template("8x400"), pace)).toBe(false);
    expect(fitsPace(template("5x3min"), pace)).toBe(true);
    expect(fitsPace(template("12x200"), pace)).toBe(true);
  });
});

describe("a runner whose 3 km takes over 20 minutes", () => {
  it("is asked for no time trial, and keeps the week's session", () => {
    expect(holdsTimeTrials(null)).toBe(true);
    expect(holdsTimeTrials(easyAt(33 * 60))).toBe(true);
    expect(holdsTimeTrials(easyAt(37 * 60))).toBe(false);
    const trials = (seconds: number) =>
      weeksAt(seconds).filter((week) =>
        week.ids.some((id) => id.startsWith("time_trial"))
      ).length;
    expect(trials(33 * 60)).toBeGreaterThan(0);
    expect(trials(38 * 60)).toBe(0);
  });

  // Each trial they no longer run counted as a step of the sessions, so the
  // slowest runners reached 40 minutes of tempo before anyone else.
  it("meets every session size no sooner than a quicker runner does", () => {
    const quick = weeksAt(33 * 60);
    const slow = weeksAt(38 * 60);
    const hard = (id: string) => /^(tempo|cruise|progression)_/.test(id);
    const sooner = slow.flatMap((week, i) =>
      quick[i].ids.some((id) => id.startsWith("time_trial"))
        ? []
        : week.ids
            .filter((id) => hard(id) && !quick[i].ids.includes(id))
            .map((id) => `${week.plan}: ${id}, not ${quick[i].ids.join(" ")}`)
    );
    expect(sooner).toEqual([]);
  });
});

describe("the time trial Keep fit offers", () => {
  // B7: a runner on two runs a week, 15 minutes at the longest, was offered
  // an all-out 5K of 26 in place of an easy 20.
  it("is no longer than the longest run they gave", () => {
    const pace = easyAt(26 * 60);
    expect(trialWithin("time_trial_5k", 45, pace)).toBe("time_trial_5k");
    expect(trialWithin("time_trial_5k", 20, pace)).toBe("time_trial_3k");
    expect(trialWithin("time_trial_5k", 10, pace)).toBeNull();
    expect(trialWithin("time_trial_3k", 10, pace)).toBeNull();
    expect(trialWithin("time_trial_5k", null, pace)).toBe("time_trial_5k");
    expect(trialWithin("time_trial_5k", 10, null)).toBe("time_trial_5k");
  });
});
