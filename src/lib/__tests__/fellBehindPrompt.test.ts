/** D3: the fell-behind flag speaks in the week after its own, and no
 *  longer. The server's half is functions/__tests__/weeklyFellBehindCheck. */
import { describe, expect, it } from "vitest";
import type { ProgramState } from "@/features/program/programTypes";
import { currentFellBehindPrompt } from "../fellBehindPrompt";

const flag = (weekKey: string) => ({
  weekKey,
  completedRatio: 0.25,
  realRunCount: 1,
  weeklyTarget: 4,
});
const state = (over: Partial<ProgramState> = {}) =>
  ({
    pendingFellBehindPrompt: flag("2026-09-07"),
    runPlan: {
      mode: "race_prep",
      raceGoal: { distance: "half", targetDate: "2026-11-15" },
    },
    ...over,
  }) as unknown as ProgramState;

describe("currentFellBehindPrompt", () => {
  it("shows from the Monday after its week to that Sunday", () => {
    for (const today of ["2026-09-14", "2026-09-17", "2026-09-20"])
      expect(currentFellBehindPrompt(state(), today)).toEqual(
        flag("2026-09-07")
      );
  });

  it("draws nothing a week, or three weeks, later", () => {
    for (const today of ["2026-09-21", "2026-10-05"])
      expect(currentFellBehindPrompt(state(), today)).toBeNull();
  });

  it("asks nothing while something hurts, or the race is to be run easy", () => {
    const today = "2026-09-14";
    const paused = state();
    paused.runPlan = {
      ...paused.runPlan!,
      pause: { kind: "sore", since: "2026-09-12", askedWeek: "2026-09-07" },
    };
    expect(currentFellBehindPrompt(paused, today)).toBeNull();
    expect(
      currentFellBehindPrompt(state({ easyRaceOn: "2026-11-15" }), today)
    ).toBeNull();
    // Another race's answer is not this one's.
    expect(
      currentFellBehindPrompt(state({ easyRaceOn: "2026-10-01" }), today)
    ).not.toBeNull();
  });

  it("has nothing to say without a flag or a plan", () => {
    expect(currentFellBehindPrompt(null, "2026-09-14")).toBeNull();
    expect(
      currentFellBehindPrompt(
        state({ pendingFellBehindPrompt: undefined }),
        "2026-09-14"
      )
    ).toBeNull();
  });
});
