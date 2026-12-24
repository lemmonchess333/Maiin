import { describe, it, expect } from "vitest";
import {
  isProRaceDistance,
  lockedPlanRunStarts,
  proEndedAt,
  proRaceName,
  racePlanAfterPro,
  racePlanFreeWeekToRecord,
  racePlanLocked,
  TAPER_KEPT_WEEKS_BEFORE,
} from "../racePlanAccess";
import { getPhaseForWeek } from "@/features/program/runPlanTiming";
import {
  buildPlan,
  type PlanBuilderInput,
} from "@/features/program/planBuilder";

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

/* Owner, 24 December 2026: a lapsed payment never takes away the weeks that
   ease a runner into a race they trained for with Pro. Nobody else is given
   them, and no screen says so. */
describe("the taper after Pro ends", () => {
  /** A 16-week marathon raced on Sunday 18 April 2027. Its race week starts
   *  on Monday 12 April, its taper on 22 March, and the four weeks before
   *  the taper on 22 February. Week 1 started on 28 December. */
  const RACE = { distance: "marathon", targetDate: "2027-04-18" };
  const TAPER = 12;
  const at = (
    currentWeek: number,
    endedAt: Date | null,
    extra: Record<string, unknown> = {}
  ) => ({
    isPro: false,
    freeWeekUsed: true,
    proEndedAt: endedAt,
    runPlan: marathonWeek(currentWeek, {
      totalWeeks: 16,
      startedOn: "2026-12-28",
      raceGoal: RACE,
      ...extra,
    }),
  });
  const day = (month: number, date: number, hour = 12) =>
    new Date(2027, month - 1, date, hour);

  it("stays open, race week included, when Pro ended in it", () => {
    const ended = day(3, 30);
    for (const week of [TAPER, 13, 14, 15])
      expect(racePlanLocked(at(week, ended))).toBe(false);
  });

  it("opens when Pro ended in the four weeks before it, and not before then", () => {
    const ended = day(3, 5);
    expect(racePlanLocked(at(9, ended))).toBe(true);
    expect(racePlanLocked(at(TAPER - 1, ended))).toBe(true);
    expect(racePlanLocked(at(TAPER, ended))).toBe(false);
  });

  it("counts the four weeks from the first day of the taper", () => {
    expect(TAPER_KEPT_WEEKS_BEFORE).toBe(4);
    expect(racePlanLocked(at(TAPER, day(2, 22, 0)))).toBe(false);
    expect(racePlanLocked(at(TAPER, day(2, 21, 23)))).toBe(true);
  });

  it("opens in exactly the weeks the plan calls its taper and race", () => {
    for (const distance of ["half", "marathon", "50k", "50mi", "100k"] as const)
      for (let week = 1; week < 16; week += 1) {
        const phase = getPhaseForWeek(week, 16, distance);
        // Ended the day the taper of the longest of them starts.
        const input = at(week, day(3, 22), {
          raceGoal: { ...RACE, distance },
        });
        expect(racePlanLocked(input), `${distance}, week ${week}`).toBe(
          phase === "base" || phase === "build"
        );
      }
  });

  it("is locked for an account that never had Pro", () => {
    expect(racePlanLocked(at(TAPER, null))).toBe(true);
    expect(racePlanLocked({ ...at(TAPER, null), freeWeekUsed: false })).toBe(
      true
    );
  });

  it("is locked on a plan begun after Pro ended", () => {
    // Four weeks to the race: the plan is its first week, then its taper.
    // Pro ended inside the four weeks before that taper, on another plan.
    const short = { totalWeeks: 4, startedOn: "2027-03-22" };
    expect(racePlanLocked(at(1, day(3, 19), short))).toBe(true);
    expect(racePlanLocked(at(1, day(3, 26), short))).toBe(false);
  });

  it("is locked where the taper's dates cannot be worked out", () => {
    const ended = day(3, 30);
    expect(racePlanLocked(at(TAPER, ended, { totalWeeks: undefined }))).toBe(
      true
    );
    expect(
      racePlanLocked(at(TAPER, ended, { raceGoal: { distance: "marathon" } }))
    ).toBe(true);
    expect(racePlanLocked(at(TAPER, ended, { startedOn: undefined }))).toBe(
      true
    );
  });

  it("still uses up the free week, so the next race's plan starts as Pro", () => {
    const kept = { ...at(TAPER, day(3, 30)), freeWeekUsed: false };
    expect(racePlanLocked(kept)).toBe(false);
    expect(racePlanFreeWeekToRecord(kept)).toBe(true);
  });
});

describe("racePlanAfterPro", () => {
  it("a trial that ends in the plan's first week: free until that week is over", () => {
    expect(racePlanAfterPro({ runPlan: marathonWeek(0) })).toEqual({
      state: "first_week",
      race: "marathon",
    });
  });

  it("a trial that ends from the second week on, or on an account whose free week is used: locked now", () => {
    const locked = { state: "locked", race: "marathon" };
    expect(racePlanAfterPro({ runPlan: marathonWeek(1) })).toEqual(locked);
    expect(
      racePlanAfterPro({ runPlan: marathonWeek(0), freeWeekUsed: true })
    ).toEqual(locked);
  });

  it("says nothing of a plan the end of Pro does not touch", () => {
    for (const runPlan of [
      null,
      { mode: "starter", currentWeek: 0 },
      marathonWeek(0, { raceGoal: { distance: "10k" } }),
      marathonWeek(16, { phase: "recovery" }),
    ])
      expect(racePlanAfterPro({ runPlan })).toBeNull();
  });
});

