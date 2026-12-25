import { describe, it, expect } from "vitest";
import {
  generateSchedule,
  countByType,
  defaultWeekSchedule,
  liftIndexForDayOfWeek,
  isValidWeekSchedule,
  planWeekSchedule,
  type ScheduleDay,
  weekScheduleOnDays,
  fewestDaysFor,
} from "../scheduleUtils";

describe("generateSchedule", () => {
  it("returns 7 days all rest when liftDays=0, runDays=0", () => {
    const schedule = generateSchedule(0, 0);
    expect(schedule).toHaveLength(7);
    expect(schedule.every((d) => d.type === "rest")).toBe(true);
  });

  it("assigns days 0-6 in order", () => {
    const schedule = generateSchedule(0, 0);
    schedule.forEach((d, i) => {
      expect(d.day).toBe(i);
    });
  });

  it("handles 3 lift, 2 run — alternates lift/run in priority slots", () => {
    const schedule = generateSchedule(3, 2);
    // Pattern: lift, run, lift, run, lift
    // Slot order: [1, 3, 5, 2, 4, 6, 0]
    // So: day1=lift, day3=run, day5=lift, day2=run, day4=lift
    expect(schedule[1].type).toBe("lift");
    expect(schedule[3].type).toBe("run");
    expect(schedule[5].type).toBe("lift");
    expect(schedule[2].type).toBe("run");
    expect(schedule[4].type).toBe("lift");
    expect(schedule[6].type).toBe("rest");
    expect(schedule[0].type).toBe("rest");
  });

  it("handles 4 lift, 0 run", () => {
    const schedule = generateSchedule(4, 0);
    // Pattern: lift, lift, lift, lift
    // Slot order: [1, 3, 5, 2]
    expect(schedule[1].type).toBe("lift");
    expect(schedule[3].type).toBe("lift");
    expect(schedule[5].type).toBe("lift");
    expect(schedule[2].type).toBe("lift");
    expect(schedule[4].type).toBe("rest");
    expect(schedule[6].type).toBe("rest");
    expect(schedule[0].type).toBe("rest");
  });

  it("handles 0 lift, 3 run", () => {
    const schedule = generateSchedule(0, 3);
    // Pattern: run, run, run
    // Slot order: [1, 3, 5]
    expect(schedule[1].type).toBe("run");
    expect(schedule[3].type).toBe("run");
    expect(schedule[5].type).toBe("run");
    expect(schedule[2].type).toBe("rest");
    expect(schedule[4].type).toBe("rest");
  });

  it("handles 3 lift, 3 run — fills 6 days", () => {
    const schedule = generateSchedule(3, 3);
    // Pattern: lift, run, lift, run, lift, run
    // Slots: day1=lift, day3=run, day5=lift, day2=run, day4=lift, day6=run
    expect(schedule[1].type).toBe("lift");
    expect(schedule[3].type).toBe("run");
    expect(schedule[5].type).toBe("lift");
    expect(schedule[2].type).toBe("run");
    expect(schedule[4].type).toBe("lift");
    expect(schedule[6].type).toBe("run");
    expect(schedule[0].type).toBe("rest");
  });

  it("handles 1 lift, 1 run", () => {
    const schedule = generateSchedule(1, 1);
    // Pattern: lift, run
    // Slots: day1=lift, day3=run
    expect(schedule[1].type).toBe("lift");
    expect(schedule[3].type).toBe("run");
    const restCount = schedule.filter((d) => d.type === "rest").length;
    expect(restCount).toBe(5);
  });

  it("handles maximum 7 active days (4 lift, 3 run)", () => {
    const schedule = generateSchedule(4, 3);
    // Pattern: lift, run, lift, run, lift, run, lift
    // Slots: day1=lift, day3=run, day5=lift, day2=run, day4=lift, day6=run, day0=lift
    expect(schedule[1].type).toBe("lift");
    expect(schedule[3].type).toBe("run");
    expect(schedule[5].type).toBe("lift");
    expect(schedule[2].type).toBe("run");
    expect(schedule[4].type).toBe("lift");
    expect(schedule[6].type).toBe("run");
    expect(schedule[0].type).toBe("lift");
  });

  it("does not exceed 7 slots even if lift+run > 7 (now uses Both days, P0-B)", () => {
    const schedule = generateSchedule(5, 5);
    expect(schedule).toHaveLength(7);
    // P0-B: previously truncated silently. Now uses "both" days to
    // preserve every requested session.
    const counts = countByType(schedule);
    expect(counts.lift + counts.both).toBe(5); // total lift exposure
    expect(counts.run + counts.both).toBe(5); // total run exposure
    expect(counts.both).toBeGreaterThanOrEqual(1);
    expect(counts.rest).toBe(0);
  });

  it("handles 1 lift, 0 run — single lift day on Monday", () => {
    const schedule = generateSchedule(1, 0);
    expect(schedule[1].type).toBe("lift");
    const restCount = schedule.filter((d) => d.type === "rest").length;
    expect(restCount).toBe(6);
  });
});

