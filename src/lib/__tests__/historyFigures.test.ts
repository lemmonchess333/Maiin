import { describe, expect, it } from "vitest";
import {
  historyRange,
  liftFigures,
  liftingPageFigures,
  nutritionFigures,
  periodSummaryFigures,
  runRecordRows,
  weeklySetCounts,
  type RunRecordRow,
} from "../historyFigures";
import { addLocalDays, localDateString, parseLocalDate } from "../dateHelpers";
import type { Workout, WorkoutExercise } from "../savedWorkouts";
import { formatDayMonth } from "@/utils/formatters";
import { MUSCLE_GROUPS } from "../reviewWeek";
import { liftsMoved } from "../progressStory";
import { runPlacings } from "../runPlacings";

/**
 * Analytics' figures, called with sessions, a range and a join day. Every
 * case reads its window from `historyRange` at a fixed moment, so nothing
 * here depends on the clock the suite runs under.
 */

/* A Wednesday afternoon, so a window that leaned on the weekday or on the
   time of day would show. */
const NOW = new Date(2026, 8, 16, 14, 30, 0);
const key = (daysAgo: number) => localDateString(addLocalDays(NOW, -daysAgo));
const range30 = (createdAt?: unknown) =>
  historyRange(30, { createdAt, now: NOW });
/** A profile's `createdAt` as Firestore returns it. */
const createdDaysAgo = (daysAgo: number) => ({
  toMillis: () => addLocalDays(NOW, -daysAgo).getTime() + 9 * 3_600_000,
});

function exercise(
  name: string,
  sets: [weightKg: number, reps: number, type?: string][],
  extra: Partial<WorkoutExercise> = {}
): WorkoutExercise {
  return {
    exerciseId: "",
    exerciseName: name,
    category: "",
    caloriesBurned: 0,
    sets: sets.map(([weightKg, reps, type], i) => ({
      setNumber: i + 1,
      weightKg,
      reps,
      ...(type ? { type } : {}),
    })),
    ...extra,
  };
}

const bench = (weightKg: number, reps = 5) =>
  exercise("Bench Press", [[weightKg, reps]], { exerciseId: "bench-press" });

function workout(
  daysAgo: number,
  exercises: WorkoutExercise[] = [bench(100)]
): Pick<Workout, "date" | "exercises"> {
  return { date: key(daysAgo), exercises };
}

function run(
  id: string,
  {
    daysAgo,
    km,
    pace,
    at = [7, 0],
    type = "easy",
    ...extra
  }: {
    daysAgo: number;
    km: number;
    /** Seconds per kilometre. */
    pace: number;
    /** Finish time on the run's day, or the day after with `nextDay`. */
    at?: [number, number];
    type?: string;
    /** Where it was run: "treadmill" (Pgm8). */
    place?: string;
    nextDay?: boolean;
    savedAnyway?: boolean;
    /** Its saved best efforts, metres and seconds. */
    bestEfforts?: { distance: number; time: number }[];
    /** Each whole kilometre's seconds. */
    kmSplitSeconds?: number[];
  }
) {
  const day = addLocalDays(NOW, -daysAgo);
  const finished = extra.nextDay ? addLocalDays(day, 1) : day;
  return {
    id,
    date: localDateString(day),
    completedAt: new Date(
      finished.getFullYear(),
      finished.getMonth(),
      finished.getDate(),
      at[0],
      at[1]
    ),
    distance: km * 1000,
    duration: km * pace,
    avgPace: pace,
    activityType: type,
    ...(extra.place ? { place: extra.place } : {}),
    ...(extra.savedAnyway ? { savedAnyway: true } : {}),
    ...(extra.bestEfforts ? { bestEfforts: extra.bestEfforts } : {}),
    ...(extra.kmSplitSeconds ? { kmSplitSeconds: extra.kmSplitSeconds } : {}),
  };
}

