import { describe, it, expect } from "vitest";
import {
  bodyLine,
  foodLine,
  goDeeperRows,
  liftingRow,
  runningLine,
  runningSeries,
} from "../goDeeperLines";
import type { TrendRow } from "../trendRows";
import type { LiftProgressRow } from "@/lib/liftProgress";
import type { LiftsMoved } from "@/lib/progressStory";
import type { InsightRun, PaceByKindRow } from "@/lib/runInsights";

/* A figure and its unit stay on one line when the tile wraps. */
const NB = "\u00A0";

const set = { weight: 80, reps: 5, date: "2026-09-01", e1rm: 93 };
const lift = (over: Partial<LiftProgressRow> = {}): LiftProgressRow => ({
  exerciseId: "bench-press",
  name: "Bench Press",
  sessions: 4,
  first: set,
  latest: set,
  series: [],
  days: [],
  direction: "level",
  newBest: null,
  holding: null,
  ...over,
});

/** `up` lifts that went up in the last four weeks, and one that held. */
const moved = (up: number): LiftsMoved => ({
  sinceFirst: false,
  changes: Array.from({ length: up + 1 }, (_, i) => ({
    exerciseId: `lift-${i}`,
    name: `Lift ${i}`,
    before: set,
    now: set,
    direction: i < up ? "up" : "level",
  })),
});

describe("liftingRow", () => {
  const row = (
    progress: LiftProgressRow[],
    {
      up = 0,
      ...over
    }: {
      up?: number;
      countInSummary?: boolean;
      musclesOnTarget?: string | null;
      weeklySets?: number[];
    } = {}
  ) =>
    liftingRow({
      progress,
      moved: moved(up),
      musclesOnTarget: null,
      weeklySets: [],
      ...over,
    });

  it("figures the new bests, and says aloud whose week they are from", () => {
    const one = row([lift({ newBest: set, direction: "up" }), lift()]);
    expect(one).toMatchObject({
      value: "1",
      unit: "best",
      said: "1 new best in the last 7 days",
    });
    const two = row([lift({ newBest: set }), lift({ newBest: set })], {
      musclesOnTarget: "9 of 13 muscles on target",
    });
    expect(two).toMatchObject({
      detail: "9 of 13 muscles on target",
      value: "2",
      unit: "bests",
    });
  });

  it("otherwise figures the lifts going up, with the ones holding beside them", () => {
    // The headline above the tile gives the same number, so an easy last
    // session, which sends a lift's row down, takes nothing off it.
    const some = row(
      [
        lift({ direction: "up" }),
        lift({ direction: "down" }),
        lift({ holding: { best: set, sessionsSince: 4 } }),
      ],
      { up: 2 }
    );
    expect(some).toMatchObject({
      detail: "1 holding",
      value: "2",
      unit: "lifts up",
    });
    expect(row([lift({ direction: "up" })], { up: 1 })).toMatchObject({
      detail: null,
      value: "1",
      unit: "lift up",
    });
  });

  it("shows the improvement count once and preserves separate personal bests", () => {
    const opts = {
      up: 8,
      countInSummary: true,
      musclesOnTarget: "7 of 14 muscles on target",
      weeklySets: [8, 10, 9],
    };
    const plain = row([], opts);
    expect(plain).toMatchObject({
      detail: opts.musclesOnTarget,
      series: opts.weeklySets,
    });
    expect(plain?.value).toBeUndefined();
    expect(
      row([lift({ newBest: set })], { ...opts, musclesOnTarget: null })
    ).toMatchObject({ detail: null, value: "1", unit: "best" });
    expect(row([], { ...opts, countInSummary: false })).toMatchObject({
      value: "8",
      unit: "lifts up",
    });
  });

  it("has nothing to say about level or falling lifts alone", () => {
    expect(row([lift(), lift({ direction: "down" })])).toBeNull();
    expect(row([])).toBeNull();
  });

  it("draws the full weeks' sets once there are three of them", () => {
    const muscles = { musclesOnTarget: "9 of 13 muscles on target" };
    expect(row([], { ...muscles, weeklySets: [30, 40] })!.series).toBe(
      undefined
    );
    expect(row([], { ...muscles, weeklySets: [30, 40, 44] })!.series).toEqual([
      30, 40, 44,
    ]);
  });
});

