import { describe, it, expect } from "vitest";
import {
  bodyLine,
  foodLine,
  goDeeperLines,
  goDeeperRows,
  liftingLine,
  runningLine,
} from "../goDeeperLines";
import type { TrendRow } from "../trendRows";
import type { LiftProgressRow } from "@/lib/liftProgress";
import type { PaceByKindRow } from "@/lib/runInsights";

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

describe("liftingLine", () => {
  it("leads with this week's new bests", () => {
    expect(liftingLine([lift({ newBest: set, direction: "up" }), lift()])).toBe(
      "1 new best in the last 7\u00A0days"
    );
    expect(liftingLine([lift({ newBest: set }), lift({ newBest: set })])).toBe(
      "2 new bests in the last 7\u00A0days"
    );
  });

  it("otherwise counts the lifts going up and the ones holding", () => {
    expect(
      liftingLine([
        lift({ direction: "up" }),
        lift({ direction: "up" }),
        lift({ holding: { best: set, sessionsSince: 4 }, direction: "up" }),
      ])
    ).toBe("2 lifts up · 1 holding");
    expect(liftingLine([lift({ direction: "up" })])).toBe("1 lift up");
  });

  it("has nothing to say about level or falling lifts alone", () => {
    expect(liftingLine([lift(), lift({ direction: "down" })])).toBeNull();
    expect(liftingLine([])).toBeNull();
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

describe("foodLine and the set of lines", () => {
  it("counts logged days, and says nothing before the first", () => {
    expect(foodLine({ daysLogged: 26, rangeDays: 30 })).toBe(
      "Logged 26 of 30 days"
    );
    expect(foodLine({ daysLogged: 0, rangeDays: 30 })).toBeNull();
  });

  it("keeps only the pages that have a line", () => {
    expect(
      goDeeperLines({
        lifting: "1 lift up",
        running: null,
        body: null,
        food: "Logged 3 of 7 days",
      })
    ).toEqual({ lifting: "1 lift up", food: "Logged 3 of 7 days" });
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
    color: "gray",
    page: "body",
    ...over,
  });

  it("gives each page one row, with its line, its figure and its shape", () => {
    const rows = goDeeperRows({
      lines: { lifting: "3 lifts up", running: "Longest run 18.0 km" },
      trends: [
        trend({}),
        trend({ key: "calories", value: "2,248", unit: "kcal", page: "food" }),
        trend({ key: "protein", value: "164", unit: "g", page: "food" }),
        trend({ key: "10k", value: "48:35", unit: undefined, page: "running" }),
      ],
      musclesOnTarget: "9 of 13 muscles on target",
    });
    expect(rows.lifting).toEqual({
      detail: "3 lifts up · 9 of 13 muscles on target",
    });
    expect(rows.running).toEqual({
      detail: "10K prediction · Longest run 18.0 km",
      value: "48:35",
    });
    expect(rows.body).toMatchObject({ value: "82.2", series: [83.4, 82.2] });
    expect(rows.food).toMatchObject({
      detail: `Daily average · 164${NB}g${NB}protein`,
      value: "2,248",
    });
  });

  it("falls back to the page's own line, and leaves out what it cannot say", () => {
    const rows = goDeeperRows({
      lines: { body: "Down 0.33 kg a week" },
      trends: [],
      musclesOnTarget: null,
    });
    expect(rows).toEqual({ body: { detail: "Down 0.33 kg a week" } });
  });
});
