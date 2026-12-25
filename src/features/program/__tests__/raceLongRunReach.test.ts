/**
 * Coming back to a race plan with the race too close for it (Run15, deep
 * dive D11). The plan climbs a returning runner's long run back to the
 * longest they ran before the break, then a rung a week past it, so what
 * decides whether the race is in reach is how many weeks are left. The
 * welcome-back sheet leads with moving the race when the long run gets
 * neither to the race's distance nor to three quarters of what the same
 * plan builds with a full block's weeks.
 *
 * Every date comes from the clock's week, so the suite means the same thing
 * on any day it runs. The day itself is that week's Wednesday or Saturday,
 * never the day the suite runs on: a return on a Saturday or Sunday starts
 * its first week on the Monday after (`returnStarts`), so it has one week
 * less to climb in than a return on a weekday.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOnboardingPlan } from "@/lib/onboardingPlan";
import type { OnboardingDraft } from "@/lib/onboardingDraft";
import type { UserProfile } from "@/lib/auth";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { normalizeProgramState, type ProgramState } from "../programTypes";
import { migrateProgramState } from "../migrations";
import type { DatedRun } from "../layoffDetection";
import { raceLongRunReach } from "../raceWeeksAhead";
import { raceOutOfReach } from "../runPlanTiming";

const MONDAY = localWeekKey(new Date());
const shift = (date: string, days: number) =>
  localDateString(addLocalDays(parseLocalDate(date), days));
const TODAY = shift(MONDAY, 2);
const SATURDAY = shift(MONDAY, 5);

afterEach(() => {
  vi.useRealTimers();
});

/** Runs `run` with the clock at noon on `day`. */
function onDay<T>(day: string, run: () => T): T {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(parseLocalDate(day).getTime() + 12 * 3600 * 1000);
  try {
    return run();
  } finally {
    vi.useRealTimers();
  }
}

const draft: OnboardingDraft = {
  step: 7,
  primaryGoal: "general",
  daysPerWeek: 3,
  equipment: "full_gym",
  runFrequency: "regular",
  runMode: "race_prep",
  weeklyRunDays: 4,
  raceDistance: "half",
  raceTargetDate: "",
  injuries: ["none"],
  gender: "female",
  heightCm: 168,
  weightKg: 62,
  heightUnit: "cm",
  weightUnit: "kg",
  trainingWhy: "",
  experience: "intermediate",
};

/** A race plan set up ten weeks ago, before the gap, with the race on the
 *  Sunday `weeksOut` weeks after this one. */
function returningTo(
  raceDistance: OnboardingDraft["raceDistance"],
  weeksOut: number
): { programState: ProgramState; profile: UserProfile } {
  const builtOn = shift(MONDAY, -70);
  return onDay(builtOn, () => {
    const plan = buildOnboardingPlan(
      {
        ...draft,
        raceDistance,
        raceTargetDate: shift(MONDAY, weeksOut * 7 + 6),
      },
      "recomp",
      builtOn
    );
    return {
      programState: migrateProgramState(
        normalizeProgramState(plan.programState),
        builtOn
      ),
      profile: { uid: "u", ...plan.profileUpdates } as unknown as UserProfile,
    };
  });
}

const run = (date: string, km: number): DatedRun =>
  ({ date, distance: km * 1000, duration: km * 400 }) as DatedRun;
/** Six weeks of four runs, the last of them seven weeks ago. */
const RUNS = [1, 2, 3, 4, 5, 6].flatMap((w) =>
  [0, 2, 4, 6].map((d) => run(shift(MONDAY, -49 - w * 7 + d), d === 6 ? 12 : 6))
);

const reach = (
  plan: ReturnType<typeof returningTo>,
  recentRuns: readonly DatedRun[] | null = RUNS,
  today = TODAY
) =>
  onDay(today, () =>
    raceLongRunReach({
      ...plan,
      recentLayoff: "detrained",
      recentRuns,
      today,
    })
  );