describe("runningSeries", () => {
  const run = (day: string, avgPace: number, distance = 6000, type = "easy") =>
    ({
      id: day,
      date: day,
      completedAt: new Date(`${day}T08:00:00`),
      distance,
      duration: (distance / 1000) * avgPace,
      avgPace,
      activityType: type,
    }) as unknown as InsightRun;
  const runs = [
    run("2026-12-20", 350),
    run("2026-12-02", 362),
    run("2026-12-11", 356),
    run("2026-12-15", 300, 8000, "tempo"),
    run("2026-10-01", 380),
  ];

  it("draws a faster easy run higher, oldest first, from the range alone", () => {
    expect(runningSeries({ runs, sinceKey: "2026-12-01", easy: true })).toEqual(
      [-362, -356, -350]
    );
  });

  it("draws every run's distance when the line is the longest run", () => {
    expect(
      runningSeries({ runs, sinceKey: "2026-12-01", easy: false })
    ).toEqual([6000, 6000, 8000, 6000]);
  });

  it("draws nothing from two runs", () => {
    expect(
      runningSeries({ runs, sinceKey: "2026-12-11", easy: true })
    ).toBeUndefined();
  });
});

describe("runningLine", () => {
  const easy = (now: number, before: number | null): PaceByKindRow => ({
    kind: "easy",
    runs: 4,
    distanceM: 30_000,
    paceSecPerKm: now,
    previousPaceSecPerKm: before,
  });

  it("says how the easy pace moved, in the reader's unit", () => {
    expect(
      runningLine({ pace: [easy(350, 357)], longest: null, unit: "km" })
    ).toBe(`Easy pace 7${NB}s/km faster`);
    expect(
      runningLine({ pace: [easy(357, 350)], longest: null, unit: "mi" })
    ).toBe(`Easy pace 11${NB}s/mi slower`);
  });

  it("falls back to the longest run without an easy-pace change", () => {
    expect(
      runningLine({
        pace: [easy(350, null)],
        longest: { distanceM: 18_000 },
        unit: "km",
      })
    ).toBe(`Longest run 18.0${NB}km`);
    expect(runningLine({ pace: [], longest: null, unit: "km" })).toBeNull();
  });
});

describe("bodyLine", () => {
  it("states the rate in the reader's unit", () => {
    expect(bodyLine({ kgPerWeek: -0.33, unit: "kg", hideNumber: false })).toBe(
      `Down 0.33${NB}kg a week`
    );
    expect(bodyLine({ kgPerWeek: 0.2, unit: "lbs", hideNumber: false })).toBe(
      `Up 0.44${NB}lbs a week`
    );
    expect(bodyLine({ kgPerWeek: -0.33, unit: "st", hideNumber: false })).toBe(
      `Down 0.73${NB}lb a week`
    );
  });

  it("says only the direction when the number is hidden", () => {
    expect(bodyLine({ kgPerWeek: -0.33, unit: "kg", hideNumber: true })).toBe(
      "Trending down"
    );
    // 0.4 kg over the four weeks is where a steady weight wanders to.
    expect(bodyLine({ kgPerWeek: 0.1, unit: "kg", hideNumber: true })).toBe(
      "Holding steady"
    );
  });

  it("reads a near-flat rate as steady, and no rate as nothing", () => {
    expect(bodyLine({ kgPerWeek: 0.02, unit: "kg", hideNumber: false })).toBe(
      "Holding steady"
    );
    expect(
      bodyLine({ kgPerWeek: null, unit: "kg", hideNumber: false })
    ).toBeNull();
  });
});