describe("historyRange", () => {
  it("is the range's dates, ending today, and the same span before it", () => {
    const range = range30();
    expect(range.sinceKey).toBe(key(29));
    expect(range.prevSinceKey).toBe(key(59));
    expect(range.todayKey).toBe(key(0));
  });

  it("gives Last 30 days and New the same days for every record", () => {
    const range = range30();
    expect(range.recentSinceKey).toBe(key(29));
    expect(range.newSinceKey).toBe(key(7));
  });

  it("is the whole range while the account's age is unknown", () => {
    // `createdAt` is a pending server stamp until the first round-trip.
    const range = range30({});
    expect(range.startKey).toBeNull();
    expect(range.joinedInRange).toBe(false);
    expect(range.accountDays).toBe(30);
  });

  it("is the days an account younger than the range has had", () => {
    const range = range30(createdDaysAgo(9));
    expect(range.startKey).toBe(key(9));
    expect(range.joinedInRange).toBe(true);
    expect(range.accountDays).toBe(10);
  });

  it("is the whole range for an account exactly as old as it, with nothing before it", () => {
    // It began on the range's first day: every day of the range before is
    // from before the account, so there is nothing to compare with yet.
    const range = range30(createdDaysAgo(29));
    expect(range.joinedInRange).toBe(true);
    expect(range.accountDays).toBe(30);
    expect(range.prevSinceKey < range.startKey!).toBe(true);
  });

  it("compares once the range before has the account's first day in it", () => {
    const range = range30(createdDaysAgo(30));
    expect(range.joinedInRange).toBe(false);
    expect(range.accountDays).toBe(30);
    expect(range.sinceKey > range.startKey!).toBe(true);
  });

  it("counts an account stamped ahead of this device's clock as one day old", () => {
    const range = range30(createdDaysAgo(-2));
    expect(range.joinedInRange).toBe(true);
    expect(range.accountDays).toBe(1);
  });
});

describe("a range admits exactly its dates", () => {
  it.each([7, 30, 90, 180, 365])(
    "%i days, for lifts and food alike",
    (days) => {
      const range = historyRange(days, { now: NOW });
      const dates = Array.from({ length: days + 3 }, (_, i) => i);
      expect(
        liftFigures(
          dates.map((d) => workout(d)),
          range
        ).liftCount
      ).toBe(days);
      expect(
        nutritionFigures(
          dates.map((d) => ({ date: key(d), totalCalories: 2000 })),
          range
        ).daysLogged
      ).toBe(days);
    }
  );
});

describe("liftFigures", () => {
  it("counts the range's sessions and kilograms, and the range before's", () => {
    const figures = liftFigures(
      [
        workout(0, [bench(100)]),
        workout(29, [bench(80)]),
        workout(30, [bench(60)]),
        workout(59, [bench(60)]),
        workout(60, [bench(60)]),
      ],
      range30()
    );
    expect(figures.liftCount).toBe(2);
    expect(figures.liftVolume).toBe(100 * 5 + 80 * 5);
    expect(figures.prevLiftCount).toBe(2);
    expect(figures.prevLiftVolume).toBe(60 * 5 * 2);
  });

  it("takes Last 30 days' records from the range's 30 dates", () => {
    const figures = liftFigures(
      [workout(30, [bench(120)]), workout(29, [bench(100)])],
      range30()
    );
    expect(figures.recentLiftPRs.map((r) => [r.weight, r.date])).toEqual([
      [100, key(29)],
    ]);
    expect(figures.lifetimePRs.map((r) => r.weight)).toEqual([120]);
  });

  it("says New for a best set in the last week, and only an all-time one", () => {
    const thisWeek = liftFigures([workout(7, [bench(100)])], range30());
    expect(thisWeek.lifetimePRs[0].isNew).toBe(true);
    expect(thisWeek.recentLiftPRs[0].isNew).toBe(true);

    const lastWeek = liftFigures([workout(8, [bench(100)])], range30());
    expect(lastWeek.lifetimePRs[0].isNew).toBe(false);

    // The best of the last 30 days, under an older, heavier set.
    const underOlder = liftFigures(
      [workout(40, [bench(110)]), workout(2, [bench(100)])],
      range30()
    );
    expect(underOlder.recentLiftPRs[0]).toMatchObject({
      weight: 100,
      isNew: false,
    });
  });
});

