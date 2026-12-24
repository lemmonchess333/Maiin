/**
 * Nutr4, STATUS 2026-11-28: the server scores a race taper against the
 * numbers the app showed.
 *
 * Until #3591 the server could stay taper-blind: the deepest taper cut sat
 * inside the cut tolerance of `computeAdherenceScore`, which this file used
 * to pin, so that deepening the taper would arrive as a red test. #3591 did
 * deepen it, the other way: a cutter's taper is now worked from maintenance
 * and a half marathon or longer keeps a three-day carb load, so race weeks
 * sit 15 to 30 % over the cut target. Scored against that target, eating as
 * told read 57 to 70 on calories and a carb-load day 38 to 46.
 *
 * The server now has the taper (`functions/lib/taperNutrition.js`) and
 * scores a window against the average of what its food days were told
 * (`taperedScoringTarget`). This file is the ADR-0008 seam: the client's
 * `resolveTaper` is the running copy, and the two are driven over the same
 * matrix here.
 *
 *   1. Day by day, client and server give the same taper target, with the
 *      learned maintenance the client passes in a taper (the frozen view's)
 *      and without one.
 *   2. Every day the taper names is a frozen adaptive day, and a frozen
 *      view's maintenance is the target with the deficit put back, which
 *      is why the server needs no learned maintenance of its own.
 *   3. A person who eats exactly what Food showed them scores 100 on
 *      calories in every window through the taper and race day; scored
 *      against the old single target the same eating does not.
 */
import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";
import {
  CARB_LOAD_BUMP,
  CARB_LOAD_DAYS,
  TAPER_CUT_MAX,
  TAPER_CUT_MIN,
  goalDeficitOffset,
  averageToldCalories,
  isAdaptiveExcludedDate,
  resolveTaper,
} from "@/lib/taperNutrition";
import { resolveAdaptiveTarget } from "@/lib/adaptiveTarget";
import { MIN_TARGET_CALORIES } from "@/lib/macroConstants";
import { TAPER_WEEKS_BY_DISTANCE } from "@/features/program/runPlanTiming";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { UserProfile } from "@/lib/auth";

const require = createRequire(import.meta.url);

type ServerTaper = {
  phase: string;
  taperedCalories: number;
  carbLoad: boolean;
} | null;

const taper = require("../../../functions/lib/taperNutrition") as {
  TAPER_CUT_MIN: number;
  TAPER_CUT_MAX: number;
  CARB_LOAD_DAYS: number;
  CARB_LOAD_BUMP: number;
  TAPER_WEEKS_BY_DISTANCE: Record<string, number>;
  MIN_TARGET_CALORIES: number;
  goalDeficitOffset: (profile: unknown) => number;
  resolveTaper: (
    dateKey: string,
    profile: unknown,
    baseCalories: number
  ) => ServerTaper;
};
const resolution =
  require("../../../functions/lib/calorieTargetResolution") as {
    taperedScoringTarget: (
      resolved: { source: string; value: number } | null,
      userData: unknown,
      foodDayKeys: string[]
    ) => number | null;
  };
const scoring = require("../../../functions/lib/perfScoring") as {
  computeAdherenceScore: (
    agg: {
      liftSessions: number;
      runSessions: number;
      mealDaysLogged: number;
      avgDailyCalories: number;
      avgDailyProtein: number;
    },
    targetWorkouts: number,
    targetCalories: number | null,
    targetProtein: number,
    goal: string
  ) => number;
};

const RACE = "2026-06-14";
const day = (offset: number) =>
  localDateString(addLocalDays(parseLocalDate(RACE), offset));

const profileOf = (over: Partial<UserProfile>): UserProfile =>
  ({
    runMode: "race_prep",
    raceGoal: { distance: "marathon", targetDate: RACE },
    program: { goal: "cut" },
    ...over,
  }) as UserProfile;

describe("the constants are the client's", () => {
  it("taper depth, carb load, taper weeks and the calorie floor", () => {
    expect(taper.TAPER_CUT_MIN).toBe(TAPER_CUT_MIN);
    expect(taper.TAPER_CUT_MAX).toBe(TAPER_CUT_MAX);
    expect(taper.CARB_LOAD_DAYS).toBe(CARB_LOAD_DAYS);
    expect(taper.CARB_LOAD_BUMP).toBe(CARB_LOAD_BUMP);
    expect(taper.TAPER_WEEKS_BY_DISTANCE).toEqual(TAPER_WEEKS_BY_DISTANCE);
    expect(taper.MIN_TARGET_CALORIES).toBe(MIN_TARGET_CALORIES);
  });
});

