/**
 * B2: the days chosen as the plan runs them, for the reminder, the day's food
 * and the weekly score. The score's count is written twice, here and in
 * functions/lib/plannedRunDays.js; both run on the same plans.
 */
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type { ProgramState } from "@/features/program/programTypes";
import type { UserProfile } from "../auth";
import { classifyDayIntensity } from "../dayIntensity";
import { addLocalDays, localDateString, parseLocalDate } from "../dateHelpers";
import { buildOnboardingPlan } from "../onboardingPlan";
import { weeklySessionTarget } from "../performanceEngine";
import {
  layoutForReminders,
  layoutOn,
  runsThePlanHolds,
} from "../plannedRunDays";
import type { ScheduleDay } from "../scheduleUtils";
import { isReminderDay } from "../workoutReminderCopy";

const require = createRequire(import.meta.url);
const server = require("../../../functions/lib/plannedRunDays.js") as {
  runsThePlanHolds: typeof runsThePlanHolds;
};
const { weeklySessionTarget: serverTarget } =
  require("../../../functions/lib/perfScoring.js") as {
    weeklySessionTarget: (profile: object) => number;
  };

/** A Monday. */
const MONDAY = "2026-10-05";
const day = (n: number) =>
  localDateString(addLocalDays(parseLocalDate(MONDAY), n));

/** Setup's own plan for a regular runner on 60 minutes a week who chose five
 *  days: two runs. */
const setup = buildOnboardingPlan(
  {
    primaryGoal: "general",
    daysPerWeek: 0,
    equipment: "full_gym",
    runFrequency: "regular",
    runMode: "freeform",
    rollingGoal: "keep_fit",
    weeklyRunDays: 5,
    raceDistance: "10k",
    raceTargetDate: "",
    injuries: ["none"],
    gender: "female",
    weightKg: 62,
    experience: "intermediate",
  } as Parameters<typeof buildOnboardingPlan>[0],
  "recomp",
  MONDAY,
  {
    runningBaseline: {
      version: 1,
      experience: "regular",
      weeklyMinutes: 60,
      longestRunMinutes: 30,
      confirmedAt: MONDAY,
      source: "self_reported",
    },
  }
);
const profile = setup.profileUpdates as unknown as UserProfile;
const plan = setup.programState as ProgramState;
const schedule = profile.weekSchedule as ScheduleDay[];
const runDates = new Set((plan.runDays ?? []).map((run) => run.date));
const chosen = schedule.filter((d) => d.type === "run");

describe("a week of fewer runs than the days chosen", () => {
  it("is the case these hold: two runs, five days", () => {
    expect(chosen).toHaveLength(5);
    expect(plan.runDays).toHaveLength(2);
  });

  it("reminds of the days with a run, and no other", () => {
    const layout = layoutForReminders(schedule, plan, MONDAY);
    for (let n = 0; n < 7; n++)
      expect(
        isReminderDay(parseLocalDate(day(n)).getDay(), layout),
        day(n)
      ).toBe(runDates.has(day(n)));
  });

  it("is a rest day to eat for where the plan holds no run", () => {
    for (let n = 0; n < 7; n++) {
      const tier = classifyDayIntensity({
        date: parseLocalDate(day(n)),
        program: plan,
        weekSchedule: schedule,
      });
      expect(tier === "REST", day(n)).toBe(!runDates.has(day(n)));
      const weekday = parseLocalDate(day(n)).getDay();
      expect(
        layoutOn(schedule, plan, day(n)).find((d) => d.day === weekday)!.type,
        day(n)
      ).toBe(runDates.has(day(n)) ? "run" : "rest");
    }
  });

  it("is scored against the runs it holds", () => {
    const scored = { ...profile, runsInPlan: runsThePlanHolds(plan, day(6)) };
    expect(weeklySessionTarget(profile)).toBe(5);
    expect(weeklySessionTarget(scored)).toBe(2);
    expect(serverTarget(scored)).toBe(2);
  });
});

describe("what is left as it was", () => {
  const some = (n: number, from = MONDAY) =>
    (plan.runDays ?? [])
      .concat(plan.runDays ?? [], plan.runDays ?? [])
      .slice(0, n)
      .map((run, i) => ({
        ...run,
        date: localDateString(addLocalDays(parseLocalDate(from), i)),
        weekKey: from,
      }));

  it("a day already gone in the plan's first week still reminds next week", () => {
    const late = {
      ...plan,
      runDays: some(1, MONDAY).map((r) => ({ ...r, date: day(4) })),
    };
    const on = (weekday: number, p: ProgramState) =>
      isReminderDay(weekday, layoutForReminders(schedule, p, day(3)));
    const [gone] = chosen.filter((d) => d.day > 0 && d.day < 4);
    expect(on(gone.day, late as ProgramState)).toBe(true);
    // Once the plan ran last week, this week's own days say.
    const second = {
      ...late,
      runWeekHistory: [{ weekKey: day(-7), runDays: [] }],
    };
    expect(on(gone.day, second as ProgramState)).toBe(false);
  });

  it("no plan, or a week that runs every day chosen, keeps the layout", () => {
    expect(layoutForReminders(schedule, null, MONDAY)).toBe(schedule);
    expect(layoutOn(schedule, null, MONDAY)).toBe(schedule);
    const full = { ...plan, runDays: some(5) } as ProgramState;
    expect(layoutForReminders(schedule, full, MONDAY)).toBe(schedule);
  });

  it("the server counts the same runs", () => {
    const history = (n: number) => [
      { weekKey: day(-7), runDays: some(n, day(-7)) },
      { weekKey: day(-14), runDays: some(5, day(-14)) },
    ];
    const plans: [object | null, number | null][] = [
      [null, null],
      [{ runDays: [] }, null],
      [{ runDays: some(3) }, 3],
      // The window's days fall in two weeks: the fuller one is asked.
      [{ runDays: some(2), runWeekHistory: history(4) }, 4],
      [{ runDays: some(4), runWeekHistory: history(2) }, 4],
      [{ runDays: some(3, day(14)) }, null],
    ];
    for (const [state, held] of plans)
      for (const n of [0, 6]) {
        expect(runsThePlanHolds(state as ProgramState, day(n))).toBe(held);
        expect(server.runsThePlanHolds(state as ProgramState, day(n))).toBe(
          held
        );
      }
  });
});