describe("liftingPageFigures", () => {
  it("counts the range's working sets by the tally's rule", () => {
    const range = range30();
    const workouts = [
      workout(1, [
        exercise(
          "Bench Press",
          [
            [40, 10, "warmup"],
            [100, 5],
            [100, 0],
          ],
          { exerciseId: "bench-press" }
        ),
      ]),
      workout(40, [bench(100)]),
    ];
    const page = liftingPageFigures(workouts, range, { bins: [] });
    // The warm-up and the set with no reps are left out.
    expect(page.sets).toBe(1);
  });

  /* Hist7 call 3: the muscle card's states. NOW is a Wednesday; its week
     began on Monday the 14th. */
  it("counts the muscles trained so far before the first full week", () => {
    const page = liftingPageFigures(
      [workout(1, [bench(100)]), workout(0, [bench(100)])],
      range30(),
      { bins: [] }
    );
    expect(page.muscleWeeks).toBe(0);
    expect(page.muscleFirstWeek).toBe(false);
    expect(page.musclesSoFar.find((m) => m.muscle === "Chest")).toEqual({
      muscle: "Chest",
      sets: 2,
    });
  });

  it("names the muscle no target was judged of, as the review counts it", () => {
    // A week with no room for abs has no floor for them, and none were done.
    const none = { mv: 0, low: 0, high: 20 };
    const page = liftingPageFigures([workout(9, [bench(100)])], range30(), {
      bins: [],
      targets: new Map([["Abs", none]]),
    });
    expect(page.muscles.map((m) => m.muscle)).not.toContain("Abs");
    expect(page.musclesNoTarget).toEqual(["Abs"]);
    expect(page.muscles.length + page.musclesNoTarget.length).toBe(
      MUSCLE_GROUPS
    );
  });

  it("counts the lifts up over four weeks, whatever range is chosen", () => {
    // Progress has no range to choose, and its count is this one.
    const workouts = [
      workout(80, [bench(100)]),
      workout(45, [bench(100)]),
      workout(40, [bench(100)]),
      workout(12, [bench(105)]),
      workout(5, [bench(105)]),
    ];
    for (const days of [7, 30, 90]) {
      const { moved } = liftingPageFigures(
        workouts,
        historyRange(days, { now: NOW }),
        { bins: [] }
      );
      expect(moved).toEqual(liftsMoved(workouts, key(0)));
      expect(moved.changes).toMatchObject([{ direction: "up" }]);
    }
  });

  it("settles over the person's first full week, and only theirs", () => {
    // The first session on Monday the 7th: one full week, the first.
    const first = liftingPageFigures([workout(9), workout(2)], range30(), {
      bins: [],
    });
    expect(first.muscleWeeks).toBe(1);
    expect(first.muscleFirstWeek).toBe(true);
    expect(first.musclesSoFar).toEqual([]);

    // A one-week range is one full week too, but not a first one for
    // someone who has lifted for two months.
    const veteran = liftingPageFigures(
      [workout(60), workout(9), workout(2)],
      historyRange(7, { now: NOW }),
      { bins: [] }
    );
    expect(veteran.muscleWeeks).toBe(1);
    expect(veteran.muscleFirstWeek).toBe(false);
  });
});