/* The matrix: every distance (and one the table does not know), every
   phase, a stated rate that agrees with the phase and ones that do not (a
   pre-NUTR-M2 unsigned rate), none, a pinned number, a plan that is not a
   race plan, and targets from below the calorie floor to a big eater. */
const DISTANCES = ["5k", "10k", "half", "marathon", "50k", "50mi", "100k", "x"];
const GOALS: (string | undefined)[] = ["cut", "lean bulk", "recomp", undefined];
const RATES: (number | undefined)[] = [undefined, -0.5, 0.25, -0.9];
const BASES = [1150, 1300, 1800, 2400, 3400];

function* profiles(): Generator<UserProfile> {
  for (const distance of DISTANCES)
    for (const goal of GOALS)
      for (const weeklyRateKg of RATES) {
        const base = {
          raceGoal: { distance, targetDate: RACE },
          program: goal ? { goal } : undefined,
          weeklyRateKg,
        } as Partial<UserProfile>;
        yield profileOf(base);
        if (distance === "marathon") {
          yield profileOf({ ...base, customCalorieTarget: 2000 });
          yield profileOf({ ...base, runMode: "freeform" });
        }
      }
}

describe("resolveTaper: client and server agree day by day", () => {
  it("over the matrix, from four weeks out to after the race", () => {
    let checked = 0;
    let tapered = 0;
    for (const profile of profiles()) {
      expect(taper.goalDeficitOffset(profile)).toBe(goalDeficitOffset(profile));
      // What the client passes as maintenance in a taper: the frozen view's
      // (below), the target with the deficit put back.
      const offset = goalDeficitOffset(profile);
      for (const base of BASES) {
        for (let d = -30; d <= 3; d += 1) {
          const key = day(d);
          const js = taper.resolveTaper(key, profile, base);
          for (const maintenance of [null, base - offset]) {
            const ts = resolveTaper(
              parseLocalDate(key),
              profile,
              base,
              maintenance
            );
            const tsShape = ts && {
              phase: ts.phase,
              taperedCalories: ts.taperedCalories,
              carbLoad: ts.carbLoad,
            };
            expect(js).toEqual(tsShape);
            checked += 1;
            if (ts) tapered += 1;
          }
        }
      }
    }
    // Discriminating: the matrix is not all nulls.
    expect(checked).toBeGreaterThan(30_000);
    expect(tapered).toBeGreaterThan(5_000);
  });

  it("a race date that is not one is no taper on either side", () => {
    const profile = profileOf({
      raceGoal: { distance: "half", targetDate: "" } as never,
    });
    expect(taper.resolveTaper(day(-3), profile, 2000)).toBeNull();
    expect(resolveTaper(parseLocalDate(day(-3)), profile, 2000)).toBeNull();
  });
});

describe("why the server needs no learned maintenance", () => {
  it("every taper day is a frozen adaptive day", () => {
    let seen = 0;
    for (const distance of DISTANCES) {
      const profile = profileOf({
        raceGoal: { distance, targetDate: RACE } as never,
      });
      for (let d = -30; d <= 3; d += 1) {
        if (resolveTaper(parseLocalDate(day(d)), profile, 2400)) {
          expect(isAdaptiveExcludedDate(day(d), profile)).toBe(true);
          seen += 1;
        }
      }
    }
    expect(seen).toBeGreaterThan(100);
  });

  it("a frozen view's maintenance is the applied target with the deficit put back", () => {
    const capPrev = {
      lastApplied: 2350,
      lastAppliedAt: "2026-05-30T09:00:00.000Z",
    };
    for (const goalOffset of [-550, -500, 0, 300]) {
      const { view } = resolveAdaptiveTarget({
        hasUser: true,
        isPro: true,
        isManualOverride: false,
        formulaTarget: 2400,
        goalOffset,
        intakeByDay: [],
        weighIns: [],
        loaded: true,
        capPrev,
        now: parseLocalDate(day(-5)),
        latched: 1,
        frozen: true,
      });
      expect(view.source).toBe("learned");
      expect(view.value).toBe(capPrev.lastApplied);
      expect(view.maintenance).toBe(capPrev.lastApplied - goalOffset);
    }
  });
});

/* The evaluation's four people on a cut, each eating exactly what Food
   showed them every day (`resolveTaper` on the client, as
   `useEffectiveTargets` applies it, on a free account and on Pro), scored over every 7-day window
   that holds a taper day. */
const PEOPLE = [
  { name: "A, 10K", distance: "10k", target: 2200 },
  { name: "B, marathon", distance: "marathon", target: 2400 },
  { name: "C, 5K", distance: "5k", target: 1800 },
  { name: "#3591's own case, half", distance: "half", target: 2000 },
];