/* A race moved by up to four weeks keeps its plan and its number of weeks,
   so its weeks counted back from the new date no longer reach the day the
   plan was made. `startedOn` does. */
describe("the taper after Pro ends, on a race moved to another date", () => {
  type Distance = "half" | "marathon";
  const input = (
    distance: Distance,
    targetDate: string,
    currentDate: string
  ): PlanBuilderInput => ({
    primaryGoal: "general",
    nutritionPhase: "recomp",
    experience: "intermediate",
    liftDays: 2,
    preferredSplit: "full_body",
    runMode: "race_prep",
    weeklyRunDays: 4,
    equipment: "full_gym",
    injuries: [],
    currentDate,
    raceGoal: { distance, targetDate },
  });
  const planOf = (
    distance: Distance,
    made: string,
    race: string,
    moved?: { on: string; to: string }
  ) => {
    const first = buildPlan(input(distance, race, made)).programState;
    if (!moved) return first.runPlan!;
    return buildPlan({
      ...input(distance, moved.to, moved.on),
      preserveHistory: true,
      existingState: first,
    }).programState.runPlan!;
  };
  /** The plan's taper and race weeks, and which of them are locked. */
  const taper = (runPlan: ReturnType<typeof planOf>, ended: string) => {
    const total = runPlan.totalWeeks!;
    const weeks = Array.from({ length: total }, (_, week) => week).filter(
      (week) =>
        ["taper", "race"].includes(
          getPhaseForWeek(week, total, runPlan.raceGoal!.distance as Distance)
        )
    );
    const locked = weeks.filter((week) =>
      racePlanLocked({
        isPro: false,
        freeWeekUsed: true,
        proEndedAt: new Date(`${ended}T12:00:00`),
        runPlan: { ...runPlan, currentWeek: week },
      })
    );
    return { weeks, locked };
  };

  it("a short half moved later keeps its taper for the runner who trained on it", () => {
    const made = "2027-01-04";
    const ended = "2027-01-20";
    const unmoved = planOf("half", made, "2027-02-14");
    expect(unmoved).toMatchObject({ totalWeeks: 6, startedOn: made });
    expect(taper(unmoved, ended)).toEqual({ weeks: [3, 4, 5], locked: [] });
    const moved = planOf("half", made, "2027-02-14", {
      on: "2027-01-25",
      to: "2027-03-07",
    });
    expect(moved).toMatchObject({ totalWeeks: 6, startedOn: made });
    expect(taper(moved, ended)).toEqual({ weeks: [3, 4, 5], locked: [] });
  });

  it("a short half moved sooner stays locked where it was made after Pro ended", () => {
    const made = "2027-01-25";
    const race = "2027-03-07";
    const moved = planOf("half", made, race, {
      on: "2027-02-01",
      to: "2027-02-21",
    });
    expect(moved.startedOn).toBe(made);
    for (const plan of [planOf("half", made, race), moved]) {
      const { weeks, locked } = taper(plan, "2027-01-20");
      expect(locked).toEqual(weeks);
    }
  });

  it("a short marathon, moved either way, goes by the day it was made", () => {
    const made = "2027-01-04";
    const race = "2027-02-21";
    const later = planOf("marathon", made, race, {
      on: "2027-01-25",
      to: "2027-03-14",
    });
    const sooner = planOf("marathon", made, race, {
      on: "2027-01-18",
      to: "2027-02-14",
    });
    // Trained on it with Pro, which ended in the four weeks before its taper.
    expect(taper(later, "2027-01-22").locked).toEqual([]);
    expect(taper(sooner, "2027-01-22").locked).toEqual([]);
    // Pro ended before it was made.
    for (const plan of [later, sooner]) {
      const { weeks, locked } = taper(plan, "2027-01-02");
      expect(weeks).toHaveLength(4);
      expect(locked).toEqual(weeks);
    }
  });
});

describe("proEndedAt", () => {
  const now = new Date("2027-03-24T10:00:00.000Z");
  const ended = (subscriptionExpiresAt?: string | null) =>
    proEndedAt({ subscriptionExpiresAt }, now);

  it("is the expiry the server kept, once it has passed", () => {
    expect(ended("2027-03-10T09:00:00.000Z")).toEqual(
      new Date("2027-03-10T09:00:00.000Z")
    );
    expect(ended("2027-04-10T09:00:00.000Z")).toBeNull();
  });

  it("is null without a date to read", () => {
    expect(ended(null)).toBeNull();
    expect(ended(undefined)).toBeNull();
    expect(ended("soon")).toBeNull();
    expect(proEndedAt(null, now)).toBeNull();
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