describe("nutritionFigures", () => {
  const meals = (daysAgo: number[]) =>
    daysAgo.map((d) => ({
      date: key(d),
      totalCalories: 2000,
      totalProtein: 150,
    }));

  it("counts a young account's days out of the days it has had", () => {
    const figures = nutritionFigures(
      meals([0, 1, 2, 3, 5, 6, 8, 9]),
      range30(createdDaysAgo(9))
    );
    expect(figures.daysLogged).toBe(8);
    expect(figures.days).toBe(10);
    expect(figures.adherence).toBe(80);
  });

  it("counts an older account's days out of the range", () => {
    const figures = nutritionFigures(
      meals([0, 1, 2, 3, 5, 6, 8, 9]),
      range30()
    );
    expect(figures.days).toBe(30);
    expect(figures.adherence).toBe(Math.round((8 / 30) * 100));
  });

  it("counts a day logged before sign-up as one of the days", () => {
    // Joined yesterday, and logged a day from three days before that too.
    const figures = nutritionFigures(
      meals([0, 1, 4]),
      range30(createdDaysAgo(1))
    );
    expect(figures.daysLogged).toBe(3);
    expect(figures.days).toBe(5);
    expect(figures.daysLogged).toBeLessThanOrEqual(figures.days);
  });

  it("averages the days logged, not the days in the range", () => {
    const figures = nutritionFigures(
      [
        { date: key(0), totalCalories: 1000 },
        { date: key(0), totalCalories: 1000 },
        { date: key(3), totalCalories: 1800 },
        { date: key(31), totalCalories: 3000 },
      ],
      range30()
    );
    // Today's 2,000 so far is a day logged and in no figure yet.
    expect(figures.daysLogged).toBe(2);
    expect(figures.avgCalories).toBe(1800);
    expect(figures.prevAvgCalories).toBe(3000);
    expect(figures.caloriesSparkline).toEqual([1800]);
  });

  it("counts today when it is the only day there is", () => {
    const figures = nutritionFigures(
      [{ date: key(0), totalCalories: 1400 }],
      range30()
    );
    expect(figures.avgCalories).toBe(1400);
    expect(figures.caloriesSparkline).toEqual([1400]);
  });

  it("counts and averages food days only: a day short of 800 kcal is neither", () => {
    const figures = nutritionFigures(
      [
        { date: key(1), totalCalories: 2200, totalProtein: 160 },
        // A coffee and nothing else: not a day of eating.
        { date: key(2), totalCalories: 120, totalProtein: 4 },
        { date: key(3), totalCalories: 799 },
        { date: key(4), totalCalories: 800, totalProtein: 40 },
      ],
      range30()
    );
    expect(figures.daysLogged).toBe(2);
    expect(figures.avgCalories).toBe(1500);
    expect(figures.avgProtein).toBe(100);
  });

  it("compares with the range before only when both are well logged", () => {
    const both = meals([
      ...Array.from({ length: 20 }, (_, i) => i),
      ...Array.from({ length: 20 }, (_, i) => 30 + i),
    ]);
    expect(nutritionFigures(both, range30()).showDelta).toBe(true);
    const thinBefore = meals([
      ...Array.from({ length: 20 }, (_, i) => i),
      ...Array.from({ length: 10 }, (_, i) => 30 + i),
    ]);
    expect(nutritionFigures(thinBefore, range30()).showDelta).toBe(false);
  });
});

