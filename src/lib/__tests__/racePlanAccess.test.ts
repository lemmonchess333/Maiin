import { describe, it, expect } from "vitest";
import {
  isProRaceDistance,
  lockedPlanRunStarts,
  proRaceName,
  racePlanFreeWeekToRecord,
  racePlanHasProWeeks,
  racePlanLocked,
  racePlanPastFirstWeek,
} from "../racePlanAccess";
import { getPhaseForWeek } from "@/features/program/runPlanTiming";

const marathonWeek = (currentWeek: number, extra = {}) => ({
  mode: "race_prep",
  currentWeek,
  raceGoal: { distance: "marathon" },
  ...extra,
});

describe("racePlanLocked (whole-app grill Q85)", () => {
  it("a free half or full marathon plan is free in week 1, Pro from week 2", () => {
    expect(racePlanLocked({ isPro: false, runPlan: marathonWeek(0) })).toBe(
      false
    );
    expect(racePlanLocked({ isPro: false, runPlan: marathonWeek(1) })).toBe(
      true
    );
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: marathonWeek(5),
        raceDistance: "half",
      })
    ).toBe(true);
  });

  it("an ultra plan is free in week 1 and Pro from week 2, as a marathon is (Run27 (18))", () => {
    for (const distance of ["50k", "50mi", "100k"]) {
      const ultra = (week: number) => ({
        isPro: false,
        runPlan: marathonWeek(week, { raceGoal: { distance } }),
        raceDistance: distance,
      });
      expect(racePlanLocked(ultra(0))).toBe(false);
      expect(racePlanLocked(ultra(1))).toBe(true);
      expect(racePlanLocked({ ...ultra(5), isPro: true })).toBe(false);
      expect(
        racePlanLocked({
          ...ultra(5),
          runPlan: marathonWeek(5, {
            raceGoal: { distance },
            phase: "recovery",
          }),
        })
      ).toBe(false);
    }
    // The 10K at week 2 stays free.
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: marathonWeek(1, { raceGoal: { distance: "10k" } }),
        raceDistance: "10k",
      })
    ).toBe(false);
  });

  it("an ultra shares the account's one free week with the half and the marathon", () => {
    // A marathon's free week used: a new 50K plan is Pro from its start.
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: marathonWeek(0, { raceGoal: { distance: "50k" } }),
        raceDistance: "50k",
        freeWeekUsed: true,
      })
    ).toBe(true);
    // Passing a 100K's free week is the moment to record it.
    expect(
      racePlanFreeWeekToRecord({
        isPro: false,
        runPlan: marathonWeek(1, { raceGoal: { distance: "100k" } }),
        raceDistance: "100k",
      })
    ).toBe(true);
  });

  it("names the race a locked plan is for", () => {
    expect(proRaceName("half")).toBe("half marathon");
    expect(proRaceName("marathon")).toBe("marathon");
    expect(proRaceName("50k")).toBe("50K");
    expect(proRaceName("50mi")).toBe("50-mile race");
    expect(proRaceName("100k")).toBe("100K");
    expect(proRaceName("10k")).toBe("race");
    expect(proRaceName(null)).toBe("race");
    expect(isProRaceDistance("50mi")).toBe(true);
    expect(isProRaceDistance("5k")).toBe(false);
  });

  it("Pro and trials are never locked", () => {
    expect(racePlanLocked({ isPro: true, runPlan: marathonWeek(5) })).toBe(
      false
    );
  });

  it("5K and 10K plans, the starter and general training stay free", () => {
    for (const distance of ["5k", "10k"]) {
      expect(
        racePlanLocked({
          isPro: false,
          runPlan: marathonWeek(6),
          raceDistance: distance,
        })
      ).toBe(false);
    }
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: { mode: "starter", currentWeek: 4 },
      })
    ).toBe(false);
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: { mode: "structured", currentWeek: 4 },
      })
    ).toBe(false);
    expect(racePlanLocked({ isPro: false, runPlan: null })).toBe(false);
  });

  it("the recovery weeks after the race stay free", () => {
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: marathonWeek(16, { phase: "recovery" }),
      })
    ).toBe(false);
  });

  it("the profile's distance wins over the plan's copy", () => {
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: marathonWeek(3),
        raceDistance: "10k",
      })
    ).toBe(false);
  });

  it("the race itself still starts on a locked plan", () => {
    expect(lockedPlanRunStarts("race")).toBe(true);
    expect(lockedPlanRunStarts("long")).toBe(false);
    expect(lockedPlanRunStarts(null)).toBe(false);
  });
});

/* Being cut off two or three weeks before a race is the one way this lock
   could hurt someone, so the taper is free up to the race (owner,
   23 December 2026). */
