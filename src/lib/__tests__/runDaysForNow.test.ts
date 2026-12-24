import { describe, expect, it } from "vitest";
import type { ProgramState } from "@/features/program/programTypes";
import type { UserProfile } from "../auth";
import { planRunDaysLine, runDaysForNowLine } from "../runDaysForNow";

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