describe("runRecordRows", () => {
  const rows = (runs: ReturnType<typeof run>[]) =>
    runRecordRows(runs, range30(), "km");
  const row = (list: RunRecordRow[], label: string) =>
    list.find((r) => r.label === label);

  it("takes Last 30 days by the day each run belongs to", () => {
    // Finished on the evening before the range: inside the last 30 × 24
    // hours, and not on one of the range's 30 dates.
    const records = rows([
      run("before", { daysAgo: 30, km: 12, pace: 330, at: [20, 0] }),
      run("inside", { daysAgo: 29, km: 6, pace: 340 }),
    ]);
    expect(row(records.recent30d, "Longest run")?.runId).toBe("inside");
    expect(row(records.lifetime, "Longest run")?.runId).toBe("before");
  });

  it("says New for the last week by day, as a lift does", () => {
    const records = rows([
      run("week", { daysAgo: 7, km: 6, pace: 300, at: [9, 0] }),
      run("older", { daysAgo: 8, km: 8, pace: 330, at: [23, 0] }),
    ]);
    expect(row(records.lifetime, "Best pace")).toMatchObject({
      runId: "week",
      isNew: true,
    });
    // Started the day before the week, finished just inside it.
    const overMidnight = rows([
      run("midnight", {
        daysAgo: 8,
        km: 3,
        pace: 280,
        at: [0, 20],
        nextDay: true,
      }),
    ]);
    expect(row(overMidnight.lifetime, "Best pace")?.isNew).toBe(false);
    expect(row(records.lifetime, "Longest run")).toMatchObject({
      runId: "older",
      isNew: false,
    });
  });

  it("says New on a recent row only when it is the all-time record", () => {
    const records = rows([
      run("fast", { daysAgo: 40, km: 5, pace: 290 }),
      run("recent", { daysAgo: 2, km: 15, pace: 320 }),
    ]);
    expect(row(records.recent30d, "Best pace")).toMatchObject({
      runId: "recent",
      isNew: false,
    });
    // The longest run ever, set this week.
    expect(row(records.recent30d, "Longest run")).toMatchObject({
      runId: "recent",
      isNew: true,
    });
  });

  it("dates a record by the run's day, not the day it finished", () => {
    const records = rows([
      run("late", { daysAgo: 6, km: 5, pace: 300, at: [0, 20], nextDay: true }),
    ]);
    expect(row(records.lifetime, "Best pace")?.date).toBe(
      formatDayMonth(parseLocalDate(key(6)))
    );
  });

  it("keeps typed distances apart from measured ones", () => {
    const records = rows([
      run("road", { daysAgo: 3, km: 5, pace: 320 }),
      run("belt", { daysAgo: 4, km: 3, pace: 280, type: "treadmill" }),
    ]);
    expect(row(records.lifetime, "Best pace")?.runId).toBe("road");
    expect(row(records.indoor, "Best pace")?.runId).toBe("belt");
    expect(records.hasAnyIndoor).toBe(true);
  });

  it("keeps a planned run done on the treadmill with the typed ones (Pgm8)", () => {
    // Its type is the plan's, "long"; the treadmill is where it was run.
    const records = rows([
      run("road", { daysAgo: 3, km: 5, pace: 320 }),
      run("belt", {
        daysAgo: 4,
        km: 8,
        pace: 290,
        type: "long",
        place: "treadmill",
      }),
    ]);
    expect(row(records.lifetime, "Best pace")?.runId).toBe("road");
    expect(row(records.lifetime, "Longest run")?.runId).toBe("road");
    expect(row(records.indoor, "Best pace")?.runId).toBe("belt");
  });

  it("sets no indoor record from a run saved anyway", () => {
    const records = rows([
      run("flagged", {
        daysAgo: 3,
        km: 5,
        pace: 200,
        type: "manual",
        savedAnyway: true,
      }),
      run("belt", { daysAgo: 4, km: 3, pace: 300, type: "treadmill" }),
    ]);
    expect(row(records.indoor, "Best pace")?.runId).toBe("belt");
  });

  it("holds an indoor run under a kilometre as the longest, not a pace", () => {
    // Under a kilometre, a whole-run pace is not a record; the longest
    // indoor run is one, since its finish screen can call it the longest
    // run yet (App1 Q15).
    const records = rows([
      run("warm-up", { daysAgo: 3, km: 0.8, pace: 330, type: "treadmill" }),
    ]);
    expect(records.hasAnyIndoor).toBe(true);
    expect(row(records.indoor, "Best pace")?.value).toBe("--");
    expect(row(records.indoor, "Longest run")?.runId).toBe("warm-up");
  });

  it("has no indoor card without an indoor run that counts", () => {
    const records = rows([
      run("road", { daysAgo: 3, km: 5, pace: 320 }),
      run("flagged", {
        daysAgo: 4,
        km: 8,
        pace: 300,
        type: "treadmill",
        savedAnyway: true,
      }),
    ]);
    expect(records.hasAnyIndoor).toBe(false);
  });

  it("keeps the longest treadmill run on the indoor card (App1 Q15)", () => {
    // A treadmill half is the longest run yet on its finish screen, which
    // compares it with every run; the outdoor card keeps its own.
    const records = rows([
      run("road", { daysAgo: 9, km: 12, pace: 320 }),
      run("belt", { daysAgo: 2, km: 21.1, pace: 330, type: "treadmill" }),
    ]);
    expect(row(records.lifetime, "Longest run")?.runId).toBe("road");
    expect(row(records.indoor, "Longest run")).toMatchObject({
      runId: "belt",
      value: "21.1 km",
      isNew: true,
    });
  });

  it("lists the fastest 1K, 5K and 10K, from saved efforts or splits (App1 Q15)", () => {
    const records = rows([
      // Saved before best efforts were kept: its splits stand in.
      run("old", {
        daysAgo: 40,
        km: 10,
        pace: 300,
        kmSplitSeconds: Array.from({ length: 10 }, () => 300),
      }),
      run("recent", {
        daysAgo: 3,
        km: 6,
        pace: 290,
        bestEfforts: [
          { distance: 1000, time: 270 },
          { distance: 5000, time: 1450 },
        ],
        kmSplitSeconds: [290, 290, 290, 290, 290, 290],
      }),
    ]);
    expect(
      records.lifetime.filter((r) => r.label.startsWith("Fastest"))
    ).toEqual([
      {
        label: "Fastest 1K",
        print: { meters: 1000, seconds: 270, previousSeconds: 300 },
        value: "4:30",
        date: formatDayMonth(parseLocalDate(key(3))),
        dayKey: key(3),
        isNew: true,
        runId: "recent",
        // Your top three (Run29): the 2nd under it, a row of its own.
        runnersUp: [
          {
            place: 2,
            label: "1K",
            value: "5:00",
            date: formatDayMonth(parseLocalDate(key(40))),
            runId: "old",
          },
        ],
      },
      {
        label: "Fastest 5K",
        print: { meters: 5000, seconds: 1450, previousSeconds: 1500 },
        value: "24:10",
        date: formatDayMonth(parseLocalDate(key(3))),
        dayKey: key(3),
        isNew: true,
        runId: "recent",
        runnersUp: [
          {
            place: 2,
            label: "5K",
            value: "25:00",
            date: formatDayMonth(parseLocalDate(key(40))),
            runId: "old",
          },
        ],
      },
      {
        label: "Fastest 10K",
        print: { meters: 10000, seconds: 3000 },
        value: "50:00",
        date: formatDayMonth(parseLocalDate(key(40))),
        dayKey: key(40),
        isNew: false,
        runId: "old",
      },
    ]);
    // The last 30 days hold no 10K, so no row for one.
    expect(
      records.recent30d
        .filter((r) => r.label.startsWith("Fastest"))
        .map((r) => [r.label, r.runId])
    ).toEqual([
      ["Fastest 1K", "recent"],
      ["Fastest 5K", "recent"],
    ]);
    // Treadmill runs time nothing.
    expect(records.indoor.some((r) => r.label.startsWith("Fastest"))).toBe(
      false
    );
  });

  it("lists your 2nd and 3rd fastest under a Fastest row, all-time only (Run29)", () => {
    const fiveK = (time: number) => [{ distance: 5000, time }];
    const records = rows([
      run("a", { daysAgo: 20, km: 5, pace: 310, bestEfforts: fiveK(1550) }),
      run("b", { daysAgo: 15, km: 5, pace: 300, bestEfforts: fiveK(1500) }),
      // Level with a: the earlier keeps the place.
      run("c", { daysAgo: 10, km: 5, pace: 310, bestEfforts: fiveK(1550) }),
      run("d", { daysAgo: 5, km: 5, pace: 320, bestEfforts: fiveK(1600) }),
      // A treadmill 5K is faster and places nowhere.
      run("t", {
        daysAgo: 2,
        km: 5,
        pace: 250,
        place: "treadmill",
        bestEfforts: fiveK(1250),
      }),
    ]);
    const fastest = row(records.lifetime, "Fastest 5K");
    expect(fastest?.runId).toBe("b");
    expect(
      fastest?.runnersUp?.map((up) => [up.place, up.runId, up.value])
    ).toEqual([
      [2, "a", "25:50"],
      [3, "c", "25:50"],
    ]);
    expect(row(records.recent30d, "Fastest 5K")?.runnersUp).toBeUndefined();
    // One 5K is a Fastest row with nothing under it.
    expect(
      row(
        rows([
          run("x", { daysAgo: 4, km: 5, pace: 300, bestEfforts: fiveK(1500) }),
        ]).lifetime,
        "Fastest 5K"
      )?.runnersUp
    ).toBeUndefined();
  });

  it("gives a tie at the fastest to the earlier run, fed newest first (Run29)", () => {
    const fiveK = (time: number) => [{ distance: 5000, time }];
    const older = run("older", {
      daysAgo: 20,
      km: 5,
      pace: 300,
      bestEfforts: fiveK(1500),
    });
    const newer = run("newer", {
      daysAgo: 10,
      km: 5,
      pace: 300,
      bestEfforts: fiveK(1500),
    });
    const slow = run("slow", {
      daysAgo: 5,
      km: 5,
      pace: 320,
      bestEfforts: fiveK(1600),
    });
    // Newest first, as a live read hands them: the order must not decide.
    const fastest = row(rows([slow, newer, older]).lifetime, "Fastest 5K");
    expect(fastest?.runId).toBe("older");
    expect(fastest?.runnersUp?.map((up) => [up.place, up.runId])).toEqual([
      [2, "newer"],
      [3, "slow"],
    ]);
    // The later run's page says the same: its 2nd best.
    expect(
      runPlacings(
        { ...newer, place: null },
        [slow, newer, older].map((r) => ({ ...r, place: null }))
      )[0]?.place
    ).toBe(2);
  });

  it("says New on a recent fastest time only when it is the fastest ever", () => {
    const records = rows([
      run("fast", {
        daysAgo: 40,
        km: 5,
        pace: 290,
        bestEfforts: [{ distance: 5000, time: 1400 }],
      }),
      run("recent", {
        daysAgo: 2,
        km: 5,
        pace: 300,
        bestEfforts: [{ distance: 5000, time: 1480 }],
      }),
    ]);
    expect(row(records.recent30d, "Fastest 5K")).toMatchObject({
      runId: "recent",
      isNew: false,
    });
    expect(row(records.lifetime, "Fastest 5K")).toMatchObject({
      runId: "fast",
      value: "23:20",
    });
  });

  it("knows when no outdoor run falls in the last 30 days", () => {
    const records = rows([run("old", { daysAgo: 45, km: 5, pace: 300 })]);
    expect(records.hasAnyRecent).toBe(false);
    expect(row(records.lifetime, "Best pace")?.runId).toBe("old");
  });
});