describe("generateSchedule · P0-B Both-day support", () => {
  // The headline acceptance test from the spec. Pre-P0-B, this case
  // silently truncated one session. Now it produces a "both" day.
  it("generateSchedule(6, 2) → 6 lift exposures + 2 run exposures + ≥1 both, no truncation", () => {
    const schedule = generateSchedule(6, 2);
    const counts = countByType(schedule);
    expect(counts.lift + counts.both).toBe(6);
    expect(counts.run + counts.both).toBe(2);
    expect(counts.both).toBeGreaterThanOrEqual(1);
    expect(counts.rest).toBe(7 - 6 - 1); // 0
    expect(schedule).toHaveLength(7);
  });

  it("generateSchedule(4, 2) → no forced doubles (total fits in 7)", () => {
    const schedule = generateSchedule(4, 2);
    const counts = countByType(schedule);
    expect(counts.both).toBe(0);
    expect(counts.lift).toBe(4);
    expect(counts.run).toBe(2);
    expect(counts.rest).toBe(1);
  });

  it("generateSchedule(7, 7) → 7 both days, full hybrid week", () => {
    const schedule = generateSchedule(7, 7);
    const counts = countByType(schedule);
    expect(counts.both).toBe(7);
    expect(counts.lift).toBe(0); // all consumed by 'both'
    expect(counts.run).toBe(0);
    expect(counts.rest).toBe(0);
  });

  it("generateSchedule(5, 4) → 2 both + 3 lift + 2 run + 0 rest", () => {
    const schedule = generateSchedule(5, 4);
    const counts = countByType(schedule);
    expect(counts.both).toBe(2); // total - 7 = 9 - 7
    expect(counts.lift).toBe(3); // 5 - 2
    expect(counts.run).toBe(2); // 4 - 2
    expect(counts.rest).toBe(0);
    // exposure check
    expect(counts.lift + counts.both).toBe(5);
    expect(counts.run + counts.both).toBe(4);
  });

  it("generateSchedule(6, 4) → 3 both + 3 lift + 1 run + 0 rest", () => {
    const schedule = generateSchedule(6, 4);
    const counts = countByType(schedule);
    expect(counts.both).toBe(3);
    expect(counts.lift).toBe(3);
    expect(counts.run).toBe(1);
    expect(counts.rest).toBe(0);
    expect(counts.lift + counts.both).toBe(6);
    expect(counts.run + counts.both).toBe(4);
  });

  it("places Both days in highest-priority slots (Mon/Wed/Fri preferred)", () => {
    const schedule = generateSchedule(6, 2);
    // 1 both day. Highest-priority slot is Mon (day=1).
    expect(schedule[1].type).toBe("both");
  });

  it("never produces a 'both' day when total ≤ 7", () => {
    for (let lift = 0; lift <= 7; lift++) {
      for (let run = 0; run <= 7 - lift; run++) {
        const schedule = generateSchedule(lift, run);
        const counts = countByType(schedule);
        expect(counts.both).toBe(0);
      }
    }
  });

  it("is idempotent — generating the same input twice produces identical schedules", () => {
    const a = generateSchedule(6, 2);
    const b = generateSchedule(6, 2);
    expect(a).toEqual(b);
  });

  it("handles degenerate single-modality overflow (0 lift, 8 runs) without crashing", () => {
    // No lift to pair with, so no Both days possible. Function should
    // cap at 7 days of runs rather than emitting negative restCount.
    const schedule = generateSchedule(0, 8);
    expect(schedule).toHaveLength(7);
    const counts = countByType(schedule);
    expect(counts.both).toBe(0);
    expect(counts.lift).toBe(0);
    // Either 7 runs (capped) or some mix — the key invariant is no crash and 7 days
    expect(counts.run + counts.rest).toBe(7);
  });

  it("handles degenerate single-modality overflow (8 lift, 0 runs) without crashing", () => {
    const schedule = generateSchedule(8, 0);
    expect(schedule).toHaveLength(7);
    const counts = countByType(schedule);
    expect(counts.both).toBe(0);
    expect(counts.run).toBe(0);
    expect(counts.lift + counts.rest).toBe(7);
  });

  it("returns valid 7-day schedule even at maximum hybrid (5 lift, 5 run)", () => {
    const schedule = generateSchedule(5, 5);
    expect(schedule).toHaveLength(7);
    const counts = countByType(schedule);
    expect(counts.both).toBe(3); // 10 - 7
    expect(counts.lift).toBe(2); // 5 - 3
    expect(counts.run).toBe(2); // 5 - 3
    expect(counts.rest).toBe(0);
    // Lift + run exposure preserved
    expect(counts.lift + counts.both).toBe(5);
    expect(counts.run + counts.both).toBe(5);
  });
});

