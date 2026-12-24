/**
 * Coming back to a race plan after a layoff (Run15 STATUS 2026-11-12, deep
 * dive D11). A half-marathon runner trained five weeks, ran nothing for
 * three, and came back to the full base week: three 30-minute runs and the
 * base 10 km long run, 158 minutes against the 179 of the last week they
 * trained, then the same 10 km for three weeks while the race got no closer
 * to reach. Now the week back is just over half the plan's, and the long run
 * climbs from there a rung a week (`returnWeek.ts`).
 */
import { describe, expect, it } from "vitest";
import { generateRacePlanV2, DEFAULT_RUN_TUNING } from "../runScheduler";
import type { DatedRun } from "../layoffDetection";
import { generateSchedule } from "@/lib/scheduleUtils";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";

/** Monday 9 March 2026, the plan's first week; the half on Sunday 14 June. */
const START = "2026-03-09";
const RACE = { distance: "half" as const, targetDate: "2026-06-14" };
const day = (offset: number) =>
  localDateString(addLocalDays(parseLocalDate(START), offset));

/** A run as the read returns it: a date and enough to count. */
const run = (date: string, km: number): DatedRun =>
  ({ date, distance: km * 1000, duration: km * 400 }) as DatedRun;

/** Weeks 1 to 5 trained, four runs a week; weeks 6 to 8 nothing. */
const TRAINED = [0, 1, 2, 3, 4].flatMap((w) =>
  [0, 2, 4, 6].map((d) => run(day(w * 7 + d), d === 6 ? 10 : 4.5))
);

/** The run plan's week starting `monday`, as the rollover builds it. */
function weekOf(monday: string, runs: readonly DatedRun[], layoff: string) {
  return generateRacePlanV2({
    raceGoal: RACE,
    weekSchedule: generateSchedule(2, 4),
    weeklyRunDays: 4,
    currentDate: monday,
    weekStart: localWeekKey(parseLocalDate(monday)),
    tuning: DEFAULT_RUN_TUNING,
    recentLayoff: layoff as "detrained",
    planTotalWeeks: 14,
    recentRuns: runs,
    recentRunsAsOf: monday,
  }).weeks[0];
}
const long = (week: { templateId: string }[]) =>
  week.find((r) => r.templateId.startsWith("long_"))?.templateId;
const easies = (week: { templateId: string }[]) =>
  week.filter((r) => r.templateId.startsWith("easy_")).map((r) => r.templateId);

describe("a half-marathon plan after three weeks off", () => {
  it("opens at just over half the 10 km run before the break", () => {
    const week = weekOf(day(56), TRAINED, "detrained");
    expect(long(week)).toBe("long_6k");
    expect(easies(week)).toEqual(["easy_20", "easy_30_strides", "easy_20"]);
  });

  it("climbs a rung a week after it", () => {
    const back = [
      ...TRAINED,
      ...[56, 58, 60, 62].map((d) => run(day(d), d === 62 ? 6 : 3)),
    ];
    const second = weekOf(day(63), back, "detrained");
    expect(long(second)).toBe("long_8k");
    const more = [
      ...back,
      ...[63, 65, 67, 69].map((d) => run(day(d), d === 69 ? 8 : 4.5)),
    ];
    expect(long(weekOf(day(70), more, "detrained"))).toBe("long_10k");
  });

  it("is the full base week without the runs to see the gap in", () => {
    // No runs read: a detrained runner ramps toward base, as before.
    const week = generateRacePlanV2({
      raceGoal: RACE,
      weekSchedule: generateSchedule(2, 4),
      weeklyRunDays: 4,
      currentDate: day(56),
      weekStart: day(56),
      tuning: DEFAULT_RUN_TUNING,
      recentLayoff: "detrained",
      planTotalWeeks: 14,
    }).weeks[0];
    expect(long(week)).toBe("long_10k");
  });

  it("leaves a runner who kept running on the plan's own week", () => {
    // Long runs of 16 km, the rung under the plan's 18 (Eng1 call 13: a
    // long run comes a rung past the longest run done).
    const steady = [
      ...TRAINED,
      ...[5, 6, 7].flatMap((w) =>
        [0, 2, 4, 6].map((d) => run(day(w * 7 + d), d === 6 ? 16 : 5))
      ),
    ];
    const withRuns = weekOf(day(56), steady, "none");
    const without = generateRacePlanV2({
      raceGoal: RACE,
      weekSchedule: generateSchedule(2, 4),
      weeklyRunDays: 4,
      currentDate: day(56),
      weekStart: day(56),
      tuning: DEFAULT_RUN_TUNING,
      recentLayoff: "none",
      planTotalWeeks: 14,
    }).weeks[0];
    expect(long(withRuns)).toBe(long(without));
  });

  it("holds a runner whose long runs stayed at 12 km a rung past them (Eng1 call 13)", () => {
    // No starting point: the plan's 18 km half-pace long run comes down
    // to a plain 14 km, a rung past the month's longest run, and says
    // what it stands in for.
    const steady = [
      ...TRAINED,
      ...[5, 6, 7].flatMap((w) =>
        [0, 2, 4, 6].map((d) => run(day(w * 7 + d), d === 6 ? 12 : 5))
      ),
    ];
    const week = weekOf(day(56), steady, "none");
    const longRun = week.find((r) => r.templateId.startsWith("long_"));
    expect(longRun?.templateId).toBe("long_14k");
    expect(longRun?.trainingBasis).toEqual({
      originalTemplateId: "long_18k",
      confirmedAt: day(56),
      reason: "runs",
    });
  });

  it("climbs by the calendar for a person with no saved runs at all (Eng1 call 13 STATUS)", () => {
    // None saved, none imported, ever: nothing shows a gap, so the week is
    // the plan's own, as with no runs read.
    const without = generateRacePlanV2({
      raceGoal: RACE,
      weekSchedule: generateSchedule(2, 4),
      weeklyRunDays: 4,
      currentDate: day(56),
      weekStart: day(56),
      tuning: DEFAULT_RUN_TUNING,
      recentLayoff: "none",
      planTotalWeeks: 14,
    }).weeks[0];
    const none = weekOf(day(56), [], "none");
    expect(long(none)).toBe(long(without));
    // B6: counted back from the race, the blocks fall in the weeks beside it.
    expect(long(none)).toBe("long_18k");
    expect(none.some((r) => r.trainingBasis)).toBe(false);
  });

  it("holds the long run at the longest run done after a week not done (Eng1 call 13)", () => {
    // The week before this one held one run: the long run stays at 12 km.
    const missed = [
      ...TRAINED,
      ...[5, 6].flatMap((w) =>
        [0, 2, 4, 6].map((d) => run(day(w * 7 + d), d === 6 ? 12 : 5))
      ),
      run(day(49), 5),
    ];
    expect(long(weekOf(day(56), missed, "none"))).toBe("long_12k");
  });
});