describe("the taper is free", () => {
  const PRO_DISTANCES = ["half", "marathon", "50k", "50mi", "100k"] as const;
  const at = (distance: string, currentWeek: number, totalWeeks?: number) => ({
    isPro: false,
    runPlan: marathonWeek(currentWeek, {
      raceGoal: { distance },
      ...(totalWeeks !== undefined && { totalWeeks }),
    }),
    raceDistance: distance,
  });

  it("opens two weeks before race week for a half, three for longer", () => {
    // A 12-week half: the taper is weeks 10 and 11, the race week 12.
    expect(racePlanLocked(at("half", 8, 12))).toBe(true);
    expect(racePlanLocked(at("half", 9, 12))).toBe(false);
    expect(racePlanLocked(at("half", 11, 12))).toBe(false);
    // A 16-week marathon: weeks 13 to 15, the race week 16.
    expect(racePlanLocked(at("marathon", 11, 16))).toBe(true);
    expect(racePlanLocked(at("marathon", 12, 16))).toBe(false);
  });

  it("locks exactly the base and build weeks the plan itself names", () => {
    for (const distance of PRO_DISTANCES) {
      for (let total = 1; total <= 40; total += 1) {
        for (let week = 0; week < total; week += 1) {
          const phase = getPhaseForWeek(week, total, distance);
          expect(
            racePlanLocked({
              ...at(distance, week, total),
              freeWeekUsed: true,
            }),
            `${distance}, week ${week} of ${total}`
          ).toBe(phase === "base" || phase === "build");
        }
      }
    }
  });

  it("a plan whose length is not known keeps the lock past week 1", () => {
    expect(racePlanLocked(at("half", 9))).toBe(true);
  });

  it("a plan that starts in its taper is free throughout and uses up no free week", () => {
    for (let week = 0; week < 3; week += 1) {
      expect(racePlanLocked(at("half", week, 3))).toBe(false);
      expect(racePlanFreeWeekToRecord(at("half", week, 3))).toBe(false);
    }
    // One week longer has a free week, and passing it records it though
    // week 2 is the taper and never locks.
    expect(racePlanLocked(at("half", 1, 4))).toBe(false);
    expect(racePlanFreeWeekToRecord(at("half", 0, 4))).toBe(false);
    expect(racePlanFreeWeekToRecord(at("half", 1, 4))).toBe(true);
  });

  it("knows whether Pro adds any week to a plan", () => {
    expect(racePlanHasProWeeks("half", 12)).toBe(true);
    expect(racePlanHasProWeeks("half", 5)).toBe(true);
    expect(racePlanHasProWeeks("half", 4)).toBe(false);
    expect(racePlanHasProWeeks("half", 4, true)).toBe(true);
    expect(racePlanHasProWeeks("half", 3, true)).toBe(false);
    expect(racePlanHasProWeeks("marathon", undefined)).toBe(true);
    expect(racePlanHasProWeeks("10k", 12)).toBe(false);
  });

  it("still counts the taper as past the first week, for the Pro month", () => {
    const { runPlan } = at("half", 10, 12);
    expect(racePlanPastFirstWeek(runPlan, "half")).toBe(true);
    expect(racePlanPastFirstWeek(at("half", 0, 12).runPlan, "half")).toBe(
      false
    );
    expect(racePlanPastFirstWeek(runPlan, "10k")).toBe(false);
  });
});

describe("the free week is once per account (Q85's gap)", () => {
  it("a first plan: its first week is free, and passing it is the moment to record", () => {
    const first = { isPro: false, runPlan: marathonWeek(0) };
    expect(racePlanLocked(first)).toBe(false);
    expect(racePlanFreeWeekToRecord(first)).toBe(false);
    const second = { isPro: false, runPlan: marathonWeek(1) };
    expect(racePlanLocked(second)).toBe(true);
    expect(racePlanFreeWeekToRecord(second)).toBe(true);
    // Recorded, nothing more to record.
    expect(racePlanFreeWeekToRecord({ ...second, freeWeekUsed: true })).toBe(
      false
    );
  });

  it("a later plan after the free week was used is Pro from its first week, lead-in days too", () => {
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: marathonWeek(0),
        freeWeekUsed: true,
      })
    ).toBe(true);
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: marathonWeek(0, { leadInWeek: "2026-11-09" }),
        raceDistance: "half",
        freeWeekUsed: true,
      })
    ).toBe(true);
  });

  it("a later plan before the free week was used still has it", () => {
    // A new race goal in the first week: nothing was recorded.
    const input = {
      isPro: false,
      runPlan: marathonWeek(0),
      freeWeekUsed: false,
    };
    expect(racePlanLocked(input)).toBe(false);
    expect(racePlanFreeWeekToRecord(input)).toBe(false);
  });

  it("race day still starts and recovery stays free after the free week was used", () => {
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: marathonWeek(0),
        freeWeekUsed: true,
      })
    ).toBe(true);
    expect(lockedPlanRunStarts("race")).toBe(true);
    const recovery = {
      isPro: false,
      runPlan: marathonWeek(12, { phase: "recovery" }),
      freeWeekUsed: true,
    };
    expect(racePlanLocked(recovery)).toBe(false);
    expect(racePlanFreeWeekToRecord(recovery)).toBe(false);
  });

  it("5K and 10K plans, the starter and general training stay free after it", () => {
    for (const distance of ["5k", "10k"]) {
      expect(
        racePlanLocked({
          isPro: false,
          runPlan: marathonWeek(0),
          raceDistance: distance,
          freeWeekUsed: true,
        })
      ).toBe(false);
    }
    expect(
      racePlanLocked({
        isPro: false,
        runPlan: { mode: "structured", currentWeek: 0 },
        freeWeekUsed: true,
      })
    ).toBe(false);
  });

  it("Pro and trials are unaffected, and never record it", () => {
    for (const freeWeekUsed of [false, true]) {
      const input = { isPro: true, runPlan: marathonWeek(5), freeWeekUsed };
      expect(racePlanLocked(input)).toBe(false);
      expect(racePlanFreeWeekToRecord(input)).toBe(false);
    }
  });
});