describe("countByType", () => {
  it("counts a typical 3 lift, 2 run schedule", () => {
    const schedule = generateSchedule(3, 2);
    const counts = countByType(schedule);
    expect(counts.lift).toBe(3);
    expect(counts.run).toBe(2);
    expect(counts.rest).toBe(2);
    expect(counts.both).toBe(0);
  });

  it("counts all rest when 0/0", () => {
    const schedule = generateSchedule(0, 0);
    const counts = countByType(schedule);
    expect(counts.rest).toBe(7);
    expect(counts.lift).toBe(0);
    expect(counts.run).toBe(0);
    expect(counts.both).toBe(0);
  });

  it("handles schedule with both type", () => {
    const schedule: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "both" },
      { day: 2, type: "lift" },
      { day: 3, type: "run" },
      { day: 4, type: "both" },
      { day: 5, type: "lift" },
      { day: 6, type: "rest" },
    ];
    const counts = countByType(schedule);
    expect(counts.lift).toBe(2);
    expect(counts.run).toBe(1);
    expect(counts.both).toBe(2);
    expect(counts.rest).toBe(2);
  });

  it("handles empty schedule", () => {
    const counts = countByType([]);
    expect(counts.lift).toBe(0);
    expect(counts.run).toBe(0);
    expect(counts.both).toBe(0);
    expect(counts.rest).toBe(0);
  });

  it("counts 4 lift, 3 run filling all 7 days", () => {
    const schedule = generateSchedule(4, 3);
    const counts = countByType(schedule);
    expect(counts.lift).toBe(4);
    expect(counts.run).toBe(3);
    expect(counts.rest).toBe(0);
    expect(counts.both).toBe(0);
  });
});