const told = (profile: UserProfile, target: number, key: string) =>
  resolveTaper(parseLocalDate(key), profile, target, null)?.taperedCalories ??
  target;

function windowsThroughRace(profile: UserProfile, target: number) {
  const distance = profile.raceGoal
    ?.distance as keyof typeof TAPER_WEEKS_BY_DISTANCE;
  const weeks = TAPER_WEEKS_BY_DISTANCE[distance];
  const out: { keys: string[]; eaten: number[] }[] = [];
  for (let end = -weeks * 7; end <= 6; end += 1) {
    const keys = Array.from({ length: 7 }, (_, i) => day(end - 6 + i));
    out.push({ keys, eaten: keys.map((k) => told(profile, target, k)) });
  }
  return out;
}

const calorieScore = (eaten: number[], target: number | null) =>
  // No workouts or protein target, so the calorie factor is the score.
  scoring.computeAdherenceScore(
    {
      liftSessions: 0,
      runSessions: 0,
      mealDaysLogged: eaten.length,
      avgDailyCalories: eaten.reduce((a, b) => a + b, 0) / eaten.length,
      avgDailyProtein: 0,
    },
    0,
    target,
    0,
    "cut"
  );

describe("eating as told scores 100 through the taper", () => {
  for (const person of PEOPLE) {
    it(`${person.name} on a cut, every window from the taper's first day to after the race`, () => {
      const profile = profileOf({
        raceGoal: { distance: person.distance, targetDate: RACE } as never,
      });
      const resolved = { source: "formula", value: person.target };
      let before = 100;
      for (const w of windowsThroughRace(profile, person.target)) {
        const target = resolution.taperedScoringTarget(
          resolved,
          profile,
          w.keys
        );
        expect(calorieScore(w.eaten, target)).toBe(100);
        before = Math.min(before, calorieScore(w.eaten, person.target));
      }
      // The control: the same eating against the one cut target, as the
      // server scored it before, is marked down.
      expect(before).toBeLessThan(75);
    });
  }

  it("a carb-load window, the last three days logged and nothing else, scores 100", () => {
    const profile = profileOf({});
    const keys = [day(-2), day(-1), day(0)];
    const eaten = keys.map((k) => told(profile, 2400, k));
    expect(eaten.every((kcal) => kcal > 2400 * 1.2)).toBe(true);
    const target = resolution.taperedScoringTarget(
      { source: "formula", value: 2400 },
      profile,
      keys
    );
    expect(calorieScore(eaten, target)).toBe(100);
    expect(calorieScore(eaten, 2400)).toBeLessThan(50);
  });

  it("is the logged days' average: a day not logged does not move it", () => {
    const profile = profileOf({});
    const logged = [day(-6), day(-4), day(-1), day(0)];
    const target = resolution.taperedScoringTarget(
      { source: "learned", value: 2400 },
      profile,
      logged
    );
    const mean =
      logged.map((k) => told(profile, 2400, k)).reduce((a, b) => a + b, 0) /
      logged.length;
    expect(target).toBeCloseTo(mean, 6);
  });
});

describe("the weekly review quotes the target the score used", () => {
  it("in every window through the taper, with and without a manual target", () => {
    for (const person of PEOPLE) {
      for (const manual of [undefined, person.target]) {
        const profile = profileOf({
          raceGoal: { distance: person.distance, targetDate: RACE } as never,
          ...(manual ? { customCalorieTarget: manual } : {}),
        });
        for (const w of windowsThroughRace(profile, person.target)) {
          const server = resolution.taperedScoringTarget(
            { source: "formula", value: person.target },
            profile,
            w.keys
          );
          expect(averageToldCalories(person.target, profile, w.keys)).toBe(
            Math.round(server ?? NaN)
          );
        }
      }
    }
    expect(averageToldCalories(2400, profileOf({}), [])).toBe(2400);
  });
});

describe("where the app applies no taper, the target is unchanged", () => {
  const profile = profileOf({});
  const keys = [day(-3), day(-2), day(-1), day(0)];

  it("a pinned number (Nutr4: the manual override wins)", () => {
    expect(
      resolution.taperedScoringTarget(
        { source: "formula", value: 2000 },
        profileOf({ customCalorieTarget: 2000 }),
        keys
      )
    ).toBe(2000);
  });

  it("a window with no taper day, no food day, or no target", () => {
    const resolved = { source: "formula", value: 2400 };
    expect(
      resolution.taperedScoringTarget(resolved, profile, [
        day(-40),
        day(-39),
        day(-38),
      ])
    ).toBe(2400);
    expect(resolution.taperedScoringTarget(resolved, profile, [])).toBe(2400);
    expect(resolution.taperedScoringTarget(null, profile, keys)).toBeNull();
  });
});