describe("periodSummaryFigures", () => {
  /* 30 days back from Wednesday 16 Sep is Tuesday 18 Aug; the first bar is
     the week of Monday 17 Aug. */
  const range = range30();
  const firstBarDay = 30;

  it("gives the first bar the whole week it names", () => {
    const early = run("early", { daysAgo: firstBarDay, km: 5, pace: 300 });
    const figures = periodSummaryFigures({
      range,
      workouts: [workout(firstBarDay, [bench(100)])],
      windowRuns: [],
      allRuns: [early],
      allRunsKnown: true,
    });
    expect(figures.granularity).toBe("weekly");
    expect(figures.bins[0]).toMatchObject({
      key: key(firstBarDay),
      lifts: 1,
      runs: 1,
      volumeKg: 500,
      distanceM: 5000,
    });
  });

  it("counts the window's run read inside the window", () => {
    // The figures above the bars come from the window's read; the bars
    // agree with them.
    const figures = periodSummaryFigures({
      range,
      workouts: [],
      windowRuns: [run("window", { daysAgo: 1, km: 5, pace: 300 })],
      allRuns: [run("every", { daysAgo: 1, km: 9, pace: 300 })],
      allRunsKnown: true,
    });
    const current = figures.bins.find((b) => b.current);
    expect(current?.distanceM).toBe(5000);
  });

  it("counts the range before's runs by the day they belong to", () => {
    const figures = periodSummaryFigures({
      range,
      workouts: [],
      windowRuns: [],
      allRuns: [
        run("first", { daysAgo: 59, km: 5, pace: 300 }),
        // Started on the range before's last day, finished on the range's
        // first.
        run("late", {
          daysAgo: 30,
          km: 4,
          pace: 300,
          at: [0, 15],
          nextDay: true,
        }),
        run("earlier", { daysAgo: 60, km: 7, pace: 300 }),
        run("flagged", { daysAgo: 40, km: 3, pace: 300, savedAnyway: true }),
      ],
      allRunsKnown: true,
    });
    expect(figures.prevRunCount).toBe(2);
    expect(figures.prevRunM).toBe(9000);
  });

  it("does not claim the range before had no runs while it is unknown", () => {
    const figures = periodSummaryFigures({
      range,
      workouts: [],
      windowRuns: [],
      allRuns: [],
      allRunsKnown: false,
    });
    expect(figures.prevRunCount).toBeNull();
    expect(figures.prevRunM).toBeNull();
  });
});