describe("liftIndexForDayOfWeek", () => {
  // Pin the mapping the Today + Week tabs use to find today's
  // workouts[] entry. Regression here breaks completion state
  // + skip dispatch on Programme.

  it("maps the first lift day to workout index 0", () => {
    const schedule = generateSchedule(3, 2);
    const liftDays = schedule
      .filter((d) => d.type === "lift" || d.type === "both")
      .map((d) => d.day)
      .sort((a, b) => a - b);
    expect(liftIndexForDayOfWeek(schedule, liftDays[0])).toBe(0);
  });

  it("maps subsequent lift days incrementally", () => {
    const schedule = generateSchedule(3, 2);
    const liftDays = schedule
      .filter((d) => d.type === "lift" || d.type === "both")
      .map((d) => d.day)
      .sort((a, b) => a - b);
    expect(liftIndexForDayOfWeek(schedule, liftDays[1])).toBe(1);
    expect(liftIndexForDayOfWeek(schedule, liftDays[2])).toBe(2);
  });

  it("counts from Monday, so a Sunday lift is the week's last session", () => {
    // The generated week for 4 lift and 3 run days lifts on Sunday, Monday,
    // Thursday and Friday. Monday opens it, as Train does.
    const schedule = generateSchedule(4, 3);
    expect(schedule.filter((d) => d.type === "lift").map((d) => d.day)).toEqual(
      [0, 1, 4, 5]
    );
    expect(liftIndexForDayOfWeek(schedule, 1)).toBe(0);
    expect(liftIndexForDayOfWeek(schedule, 4)).toBe(1);
    expect(liftIndexForDayOfWeek(schedule, 5)).toBe(2);
    expect(liftIndexForDayOfWeek(schedule, 0)).toBe(3);
  });

  it("returns -1 for a rest day", () => {
    const schedule = generateSchedule(3, 2);
    const restDay = schedule.find((d) => d.type === "rest");
    expect(restDay).toBeDefined();
    expect(liftIndexForDayOfWeek(schedule, restDay!.day)).toBe(-1);
  });

  it("returns -1 for a run-only day (not lift+both)", () => {
    const schedule = generateSchedule(3, 2);
    const runOnlyDay = schedule.find((d) => d.type === "run");
    expect(runOnlyDay).toBeDefined();
    expect(liftIndexForDayOfWeek(schedule, runOnlyDay!.day)).toBe(-1);
  });

  it("counts a Both day as a lift slot", () => {
    // 5 lift + 4 run = 9 exposures, packs 2 into Both days.
    const schedule = generateSchedule(5, 4);
    const bothDay = schedule.find((d) => d.type === "both");
    expect(bothDay).toBeDefined();
    const idx = liftIndexForDayOfWeek(schedule, bothDay!.day);
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(idx).toBeLessThan(5);
  });

  it("returns -1 for a missing or wrong-length schedule", () => {
    expect(liftIndexForDayOfWeek(undefined, 1)).toBe(-1);
    expect(liftIndexForDayOfWeek(null, 1)).toBe(-1);
    expect(liftIndexForDayOfWeek([], 1)).toBe(-1);
    const tooShort: ScheduleDay[] = [{ day: 0, type: "lift" }];
    expect(liftIndexForDayOfWeek(tooShort, 0)).toBe(-1);
  });

  it("returns -1 for a day-of-week converted to rest", () => {
    const schedule = generateSchedule(3, 2);
    const modified = schedule.map((d) =>
      d.day === 3 ? { ...d, type: "rest" as const } : d
    );
    expect(liftIndexForDayOfWeek(modified, 3)).toBe(-1);
  });
});

describe("isValidWeekSchedule", () => {
  // The narrower-than-length-7 validator that backs
  // backfillWeekScheduleIfMissing's regeneration trigger. Pre-
  // PR-0b-i a 7-entry array with duplicate days or unknown types
  // would slip through; this validator catches it.

  it("accepts the canonical week (days 0-6, valid types)", () => {
    expect(isValidWeekSchedule(generateSchedule(3, 2))).toBe(true);
  });

  it("rejects non-arrays", () => {
    expect(isValidWeekSchedule(null)).toBe(false);
    expect(isValidWeekSchedule(undefined)).toBe(false);
    expect(isValidWeekSchedule("not a schedule")).toBe(false);
    expect(isValidWeekSchedule({})).toBe(false);
    expect(isValidWeekSchedule(42)).toBe(false);
  });

  it("rejects wrong-length arrays", () => {
    expect(isValidWeekSchedule([])).toBe(false);
    expect(isValidWeekSchedule(generateSchedule(3, 2).slice(0, 6))).toBe(false);
    const tooMany = [
      ...generateSchedule(3, 2),
      { day: 7, type: "rest" as const },
    ];
    expect(isValidWeekSchedule(tooMany)).toBe(false);
  });

  it("rejects schedules with duplicate days", () => {
    const dup: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 0, type: "lift" }, // duplicate
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "rest" },
      { day: 5, type: "lift" },
      { day: 1, type: "rest" },
    ];
    expect(isValidWeekSchedule(dup)).toBe(false);
  });

  it("rejects schedules with missing days (gap in 0..6)", () => {
    const gap: ScheduleDay[] = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      // day 3 missing
      { day: 4, type: "rest" },
      { day: 5, type: "lift" },
      { day: 6, type: "rest" },
      { day: 7, type: "rest" as never }, // out of range
    ];
    expect(isValidWeekSchedule(gap)).toBe(false);
  });

  it("rejects schedules with unknown type strings", () => {
    const badType = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: 3, type: "long" as never }, // not in the enum
      { day: 4, type: "rest" },
      { day: 5, type: "lift" },
      { day: 6, type: "rest" },
    ];
    expect(isValidWeekSchedule(badType)).toBe(false);
  });

  it("rejects schedules with non-numeric or out-of-range day values", () => {
    const badDay = [
      { day: 0, type: "rest" },
      { day: 1, type: "lift" },
      { day: 2, type: "run" },
      { day: -1, type: "lift" as never }, // out of range
      { day: 4, type: "rest" },
      { day: 5, type: "lift" },
      { day: 6, type: "rest" },
    ];
    expect(isValidWeekSchedule(badDay)).toBe(false);
  });

  it("rejects schedules with malformed entries (non-object)", () => {
    const malformed = [
      { day: 0, type: "rest" },
      "not an entry" as never,
      { day: 2, type: "run" },
      { day: 3, type: "lift" },
      { day: 4, type: "rest" },
      { day: 5, type: "lift" },
      { day: 6, type: "rest" },
    ];
    expect(isValidWeekSchedule(malformed)).toBe(false);
  });
});

