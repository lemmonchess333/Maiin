import { describe, it, expect } from "vitest";
import {
  tileTrend,
  trendDirection,
  calculateEMA,
  userGoalWeightKg,
  goalWeightMet,
  rateToGoal,
  projectGoalDate,
  currentWeightRate,
  recentWeeklyRate,
  RATE_WINDOW_DAYS,
  weeklyWeightAverages,
} from "../weightTrend";
import {
  addLocalDays,
  localDateString,
  startOfLocalWeek,
} from "@/lib/dateHelpers";
import fc from "fast-check";
import { assertProperty } from "@/test/property";

/** Weigh-ins from 1 March 2026, one every `everyDays`, oldest first. */
const weighed = (kg: readonly number[], everyDays = 1) =>
  kg.map((weight, i) => ({
    date: localDateString(addLocalDays(new Date(2026, 2, 1), i * everyDays)),
    weight,
  }));

describe("tileTrend", () => {
  it("has nothing to say of fewer than two weigh-ins", () => {
    expect(tileTrend([])).toBeNull();
    expect(tileTrend(weighed([80]))).toBeNull();
  });

  it("is the trend Progress draws, over the last seven weigh-ins", () => {
    const month = weighed(Array.from({ length: 28 }, (_, i) => 84 - i * 0.1));
    const drawn = calculateEMA(month).slice(-7);
    const trend = tileTrend(month)!;
    expect(trend.line).toEqual(drawn.map((p) => p.trend));
    expect(trend.changeKg).toBeCloseTo(drawn[6].trend - drawn[0].trend, 10);
    expect([trend.from, trend.to]).toEqual([drawn[0].date, drawn[6].date]);
  });

  it("does not read one high morning on a falling trend as up", () => {
    // Two weeks down 0.4 kg a week, then a salty dinner.
    const falling = Array.from({ length: 14 }, (_, i) => 82.6 - i * 0.057);
    expect(tileTrend(weighed(falling))!.direction).toBe("down");
    const trend = tileTrend(weighed([...falling, 82.6]))!;
    expect(trend.direction).toBe("flat");
    expect(trend.changeKg).toBeLessThan(-0.05);
  });

  it("reads four falling weekly weigh-ins as down, not steady", () => {
    // 1.8 kg in three weeks, which read "−0.3 kg".
    const trend = tileTrend(weighed([82.0, 81.4, 80.9, 80.2], 7))!;
    expect(trend.direction).toBe("down");
    expect(trend.changeKg).toBeCloseTo(-1.3, 10);
  });

  it.each([1, 2, 3, 7])(
    "seldom sends a steady weight up or down, weighed every %i days",
    (everyDays) => {
      // Half a kilo of swing from one morning to the next, and no change.
      let seed = 7;
      const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const swing = () =>
        0.5 * Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
      let steady = 0;
      for (let person = 0; person < 1000; person++) {
        const kg = Array.from({ length: 21 }, () => 74 + swing());
        if (tileTrend(weighed(kg, everyDays))!.direction === "flat") steady++;
      }
      expect(steady).toBeGreaterThan(700);
    }
  );

  it("reads a rising trend as up, and scale noise as flat", () => {
    expect(tileTrend(weighed([80, 80.6, 81.2, 81.8]))!.direction).toBe("up");
    expect(tileTrend(weighed([80, 80.2, 79.9, 80.1]))!.direction).toBe("flat");
  });

  it("sorts the weigh-ins it is given", () => {
    const month = weighed([82, 81.4, 80.9, 80.2], 7);
    expect(tileTrend([...month].reverse())).toEqual(tileTrend(month));
  });

  it("never says up to anyone losing 0.3 kg a week or more, however high today reads", () => {
    assertProperty(
      fc.property(
        fc.double({ min: 45, max: 180, noNaN: true }),
        fc.double({ min: 0.3, max: 1.5, noNaN: true }),
        // Daily, every other day, twice a week, weekly.
        fc.constantFrom(1, 2, 3, 7),
        fc.integer({ min: 14, max: 30 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (startKg, perWeek, everyDays, count, high) => {
          const kg = Array.from(
            { length: count },
            (_, i) => startKg - (perWeek / 7) * everyDays * i
          );
          kg[count - 1] += high;
          expect(tileTrend(weighed(kg, everyDays))!.direction).not.toBe("up");
        }
      )
    );
  });
});

describe("trendDirection", () => {
  it("asks for more change the further apart the points are, to a limit", () => {
    expect(trendDirection(-0.1, 6)).toBe("flat");
    // To the tenth, whatever the subtraction left: 80.1 − 80.3.
    expect(trendDirection(80.1 - 80.3, 6)).toBe("down");
    expect(trendDirection(0.4, 28)).toBe("flat");
    expect(trendDirection(0.6, 28)).toBe("up");
    expect(trendDirection(0.6, 365)).toBe("up");
  });
});

describe("calculateEMA", () => {
  it("moves as far over a gap as over the days in it", () => {
    // The same line, weighed daily and weekly, comes to the same trend.
    const line = (everyDays: number) =>
      weighed(
        Array.from({ length: 84 / everyDays + 1 }, (_, i) => {
          return 90 - (0.5 / 7) * everyDays * i;
        }),
        everyDays
      );
    const last = (everyDays: number) =>
      calculateEMA(line(everyDays)).at(-1)!.trend;
    expect(Math.abs(last(1) - 84)).toBeLessThan(0.8);
    expect(Math.abs(last(7) - 84)).toBeLessThan(0.8);
    // Two on one day are a day's step, as before.
    const [day] = weighed([80]);
    expect(calculateEMA([day, { ...day, weight: 85 }]).at(-1)!.trend).toBe(
      80.5
    );
  });

  it("gives a weekly weigher the rate they are losing at", () => {
    const points = calculateEMA(
      weighed(
        Array.from({ length: 13 }, (_, i) => 90 - 0.5 * i),
        7
      )
    );
    // It read −0.3 at three months, "Slower than your target".
    expect(currentWeightRate(points)!.kgPerWeek).toBeCloseTo(-0.5, 1);
  });

  it("returns [] for empty input", () => {
    expect(calculateEMA([])).toEqual([]);
  });

  it("returns one row per input entry", () => {
    const entries = [
      { date: "2026-03-13", weight: 80 },
      { date: "2026-03-14", weight: 80.5 },
      { date: "2026-03-15", weight: 81 },
    ];
    const result = calculateEMA(entries);
    expect(result.length).toBe(3);
  });

  it("first row's trend equals the first input weight (seed)", () => {
    /* The EMA seeds with the first sample — trend = w[0] +
       factor * (w[0] - w[0]) = w[0]. */
    const result = calculateEMA([{ date: "2026-03-13", weight: 80 }]);
    expect(result[0].trend).toBe(80);
    expect(result[0].actual).toBe(80);
  });

  it("smooths step changes — trend lags actual on a jump", () => {
    /* Weight jumps from 80 → 85 between days. With factor 0.1, the
       trend should move from 80 toward 85 slowly (80.5 first step). */
    const result = calculateEMA([
      { date: "2026-03-13", weight: 80 },
      { date: "2026-03-14", weight: 85 },
    ]);
    expect(result[1].actual).toBe(85);
    /* trend = 80 + 0.1 * (85 - 80) = 80.5. */
    expect(result[1].trend).toBe(80.5);
  });

  it("rounds trend to one decimal place", () => {
    /* Forced computation that would produce 80.45 — rounding to
       one decimal gives 80.5 (banker's avoidance via Math.round). */
    const result = calculateEMA(
      [
        { date: "2026-03-13", weight: 80 },
        { date: "2026-03-14", weight: 84.5 },
      ],
      0.1
    );
    /* trend = 80 + 0.1 * 4.5 = 80.45 → Math.round → 80.5. */
    expect(result[1].trend).toBe(80.5);
  });

  it("respects a custom smoothing factor", () => {
    /* With factor 1.0 the trend equals the actual every step (no
       smoothing). With factor 0 it stays at the seed forever. */
    const entries = [
      { date: "2026-03-13", weight: 80 },
      { date: "2026-03-14", weight: 85 },
      { date: "2026-03-15", weight: 90 },
    ];
    const noSmoothing = calculateEMA(entries, 1.0);
    expect(noSmoothing[2].trend).toBe(90);

    const fullDamping = calculateEMA(entries, 0);
    expect(fullDamping[2].trend).toBe(80);
  });

  it("sorts entries by date ascending in the result", () => {
    const entries = [
      { date: "2026-03-15", weight: 81 },
      { date: "2026-03-13", weight: 79 },
      { date: "2026-03-14", weight: 80 },
    ];
    const result = calculateEMA(entries);
    expect(result.map((r) => r.date)).toEqual([
      "2026-03-13",
      "2026-03-14",
      "2026-03-15",
    ]);
  });

  it("trend value approaches actual over many same-value samples", () => {
    /* 30 days of constant 80kg should pin trend at exactly 80
       (seed stays at 80, every step adds 0). */
    const entries = Array.from({ length: 30 }, (_, i) => ({
      date: `2026-03-${String(i + 1).padStart(2, "0")}`,
      weight: 80,
    }));
    const result = calculateEMA(entries);
    expect(result[29].trend).toBe(80);
  });
});

describe("userGoalWeightKg — the goal the user set, never one derived", () => {
  it("is the target weight while the user travels toward it", () => {
    expect(
      userGoalWeightKg({
        goalWeightKg: 78,
        weeklyRateKg: -0.5,
        program: { goal: "cut" },
      })
    ).toBe(78);
    expect(
      userGoalWeightKg({
        goalWeightKg: 84,
        weeklyRateKg: 0.25,
        program: { goal: "lean bulk" },
      })
    ).toBe(84);
  });

  it("is not the programme's start weight less 5 kg", () => {
    // What the chart used to invent: 90 - 5 = 85, a goal nobody set.
    expect(
      userGoalWeightKg({
        goalWeightKg: 78,
        weeklyRateKg: -0.5,
        program: { goal: "cut", startWeight: 90 } as { goal: string },
      })
    ).toBe(78);
    expect(
      userGoalWeightKg({
        program: { goal: "cut", startWeight: 90 } as { goal: string },
      })
    ).toBeUndefined();
  });

  it("is none for maintenance, including onboarding's signup-weight default", () => {
    // Onboarding stores the signup weight as the target with a rate of 0.
    expect(
      userGoalWeightKg({
        goalWeightKg: 82,
        weeklyRateKg: 0,
        program: { goal: "recomp" },
      })
    ).toBeUndefined();
  });

  it("is none when a legacy rate's sign contradicts the phase", () => {
    // Pre-NUTR-M2 unsigned rate on a cut: the direction cannot be trusted.
    expect(
      userGoalWeightKg({
        goalWeightKg: 78,
        weeklyRateKg: 0.5,
        program: { goal: "cut" },
      })
    ).toBeUndefined();
  });

  it("is none without a usable target", () => {
    for (const goalWeightKg of [undefined, null, 0, -3, Number.NaN]) {
      expect(
        userGoalWeightKg({
          goalWeightKg,
          weeklyRateKg: -0.5,
          program: { goal: "cut" },
        })
      ).toBeUndefined();
    }
    expect(userGoalWeightKg(null)).toBeUndefined();
    expect(userGoalWeightKg(undefined)).toBeUndefined();
  });
});

describe("goalWeightMet and rateToGoal", () => {
  const losing = {
    goalWeightKg: 54,
    weeklyRateKg: -0.4,
    program: { goal: "cut" },
  };
  const gaining = {
    goalWeightKg: 80,
    weeklyRateKg: 0.25,
    program: { goal: "lean bulk" },
  };

  it.each([
    [losing, 54.1, false],
    [losing, 54, true],
    [losing, 51, true],
    [gaining, 79.9, false],
    [gaining, 80, true],
    [gaining, 82.5, true],
  ])("reads the way they were going: %o at %s kg", (profile, trend, met) => {
    expect(goalWeightMet(profile, trend)).toBe(met);
    expect(rateToGoal(profile, [{ trend: 60 }, { trend }])).toBe(
      met ? null : profile.weeklyRateKg
    );
  });

  it("is met by a weekly weigher within weeks of passing it", () => {
    // 58 kg losing 0.5 a week: 54 on the ninth weigh-in. The trend moved a
    // tenth of the way each week, and said "to go" until they were at 50.
    const met = (weighIns: number) =>
      goalWeightMet(
        losing,
        calculateEMA(
          weighed(
            Array.from({ length: weighIns }, (_, i) => 58 - 0.5 * i),
            7
          )
        ).at(-1)!.trend
      );
    expect(met(9)).toBe(false);
    expect(met(10)).toBe(true);
  });

  it("has no goal to meet for a maintainer, or with no weigh-in", () => {
    const still = { ...losing, weeklyRateKg: 0, program: { goal: "recomp" } };
    expect(goalWeightMet(still, 51)).toBe(false);
    expect(rateToGoal(still, [{ trend: 51 }])).toBeNull();
    expect(goalWeightMet(losing, NaN)).toBe(false);
    expect(rateToGoal(losing, [])).toBe(-0.4);
  });
});

describe("projectGoalDate (Rev1 extraction — same gates as TrendWeight)", () => {
  const NOW = new Date("2026-06-28T10:00:00");
  // 28 days trending 80 → ~78.1 (about −0.07/day raw; EMA lags behind).
  const series = Array.from({ length: 28 }, (_, i) => ({
    date: `2026-06-${String(i + 1).padStart(2, "0")}`,
    trend: Math.round((80 - i * 0.05) * 10) / 10,
  }));

  it("projects an ETA when confident and trending toward the goal", () => {
    const p = projectGoalDate({
      trendSeries: series,
      goalWeight: 75,
      hasProjection: true,
      now: NOW,
    });
    expect(p).not.toBeNull();
    expect(p!.weeks).toBeGreaterThan(0);
    expect(p!.date).toBeTruthy();
  });

  it("suppresses when the confidence gate failed", () => {
    expect(
      projectGoalDate({
        trendSeries: series,
        goalWeight: 75,
        hasProjection: false,
        now: NOW,
      })
    ).toBeNull();
  });

  it("suppresses on direction mismatch (trending away from goal)", () => {
    expect(
      projectGoalDate({
        trendSeries: series, // trending DOWN
        goalWeight: 85, // goal is UP
        hasProjection: true,
        now: NOW,
      })
    ).toBeNull();
  });

  it("suppresses a flat trend and ETAs beyond ~2 years", () => {
    const flat = series.map((p) => ({ ...p, trend: 80 }));
    expect(
      projectGoalDate({
        trendSeries: flat,
        goalWeight: 75,
        hasProjection: true,
        now: NOW,
      })
    ).toBeNull();

    const glacial = Array.from({ length: 28 }, (_, i) => ({
      date: `2026-06-${String(i + 1).padStart(2, "0")}`,
      trend: 80 - i * 0.0005,
    }));
    expect(
      projectGoalDate({
        trendSeries: glacial,
        goalWeight: 70,
        hasProjection: true,
        now: NOW,
      })
    ).toBeNull();
  });

  it("suppresses without a goal", () => {
    expect(
      projectGoalDate({
        trendSeries: series,
        goalWeight: undefined,
        hasProjection: true,
        now: NOW,
      })
    ).toBeNull();
  });
});

describe("recentWeeklyRate", () => {
  // Local day keys counted back from a fixed day: no clock reads.
  const END = new Date(2026, 8, 28);
  const day = (n: number) => localDateString(addLocalDays(END, -n));
  const line = (days: number, start: number, perDay: number) =>
    Array.from({ length: days + 1 }, (_, i) => ({
      date: day(days - i),
      trend: start + i * perDay,
    }));

  it("reads the last four weeks of the trend, in kg a week", () => {
    const rate = recentWeeklyRate(line(60, 90, -0.05));
    expect(rate?.kgPerWeek).toBeCloseTo(-0.35);
    expect(rate?.fromDate).toBe(day(RATE_WINDOW_DAYS));
    expect(rate?.toDate).toBe(day(0));
  });

  it("is the recent rate, not the history's average", () => {
    // Six weeks gaining, then four losing.
    const gaining = line(70, 80, 0.05).slice(0, 43);
    const peak = gaining[gaining.length - 1].trend;
    const losing = Array.from({ length: 28 }, (_, i) => ({
      date: day(27 - i),
      trend: peak - (i + 1) * 0.06,
    }));
    const rate = recentWeeklyRate([...gaining, ...losing]);
    expect(rate!.kgPerWeek).toBeLessThan(0);
  });

  it("uses the whole history when it is shorter than the window", () => {
    const rate = recentWeeklyRate(line(14, 80, -0.1));
    expect(rate?.fromDate).toBe(day(14));
    expect(rate?.kgPerWeek).toBeCloseTo(-0.7);
  });

  it("has no rate from one day", () => {
    expect(recentWeeklyRate([{ date: day(0), trend: 80 }])).toBeNull();
  });
});

describe("the goal projection reads the recent rate", () => {
  const END = new Date(2026, 8, 28);
  const day = (n: number) => localDateString(addLocalDays(END, -n));

  it("projects toward a goal the last month is heading for, after a year going the other way", () => {
    // 300 days gaining 0.02 kg a day, then 28 days losing 0.05 a day:
    // the history's average is still up, the trend now is down.
    const series = [
      ...Array.from({ length: 300 }, (_, i) => ({
        date: day(327 - i),
        trend: 75 + i * 0.02,
      })),
      ...Array.from({ length: 28 }, (_, i) => ({
        date: day(27 - i),
        trend: 81 - (i + 1) * 0.05,
      })),
    ];
    const p = projectGoalDate({
      trendSeries: series,
      goalWeight: 76,
      hasProjection: true,
      now: END,
    });
    expect(p).not.toBeNull();
    // 3.6 kg to go at 0.35 kg a week is about ten weeks.
    expect(p!.weeks).toBeGreaterThanOrEqual(9);
    expect(p!.weeks).toBeLessThanOrEqual(11);
  });
});

describe("weeklyWeightAverages", () => {
  const TODAY = new Date(2026, 8, 30); // a Wednesday
  const MONDAY = startOfLocalWeek(TODAY);
  const on = (weeksBack: number, dayOfWeek: number, actual: number) => ({
    date: localDateString(addLocalDays(MONDAY, -7 * weeksBack + dayOfWeek)),
    actual,
  });

  it("averages each Monday week's weigh-ins, newest first", () => {
    const weeks = weeklyWeightAverages(
      [on(1, 0, 82), on(1, 3, 82.4), on(0, 0, 81.9), on(0, 1, 82.1)],
      { today: TODAY }
    );
    expect(weeks.map((w) => w.weekKey)).toEqual([
      localDateString(MONDAY),
      localDateString(addLocalDays(MONDAY, -7)),
    ]);
    expect(weeks[0]).toMatchObject({ weighIns: 2, current: true });
    expect(weeks[0].averageKg).toBeCloseTo(82);
    expect(weeks[0].changeKg).toBeCloseTo(-0.2);
    expect(weeks[1]).toMatchObject({ weighIns: 2, current: false });
  });

  it("leaves out an unweighed week, and makes no change across it", () => {
    const weeks = weeklyWeightAverages([on(3, 2, 84), on(1, 2, 83)], {
      today: TODAY,
    });
    expect(weeks).toHaveLength(2);
    expect(weeks[0].changeKg).toBeNull();
  });

  it("keeps the newest weeks when there are more than asked for", () => {
    const many = Array.from({ length: 9 }, (_, i) => on(i, 1, 80 + i));
    const weeks = weeklyWeightAverages(many, { today: TODAY, limit: 6 });
    expect(weeks).toHaveLength(6);
    expect(weeks[0].averageKg).toBe(80);
  });

  it("ignores a weigh-in that is not a weight", () => {
    const weeks = weeklyWeightAverages([on(0, 0, 82), on(0, 1, 0)], {
      today: TODAY,
    });
    expect(weeks[0]).toMatchObject({ weighIns: 1, averageKg: 82 });
  });
});

describe("currentWeightRate", () => {
  const END = new Date(2026, 8, 28);
  const day = (n: number) => localDateString(addLocalDays(END, -n));
  const daily = (days: number) =>
    Array.from({ length: days + 1 }, (_, i) => ({
      date: day(days - i),
      trend: 85 - i * 0.05,
    }));

  it("gives the recent rate once there is a month of weigh-ins", () => {
    expect(currentWeightRate(daily(40))?.kgPerWeek).toBeCloseTo(-0.35);
  });

  it("gives none before, where a rate would be a few noisy mornings", () => {
    expect(currentWeightRate(daily(20))).toBeNull();
  });
});

describe("goal projections stay anchored to the measured weight", () => {
  const end = new Date(2026, 9, 25, 23, 55);
  const series = Array.from({ length: 29 }, (_, i) => ({
    date: localDateString(addLocalDays(end, i - 28)),
    trend: 82.8 - i * 0.1,
  }));
  const project = (now: Date) =>
    projectGoalDate({
      trendSeries: series,
      goalWeight: 76,
      hasProjection: true,
      now,
    });

  it("does not move the goal date without a new measurement", () => {
    const first = project(end);
    const nextWeek = project(addLocalDays(end, 7));
    expect(first).not.toBeNull();
    expect(nextWeek?.date).toBe(first?.date);
    expect(nextWeek?.weeks).toBe(first!.weeks - 1);
  });

  it("suppresses a historical projection after its date has passed", () => {
    expect(project(addLocalDays(end, 60))).toBeNull();
  });

  it("does not use a measurement dated after the local current day", () => {
    expect(project(addLocalDays(end, -1))).toBeNull();
  });

  it("keeps the calendar estimate stable across local midnight and DST", () => {
    const midnight = addLocalDays(end, 1);
    midnight.setHours(0, 5);
    expect(project(midnight)?.date).toBe(project(end)?.date);
    // Forty calendar days after 25 October, including the autumn clock change.
    expect(project(midnight)?.date).toBe("4 Dec");
  });
});