describe("future-dated entries do not count as completed history", () => {
  it("caps lift figures, records, sets and muscle volume at today", () => {
    const current = [workout(0), workout(1)];
    const future = [...current, workout(-1, [bench(200)])];
    expect(liftFigures(future, range30())).toEqual(
      liftFigures(current, range30())
    );
    expect(liftingPageFigures(future, range30(), { bins: [] })).toEqual(
      liftingPageFigures(current, range30(), { bins: [] })
    );
  });

  it("excludes prelogged meals from averages, sparklines and adherence", () => {
    const range = historyRange(7, { now: NOW });
    const current = Array.from({ length: 7 }, (_, i) => ({
      date: key(i),
      totalCalories: 2000,
      totalProtein: 100,
    }));
    const future = [
      ...current,
      { date: key(-1), totalCalories: 4000, totalProtein: 200 },
    ];
    const figures = nutritionFigures(future, range);
    expect(figures).toEqual(nutritionFigures(current, range));
    expect(figures.adherence).toBe(100);
  });

  it("does not add tomorrow's lifts or runs to the current week's bar", () => {
    const base = {
      range: range30(),
      workouts: [workout(0)],
      windowRuns: [run("today", { daysAgo: 0, km: 5, pace: 300 })],
      allRuns: [],
      allRunsKnown: true,
    };
    expect(
      periodSummaryFigures({
        ...base,
        workouts: [...base.workouts, workout(-1)],
        windowRuns: [
          ...base.windowRuns,
          run("tomorrow", { daysAgo: -1, km: 10, pace: 300 }),
        ],
      })
    ).toEqual(periodSummaryFigures(base));
  });
});