describe("a race the plan can't build up to in time", () => {
  it("is a half five weeks out: the long run gets to 12 km", () => {
    const r = reach(returningTo("half", 5));
    expect(r).toEqual({ longestKm: 12, raceKm: 21.1, fullKm: 20 });
    expect(raceOutOfReach(r)).toBe(true);
  });

  it("is a marathon six weeks out: the 12 km they ran before, less than half the plan's own", () => {
    const r = reach(returningTo("marathon", 6));
    expect(r?.longestKm).toBe(12);
    expect(r!.fullKm).toBeGreaterThan(24);
    expect(raceOutOfReach(r)).toBe(true);
  });
});

describe("a race in reach", () => {
  // Seven weeks off: six weeks back up to the 12 km run before the break,
  // then 2 km a week (Run24 (6)).
  it("is a half with the weeks to build to the plan's own peak", () => {
    const r = reach(returningTo("half", 12));
    expect(r?.longestKm).toBe(r?.fullKm);
    expect(raceOutOfReach(r)).toBe(false);
  });

  it("is a marathon whose long run gets to the plan's peak, short of 42.2 km", () => {
    const r = reach(returningTo("marathon", 20));
    expect(r!.longestKm).toBeLessThan(r!.raceKm);
    expect(r?.longestKm).toBe(r?.fullKm);
    expect(raceOutOfReach(r)).toBe(false);
  });

  it("is a 5K the long run already goes past, however close", () => {
    const r = reach(returningTo("5k", 3));
    expect(r!.longestKm).toBeGreaterThanOrEqual(r!.raceKm);
    expect(raceOutOfReach(r)).toBe(false);
  });

  it("is a half whose long run gets to three quarters of the plan's peak", () => {
    const r = reach(returningTo("half", 10));
    expect(r!.longestKm).toBeGreaterThanOrEqual(0.75 * r!.fullKm);
    expect(raceOutOfReach(r)).toBe(false);
  });
});

describe("a return on a Saturday", () => {
  it("climbs from the Monday after, so it needs the race a week further off", () => {
    const five = reach(returningTo("half", 5), RUNS, SATURDAY);
    const six = reach(returningTo("half", 6), RUNS, SATURDAY);
    expect(five!.longestKm).toBeLessThan(12);
    expect(raceOutOfReach(five)).toBe(true);
    expect(six?.longestKm).toBe(reach(returningTo("half", 5))?.longestKm);
  });
});

describe("saying nothing", () => {
  it("without the runs a return climbs from", () => {
    expect(reach(returningTo("half", 5), null)).toBeNull();
  });

  it("without a race plan", () => {
    const plan = returningTo("half", 5);
    const free = {
      ...plan,
      profile: { ...plan.profile, runMode: "freeform" } as UserProfile,
    };
    expect(reach(free)).toBeNull();
    expect(raceOutOfReach(null)).toBe(false);
  });
});

describe("a week already rebuilt for the return (A2)", () => {
  it("counts its long run, which can be the only one left before the race", () => {
    const { programState, profile } = returningTo("half", 5);
    const with14 = {
      ...programState,
      runDays: [
        {
          dayIndex: 6,
          templateId: "long_14k",
          type: "long",
          weekKey: MONDAY,
          date: shift(MONDAY, 6),
        },
      ],
      runPlan: {
        ...programState.runPlan,
        comingBack: {
          back: MONDAY,
          lastRun: shift(MONDAY, -49),
          daysOff: 49,
          before: {
            longestKm: 12,
            longestMinutes: 80,
            otherMinutes: 120,
            ranHard: false,
            backToBack: false,
          },
        },
      },
    } as unknown as ProgramState;
    expect(reach({ programState: with14, profile })?.longestKm).toBe(14);
    // Not rebuilt: the week is the one from before the break.
    expect(
      reach({
        programState: {
          ...with14,
          runPlan: { ...with14.runPlan, comingBack: undefined },
        } as ProgramState,
        profile,
      })?.longestKm
    ).toBeLessThan(14);
  });
});