/* Run20 (2): the long run goes on a weekend run day (`pickLongRunSlot`),
   but the default week filled the weekend last and seldom held a weekend
   run, so a runner-only plan's long run fell on a Monday. */
describe("defaultWeekSchedule — the week a new plan is offered", () => {
  const runDaysOf = (week: ScheduleDay[]) =>
    week.filter((d) => d.type === "run" || d.type === "both").map((d) => d.day);
  const liftDaysOf = (week: ScheduleDay[]) =>
    week
      .filter((d) => d.type === "lift" || d.type === "both")
      .map((d) => d.day);

  /** Monday first, as the app draws the week. */
  const drawn = (week: ScheduleDay[]) =>
    [1, 2, 3, 4, 5, 6, 0]
      .map((d) => ({ lift: "L", run: "R", both: "B", rest: "-" })[week[d].type])
      .join(" ");

  it("puts a run on the weekend, Sunday when it is free, keeping the counts", () => {
    for (let lifts = 0; lifts <= 6; lifts++) {
      for (let runs = 1; lifts + runs <= 7; runs++) {
        const generated = generateSchedule(lifts, runs);
        const week = defaultWeekSchedule(lifts, runs);
        const label = `${lifts} lifts, ${runs} runs`;
        expect(isValidWeekSchedule(week), label).toBe(true);
        expect(runDaysOf(week), label).toHaveLength(runs);
        expect(liftDaysOf(week), label).toHaveLength(lifts);
        const weekendRun = runDaysOf(week).some((d) => d === 0 || d === 6);
        const weekendFree = [0, 6].some(
          (d) =>
            generated[d].type === "rest" || runDaysOf(generated).includes(d)
        );
        // Six lifts and a run is the one week whose lifts fill the weekend.
        expect(weekendRun, label).toBe(lifts < 6);
        if (
          !runDaysOf(generated).some((d) => d === 0 || d === 6) &&
          weekendFree
        )
          expect(
            runDaysOf(week).includes(generated[0].type === "rest" ? 0 : 6),
            label
          ).toBe(true);
      }
    }
  });

  it("moves the run that leaves the runs most spread out", () => {
    // Mon, Wed, Fri: Wed, Fri, Sun, not Mon, Wed, Sun (Sunday's long run,
    // then Monday's run).
    expect(runDaysOf(defaultWeekSchedule(0, 3))).toEqual([0, 3, 5]);
    expect(runDaysOf(defaultWeekSchedule(0, 2))).toEqual([0, 3]);
    // Two lifts and three runs: Tue, Wed, Thu become Tue, Thu, Sun.
    expect(runDaysOf(defaultWeekSchedule(2, 3))).toEqual([0, 2, 4]);
  });

  /* H3 (batch 4) and the owner's spaced week (24 December 2026), which meet
     in these two counts: a rest day before the long run for everyone, and
     after it for someone whose knee or lower back a leg day would load. */
  it("rests on Saturday and runs long on Sunday with three lifts and three runs, or two and four", () => {
    //                                       M T W T F S S
    expect(drawn(defaultWeekSchedule(3, 3))).toBe("L R L R L - R");
    expect(drawn(defaultWeekSchedule(2, 4))).toBe("L R R R L - R");
    for (const [lifts, runs] of [
      [3, 3],
      [2, 4],
    ]) {
      // Days already chosen stay, and so does the week worked out for a
      // profile with none stored, which the server copy counts too.
      const stored = generateSchedule(lifts, runs);
      expect(stored[0].type).toBe("rest");
      expect(planWeekSchedule(lifts, runs, stored)).toBe(stored);
      expect(planWeekSchedule(lifts, runs, stored, false, ["knee"])).toBe(
        stored
      );
      // A knee that gets sore on the Sunday week moves no days either.
      const sunday = defaultWeekSchedule(lifts, runs);
      expect(planWeekSchedule(lifts, runs, sunday, false, ["knee"])).toBe(
        sunday
      );
    }
  });

  it("keeps a day between the long run and Monday's lift for a sore knee or lower back", () => {
    for (const injuries of [["knee"], ["lower_back"], ["shoulder", "knee"]]) {
      //                                                       M T W T F S S
      expect(drawn(defaultWeekSchedule(3, 3, false, injuries))).toBe(
        "L R L R L R -"
      );
      expect(drawn(defaultWeekSchedule(2, 4, false, injuries))).toBe(
        "L R R R L R -"
      );
      for (const [lifts, runs] of [
        [3, 3],
        [2, 4],
      ])
        expect(
          planWeekSchedule(lifts, runs, undefined, false, injuries)
        ).toEqual(defaultWeekSchedule(lifts, runs, false, injuries));
    }
  });

  it("gives a sore area the same week as anyone else at every other count, and any other sore area at all of them", () => {
    for (let lifts = 0; lifts <= 6; lifts++)
      for (let runs = 0; lifts + runs <= 7; runs++) {
        const label = `${lifts} lifts, ${runs} runs`;
        const week = defaultWeekSchedule(lifts, runs);
        for (const area of ["shoulder", "elbow", "hip", "ankle"])
          expect(
            defaultWeekSchedule(lifts, runs, false, [area]),
            `${label}, ${area}`
          ).toEqual(week);
        if ((lifts === 3 && runs === 3) || (lifts === 2 && runs === 4))
          continue;
        for (const area of ["knee", "lower_back"])
          expect(
            defaultWeekSchedule(lifts, runs, false, [area]),
            `${label}, ${area}`
          ).toEqual(week);
      }
  });

  it("gives an ultra's week both weekend days, sore or not", () => {
    for (const [lifts, runs] of [
      [3, 3],
      [2, 4],
    ])
      expect(defaultWeekSchedule(lifts, runs, true, ["knee"])).toEqual(
        defaultWeekSchedule(lifts, runs, true)
      );
  });

  it("leaves a week that already runs on the weekend, or has no free weekend day", () => {
    expect(defaultWeekSchedule(2, 5)).toEqual(generateSchedule(2, 5));
    expect(defaultWeekSchedule(6, 1)).toEqual(generateSchedule(6, 1));
    expect(defaultWeekSchedule(4, 0)).toEqual(generateSchedule(4, 0));
    expect(defaultWeekSchedule(4, 4)).toEqual(generateSchedule(4, 4));
  });

  /* Owner, 24 December 2026: three lifts and three runs lifted Monday,
     Thursday and Friday, two full-body days side by side. */
  it("spaces the lifts where they sat side by side", () => {
    //                                       M T W T F S S
    expect(drawn(defaultWeekSchedule(3, 1))).toBe("L - L - L - R");
    expect(drawn(defaultWeekSchedule(3, 2))).toBe("L - L R L - R");
    expect(drawn(defaultWeekSchedule(3, 3))).toBe("L R L R L - R");
    expect(drawn(defaultWeekSchedule(3, 4))).toBe("L R L R L R R");
    // Three lifting days in a row.
    expect(drawn(defaultWeekSchedule(4, 2))).toBe("L L R L L - R");
    // Five in a row, Thursday to Monday, and the long run on a Tuesday.
    expect(drawn(defaultWeekSchedule(5, 2))).toBe("L L R L L L R");
  });

  it("leaves a week whose lifts are as far apart as they can be", () => {
    //                                       M T W T F S S
    expect(drawn(defaultWeekSchedule(2, 2))).toBe("L - R - L - R");
    expect(drawn(defaultWeekSchedule(2, 3))).toBe("L R - R L - R");
    expect(drawn(defaultWeekSchedule(2, 5))).toBe("L R R R L R R");
    expect(drawn(defaultWeekSchedule(4, 1))).toBe("L L - L L - R");
    expect(drawn(defaultWeekSchedule(4, 3))).toBe("L R R L L R L");
  });

  it("never lifts more days in a row than the week needs, for any counts, sore or not", () => {
    for (const injuries of [[], ["knee"], ["lower_back"]])
      for (let lifts = 1; lifts <= 6; lifts++)
        for (let runs = 1; lifts + runs <= 7; runs++) {
          // The days without a lift split the lifts into that many stretches,
          // so the longest is at least the lifts shared out between them.
          const week = defaultWeekSchedule(lifts, runs, false, injuries);
          const twice = [...week, ...week].map((d) => d.type === "lift");
          const longest = Math.max(
            ...twice
              .map((on) => (on ? "x" : " "))
              .join("")
              .split(" ")
              .map((stretch) => stretch.length)
          );
          expect(longest, `${lifts} lifts, ${runs} runs, ${injuries}`).toBe(
            Math.ceil(lifts / (7 - lifts))
          );
        }
  });

  it("gives an ultra both weekend days once its lifts are spaced", () => {
    expect(drawn(defaultWeekSchedule(3, 3, true))).toBe("L R L - L R R");
    expect(drawn(defaultWeekSchedule(4, 2, true))).toBe("L L - L L R R");
  });
});

