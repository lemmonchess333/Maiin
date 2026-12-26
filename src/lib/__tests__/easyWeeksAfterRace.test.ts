/**
 * What the app says of the weeks after a marathon or longer once the next
 * race is booked, on each screen that names a week: one story, from the week
 * off to the plan's own.
 */
import { describe, expect, it } from "vitest";
import { planWeekTitle } from "@/components/program/planShapeView";
import type { ProgramState } from "@/features/program/programTypes";
import {
  easingWeekName,
  easyWeekNote,
  easyWeekRestLine,
  easyWeeksBanner,
  easyWeeksPreviewLine,
} from "../easyWeeksAfterRace";
import { planPosition } from "../homeHero";
import { weekRoleNote } from "../hybridTrainingPath";
import { liftWeekLabel } from "../liftWeekLabel";

/** Sunday 28 February 2027, and a half booked for 6 June. */
const RACE = { distance: "marathon", targetDate: "2027-02-28" };
const HALF = { distance: "half", targetDate: "2027-06-06" };
const planOf = (over: Record<string, unknown> = {}) =>
  ({
    mode: "race_prep",
    raceGoal: HALF,
    recoveryRace: RACE,
    totalWeeks: 14,
    currentWeek: 0,
    ...over,
  }) as unknown as NonNullable<ProgramState["runPlan"]>;

describe("Train's banner", () => {
  it("says the week off, the easy week and the step back up in turn", () => {
    expect(
      easyWeeksBanner(planOf({ emptyRunWeekKey: "2027-03-01" }), "2027-03-02")
        ?.description
    ).toBe(
      "No runs this week, while your legs recover. Easy runs start on Monday 8 March, and the plan for your next race carries on from Monday 22 March."
    );
    expect(easyWeeksBanner(planOf(), "2027-03-10")).toEqual({
      title: "Recovering from your marathon",
      description:
        "Easy runs only until Monday 22 March, while your legs recover, and longer ones from Monday 15 March. The plan for your next race carries on from there.",
    });
    expect(easyWeeksBanner(planOf(), "2027-03-17")).toEqual({
      title: "Building back from your marathon",
      description:
        "Easy runs only this week, longer than the recovery’s. The plan for your next race carries on from Monday 22 March.",
    });
    expect(easyWeeksBanner(planOf(), "2027-03-22")).toBeNull();
  });

  it("steps back up for two weeks after 100K, and promises nothing past a race in them", () => {
    const ultra = planOf({ recoveryRace: { ...RACE, distance: "100k" } });
    expect(easyWeeksBanner(ultra, "2027-03-24")?.title).toBe(
      "Building back from your ultra"
    );
    expect(easyWeeksBanner(ultra, "2027-03-29")).toBeNull();
    const soon = planOf({
      raceGoal: { distance: "10k", targetDate: "2027-03-13" },
      emptyRunWeekKey: "2027-03-01",
    });
    expect(easyWeeksBanner(soon, "2027-03-02")?.description).toBe(
      "No runs this week, while your legs recover."
    );
  });
});

describe("the race editor's line", () => {
  it("says when the race is too close to step back up in", () => {
    const line = (distance: string, targetDate: string, from = "marathon") =>
      easyWeeksPreviewLine(
        { ...RACE, distance: from },
        { distance, targetDate },
        "2027-03-01"
      );
    expect(line("half", "2027-06-06")).toBe(
      "Runs stay easy until Monday 22 March, while your legs recover from the marathon."
    );
    // A half on 28 March tapers from 15 March, the week to step back up in.
    expect(line("half", "2027-03-28")).toBe(
      "Runs stay easy until Monday 15 March, while your legs recover from the marathon. The race is too close for the easy week that usually builds back up after that."
    );
    expect(line("half", "2027-04-18", "100k")).toBe(
      "Runs stay easy until Monday 29 March, while your legs recover from the ultra."
    );
    expect(line("half", "2027-04-11", "100k")).toBe(
      "Runs stay easy until Monday 22 March, while your legs recover from the ultra. The race is too close for more than one week of building back up."
    );
    expect(line("half", "2027-04-04", "100k")).toContain(
      "too close for the easy weeks that usually build back up after that."
    );
  });
});

describe("what a week is called", () => {
  const state = (over: Record<string, unknown> = {}) =>
    ({ runPlan: planOf(over), weekNumber: 9 }) as unknown as ProgramState;

  it("is the recovery's, then the step back up's, then the plan's", () => {
    expect(planPosition(state(), "2027-03-01")).toBe("Recovery week 1 of 2");
    expect(planPosition(state({ currentWeek: 1 }), "2027-03-10")).toBe(
      "Recovery week 2 of 2"
    );
    expect(planPosition(state({ currentWeek: 2 }), "2027-03-17")).toBe(
      "Building back"
    );
    expect(planPosition(state({ currentWeek: 3 }), "2027-03-24")).toBe(
      "Week 4 of 14"
    );
    // A Wednesday race: what is left of its week is recovery, uncounted.
    const wednesday = { ...RACE, targetDate: "2027-03-03" };
    expect(planPosition(state({ recoveryRace: wednesday }), "2027-03-04")).toBe(
      "Recovery"
    );

    expect(liftWeekLabel(state({ currentWeek: 1 }), "2027-03-10")).toBe(
      "Week 2 of 14 · Recovery"
    );
    expect(liftWeekLabel(state({ currentWeek: 2 }), "2027-03-17")).toBe(
      "Week 3 of 14 · Building back"
    );
    expect(liftWeekLabel(state({ currentWeek: 3 }), "2027-03-24")).toBe(
      "Week 4 of 14 · Base"
    );
  });

  it("is said in the picture of the weeks, the week off with its reason", () => {
    const easing = easingWeekName(planOf(), "2027-03-01")!;
    const week = { number: 1, phase: null, lighter: true, easing };
    expect(planWeekTitle({ kind: "race" }, week)).toBe("Week 1 · Recovery");
    const returnNote = easyWeekNote(planOf(), "2027-03-01", false)!;
    expect(returnNote).toBe(
      "No runs this week, while your legs recover from the marathon."
    );
    for (const liftSessions of [0, 3])
      expect(
        weekRoleNote({ kind: "race" }, {
          ...week,
          returnNote,
          liftSessions,
          runs: 0,
          longKm: null,
          raceWeek: false,
          runStepBack: false,
        } as Parameters<typeof weekRoleNote>[1])
      ).toBe(returnNote);
  });

  it("gives a day with no run its reason until the easy weeks are over", () => {
    expect(easyWeekRestLine(planOf(), "2027-02-28")).toBeNull();
    expect(easyWeekRestLine(planOf(), "2027-03-01")).toBe(
      "Your legs are recovering from the marathon."
    );
    expect(easyWeekRestLine(planOf(), "2027-03-15")).toBeNull();
  });
});
