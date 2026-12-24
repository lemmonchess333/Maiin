import { describe, expect, it } from "vitest";
import type { ProgramState } from "@/features/program/programTypes";
import type { UserProfile } from "../auth";
import {
  newRunnerDaysLine,
  newRunnerWeek,
  planRunDaysLine,
  runDaysForNowLine,
  runDaysHoldLine,
} from "../runDaysForNow";

const TODAY = "2026-03-11";
const start = {
  version: 1,
  experience: "building",
  weeklyMinutes: 60,
  longestRunMinutes: 25,
  confirmedAt: "2026-03-08",
  source: "self_reported",
} as const;
const LINE =
  "Your week fits 3 runs for now. A fourth joins as your runs get longer.";

/** B2: the line under the days control, and on the plan's card. */
describe("a week that fits fewer runs than the days chosen", () => {
  it("says so under the days control", () => {
    const line = (runDays: number, more = {}) =>
      runDaysForNowLine({
        runningBaseline: start,
        runDays,
        today: TODAY,
        ...more,
      });
    expect(line(5)).toBe(LINE);
    expect(line(3)).toBeNull();
    // No starting point, nothing to hold the week to.
    expect(line(5, { runningBaseline: null })).toBeNull();
    // A new runner's run-walk sessions keep every day.
    expect(line(5, { newRunnerUntil: "2026-04-20" })).toBeNull();
    // The days join as the running grows.
    expect(line(5, { today: "2026-05-06" })).toBeNull();
  });

  it("says so on the plan's card, only where this week holds fewer", () => {
    const card = (planned: number, weekKey = "2026-03-09") =>
      planRunDaysLine({
        profile: {
          weeklyRunDaysTarget: 5,
          runningBaseline: start,
        } as unknown as UserProfile,
        programState: {
          runDays: Array.from({ length: planned }, (_, dayIndex) => ({
            dayIndex,
            templateId: "easy_20",
            type: "easy",
            weekKey,
          })),
        } as unknown as ProgramState,
        today: TODAY,
      });
    expect(card(3)).toBe(LINE);
    // A taper week keeps every day; a week not planned says nothing.
    expect(card(5)).toBeNull();
    expect(card(3, "2026-03-16")).toBeNull();
  });
});

/** B5: the same place, for days that can't hold the week they run now. */
describe("days that can't hold the week a regular runner runs", () => {
  const own = {
    ...start,
    experience: "regular",
    weeklyMinutes: 465,
    longestRunMinutes: 125,
  } as const;
  const week = (...ids: string[]) =>
    ids.map((templateId, dayIndex) => ({
      dayIndex,
      templateId,
      type: "easy" as const,
      weekKey: "2026-03-09",
    }));
  const line = (
    runDays: number,
    more: Partial<Parameters<typeof runDaysHoldLine>[0]> = {}
  ) =>
    runDaysHoldLine({
      runningBaseline: own,
      runDays,
      weeks: [week("easy_60", "easy_60"), week("easy_90", "easy_75")],
      easyPaceSPerKm: 300,
      ...more,
    });

  it("says what their fullest week holds, and what they run", () => {
    expect(line(5)).toBe(
      "Five days hold about 165 min a week. Add a day to keep more of your 465."
    );
  });

  it("says nothing where a day more can't be added, or the week is held", () => {
    expect(line(7)).toBeNull();
    expect(
      line(5, { runningBaseline: { ...own, weeklyMinutes: 170 } })
    ).toBeNull();
    expect(line(5, { weeks: [] })).toBeNull();
    // Someone building is given less than they say on purpose.
    expect(line(5, { runningBaseline: start })).toBeNull();
    expect(line(5, { runningBaseline: null })).toBeNull();
  });
});

/** C3: a new runner's plan spaces its runs, whatever days they pick. */
describe("the days a new runner picks", () => {
  const line = (
    days: number[],
    more: Partial<Parameters<typeof newRunnerDaysLine>[0]> = {}
  ) =>
    newRunnerDaysLine({
      weekSchedule: Array.from({ length: 7 }, (_, day) => ({
        day,
        type: days.includes(day) ? ("run" as const) : ("rest" as const),
      })),
      newRunnerUntil: "2026-04-20",
      today: TODAY,
      ...more,
    });

  it("says how many runs they hold", () => {
    expect(line([1, 2, 3, 5, 6])).toBe(
      "Your first plan has 3 runs a week, with rest between."
    );
    expect(line([1, 2, 3])).toBe(
      "Your first plan has 2 runs a week, with rest between."
    );
    expect(line([1, 3, 5])).toBeNull();
  });

  it("names two days in a row, and asks for one more", () => {
    expect(line([0, 6])).toBe(
      "Saturday and Sunday are back to back, so that’s one run a week for now. Pick a weekday too."
    );
    expect(line([0, 1])).toBe(
      "Sunday and Monday are back to back, so that’s one run a week for now. Pick another day too."
    );
    expect(line([2, 3])).toMatch(/^Tuesday and Wednesday are back to back/);
  });

  it("draws the week on the days the plan runs", () => {
    const weekSchedule = (
      ["run", "run", "both", "both", "both", "rest", "lift"] as const
    ).map((type, day) => ({ day, type }));
    const shown = (newRunnerUntil: string | null) =>
      newRunnerWeek({ weekSchedule, newRunnerUntil, today: TODAY }).map(
        (d) => d.type
      );
    expect(shown("2026-04-20")).toEqual([
      "run",
      "rest",
      "both",
      "lift",
      "both",
      "rest",
      "lift",
    ]);
    expect(shown(null)).toEqual(weekSchedule.map((d) => d.type));
  });

  it("says nothing to anyone past their first weeks, or with no runs", () => {
    expect(line([0, 6], { newRunnerUntil: null })).toBeNull();
    expect(line([0, 6], { newRunnerUntil: TODAY })).toBeNull();
    expect(line([])).toBeNull();
  });
});