describe("planWeekSchedule", () => {
  it("keeps the person's days while the counts stand", () => {
    const chosen = generateSchedule(0, 3);
    expect(planWeekSchedule(0, 3, chosen)).toBe(chosen);
  });

  it("offers the default week when the counts change or none is stored", () => {
    expect(planWeekSchedule(0, 3)).toEqual(defaultWeekSchedule(0, 3));
    expect(planWeekSchedule(0, 3, generateSchedule(2, 2))).toEqual(
      defaultWeekSchedule(0, 3)
    );
  });
});

/* Eng1 call 2: setup asks the days that usually suit someone, and the
   week is laid on them. */
describe("weekScheduleOnDays — the week on the days they pick", () => {
  const types = (s: ReturnType<typeof weekScheduleOnDays>) =>
    s ? s.map((d) => d.type) : null;
  const SUN = 0,
    MON = 1,
    TUE = 2,
    WED = 3,
    THU = 4,
    FRI = 5,
    SAT = 6;

  it("puts every session on their days and rests the others", () => {
    const week = weekScheduleOnDays(3, 2, [TUE, THU, SAT, SUN, MON])!;
    expect(countByType(week)).toEqual({ lift: 3, run: 2, both: 0, rest: 2 });
    for (const day of [WED, FRI]) expect(week[day].type).toBe("rest");
  });

  it("takes their days in the default week's order, lifts and runs alternating", () => {
    // Mon, Tue, Thu, Sat, Sun in SLOT_ORDER is Mon, Tue, Thu, Sat, Sun.
    expect(types(weekScheduleOnDays(2, 2, [SUN, SAT, THU, TUE, MON]))).toEqual([
      "rest",
      "lift",
      "run",
      "rest",
      "lift",
      "rest",
      "run",
    ]);
  });

  it("spaces the lifts on their days, as the default week does", () => {
    // Monday to Saturday: Monday, Wednesday and Friday lift, and the long
    // run has Saturday, since Sunday is not theirs.
    expect(
      types(weekScheduleOnDays(3, 3, [MON, TUE, WED, THU, FRI, SAT]))
    ).toEqual(["rest", "lift", "run", "lift", "run", "lift", "run"]);
    // Four lifts on the five weekdays, a run between the pairs.
    expect(types(weekScheduleOnDays(4, 1, [MON, TUE, WED, THU, FRI]))).toEqual([
      "rest",
      "lift",
      "lift",
      "run",
      "lift",
      "lift",
      "rest",
    ]);
  });

  it("pairs a lift with a run only when their days run out", () => {
    const week = weekScheduleOnDays(3, 3, [MON, WED, FRI, SAT])!;
    expect(countByType(week)).toEqual({ lift: 1, run: 1, both: 2, rest: 3 });
    for (const day of [SUN, TUE, THU]) expect(week[day].type).toBe("rest");
  });

  it("refuses days that cannot hold the week", () => {
    // Four lifts need four days, a run beside each at most.
    expect(weekScheduleOnDays(4, 2, [MON, WED, FRI])).toBeNull();
    expect(fewestDaysFor(4, 2)).toBe(4);
    expect(fewestDaysFor(2, 5)).toBe(5);
  });

  it("is a valid week a plan keeps", () => {
    const week = weekScheduleOnDays(3, 3, [MON, TUE, THU, SAT])!;
    expect(isValidWeekSchedule(week)).toBe(true);
    expect(planWeekSchedule(3, 3, week)).toBe(week);
  });
});
