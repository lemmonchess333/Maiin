import { describe, it, expect } from "vitest";
import { summariseWeek } from "../weekSummary";
import type { TrainingWeek } from "../trainingWeek";

/**
 * Home's "This week" card. Lifts and runs are the week every screen counts
 * (`trainingWeek`, tested there); this adds the week's days with food
 * logged (`foodDay.ts`, `hasFoodLogged`).
 */

/* The week of Monday 21 September 2026. */
const training: TrainingWeek = {
  weekKey: "2026-09-21",
  lifts: { done: 2, planned: 3 },
  runs: { done: 1, planned: 2, km: 5 },
};

const NO_MEALS = new Map<string, number>();

describe("summariseWeek", () => {
  it("carries the week's lifts and runs as they are counted everywhere", () => {
    const counts = summariseWeek({ training, caloriesByDate: NO_MEALS });
    expect(counts.lifts).toEqual({ done: 2, planned: 3 });
    expect(counts.runs).toEqual({ done: 1, planned: 2 });
  });

  /* Owner's recording, 29 November 2026: Home said "Food logged 0 of 7
     days" on a week with 468 kcal logged on the Wednesday. The owner: count
     any day with food logged. */
  it("counts every day with food logged, out of the seven", () => {
    const counts = summariseWeek({
      training,
      caloriesByDate: new Map([
        ["2026-09-21", 2400],
        // A coffee and nothing else is food logged.
        ["2026-09-22", 120],
        ["2026-09-23", 468],
        ["2026-09-24", 799],
        // An entry of nothing is not.
        ["2026-09-25", 0],
        // The Monday after: not this week.
        ["2026-09-28", 2600],
      ]),
    });
    expect(counts.foodDays).toBe(4);
  });

  it("has no food count while the meals are not known", () => {
    const counts = summariseWeek({ training, caloriesByDate: null });
    expect(counts.foodDays).toBeNull();
  });
});

describe("summariseWeek — the week the account began", () => {
  it("never counts meals before the day it began", () => {
    // Joined on the Friday (25th) of a Monday 21st week.
    const meals = new Map([
      ["2026-09-21", 1800],
      ["2026-09-22", 1900],
      ["2026-09-25", 2100],
      ["2026-09-26", 2000],
    ]);
    const days = (startKey: string | null) =>
      summariseWeek({ training, caloriesByDate: meals, startKey }).foodDays;
    expect(days("2026-09-25")).toBe(2);
    expect(days("2026-09-01")).toBe(4);
    expect(days(null)).toBe(4);
  });
});