describe("foodLine", () => {
  it("counts logged days, and says nothing before the first", () => {
    expect(foodLine({ daysLogged: 26, rangeDays: 30 })).toBe(
      "Logged 26 of 30 days"
    );
    expect(foodLine({ daysLogged: 0, rangeDays: 30 })).toBeNull();
  });
});

describe("goDeeperRows", () => {
  const trend = (over: Partial<TrendRow>): TrendRow => ({
    key: "weight",
    label: "Body weight",
    detail: "Down 1.2 kg since 24 Nov",
    value: "82.2",
    unit: "kg",
    series: [83.4, 82.2],
    color: "teal",
    page: "body",
    ...over,
  });
  const NOTHING = {
    lifting: null,
    running: { line: null },
    bodyLine: null,
    foodLine: null,
    trends: [],
  };

  it("gives each page one row, with its line, its figure and its shape", () => {
    const rows = goDeeperRows({
      ...NOTHING,
      lifting: { detail: "9 of 13 muscles on target", value: "3" },
      running: { line: "Easy pace 7 s/km faster", series: [-357, -350, -349] },
      trends: [
        trend({}),
        trend({ key: "calories", value: "2,248", unit: "kcal", page: "food" }),
        trend({ key: "protein", value: "164", unit: "g", page: "food" }),
        trend({
          key: "prediction",
          label: "10K prediction",
          value: "48:35",
          unit: "10K",
          page: "running",
        }),
      ],
    });
    expect(rows.lifting).toMatchObject({ value: "3" });
    expect(rows.running).toMatchObject({
      detail: "Easy pace 7 s/km faster",
      value: "48:35",
      unit: "10K",
      // A prediction is called one, where there is room to.
      said: "10K prediction 48:35",
      series: [-357, -350, -349],
    });
    expect(rows.body).toMatchObject({ value: "82.2", series: [83.4, 82.2] });
    expect(rows.food).toMatchObject({
      detail: `164${NB}g${NB}protein a${NB}day`,
      value: "2,248",
      said: "2,248 kcal a day",
    });
  });

  it("shows time for a run already featured, without replacing pace or predictions", () => {
    const running = {
      line: null,
      activity: { count: 1, days: 30, seconds: 1800 },
    };
    const row = goDeeperRows({ ...NOTHING, running }).running;
    expect(row).toEqual({
      detail: `1 run in 30${NB}days`,
      value: "30",
      unit: "min",
    });
    expect(
      goDeeperRows({
        ...NOTHING,
        running: { ...running, activity: { count: 2, days: 7, seconds: 3750 } },
      }).running
    ).toMatchObject({ detail: `2 runs in 7${NB}days`, value: "1 h 3 min" });
    expect(
      goDeeperRows({
        ...NOTHING,
        running: { ...running, line: "Easy pace 5 s/km faster" },
      }).running?.detail
    ).toBe("Easy pace 5 s/km faster");
    expect(
      goDeeperRows({
        ...NOTHING,
        running,
        trends: [
          trend({
            key: "prediction",
            label: "10K prediction",
            value: "48:35",
            unit: "10K",
            page: "running",
          }),
        ],
      }).running?.detail
    ).toBe("10K prediction");
  });

  it("calls a prediction one on the row when it is all there is", () => {
    const rows = goDeeperRows({
      ...NOTHING,
      trends: [
        trend({
          key: "prediction",
          label: "5K prediction",
          value: "23:18",
          unit: "5K",
          page: "running",
        }),
      ],
    });
    expect(rows.running).toMatchObject({
      detail: "5K prediction",
      unit: "5K",
      said: "5K prediction 23:18",
    });
  });

  it("falls back to the page's own line, and leaves out what it cannot say", () => {
    expect(
      goDeeperRows({ ...NOTHING, bodyLine: "Down 0.33 kg a week" })
    ).toEqual({ body: { detail: "Down 0.33 kg a week" } });
  });
});