it("keeps future outdoor and indoor runs out of records", () => {
  const completed = [run("completed", { daysAgo: 1, km: 5, pace: 300 })];
  const future = [
    run("future-outdoor", { daysAgo: -1, km: 20, pace: 200 }),
    run("future-indoor", { daysAgo: -1, km: 10, pace: 200, type: "treadmill" }),
  ];
  expect(runRecordRows([...completed, ...future], range30(), "km")).toEqual(
    runRecordRows(completed, range30(), "km")
  );
  expect(runRecordRows(future, range30(), "km").hasAnyRecent).toBe(false);
  expect(runRecordRows(future, range30(), "km").hasAnyIndoor).toBe(false);
});

describe("weeklySetCounts, the shape of Progress's Lifting row", () => {
  // Monday 14 September starts the week of NOW, two days before it.
  const three = exercise("Bench Press", [
    [100, 5],
    [100, 5],
    [60, 8, "warmup"],
  ]);

  it("counts the working sets of each full week, oldest first, and leaves this week out", () => {
    const counts = weeklySetCounts(
      [
        workout(1, [three]), // this week
        workout(3, [three]), // last week
        workout(5, [three]),
        workout(17, [three]), // three weeks ago
      ],
      key(0)
    );
    // The empty week between is a week not trained, so it is drawn.
    expect(counts).toEqual([2, 0, 4]);
  });

  it("starts at the first session, and goes back eight weeks at most", () => {
    expect(weeklySetCounts([], key(0))).toEqual([]);
    expect(weeklySetCounts([workout(1, [three])], key(0))).toEqual([]);
    const long = Array.from({ length: 20 }, (_, week) =>
      workout(3 + week * 7, [three])
    );
    expect(weeklySetCounts(long, key(0))).toHaveLength(8);
  });
});
