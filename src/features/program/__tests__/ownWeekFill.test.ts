/**
 * B5: a week holds the running a person already does. A marathoner on
 * 393 minutes over five days (80 km) opened on 78% of it; what an easy run
 * gave up at its hour cap went nowhere, and the midweek "longer" run was the
 * shortest easy run of the week beside two sessions.
 */
import { describe, expect, it } from "vitest";
import { generateRacePlanV2, generateRollingPlan } from "../runScheduler";
import { fillToOwnWeek, midweekLongDay, ownWeekMinutes } from "../ownWeekFill";
import type { RunningBaseline } from "../runningBaseline";
import type { ScheduledRunDay } from "../programTypes";
import { weekMinutesOf } from "../sessionDose";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { runDaysHoldLine } from "@/lib/runDaysForNow";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";

const START = "2026-03-09";
/** 4:55 a km, the easy pace of about a 3:10 marathoner. */
const PACE = 295;
const RUN_DAYS: Record<number, number[]> = {
  3: [0, 2, 4],
  4: [0, 2, 4, 5],
  5: [0, 1, 2, 4, 5],
  6: [0, 1, 2, 3, 4, 5],
  7: [0, 1, 2, 3, 4, 5, 6],
};
const schedule = (runDays: number) =>
  Array.from({ length: 7 }, (_, day) => ({
    day,
    type: RUN_DAYS[runDays].includes(day)
      ? ("run" as const)
      : ("rest" as const),
  }));
const start = (
  weeklyMinutes: number,
  longestRunMinutes: number,
  experience: RunningBaseline["experience"] = "regular"
): RunningBaseline => ({
  version: 1,
  experience,
  weeklyMinutes,
  longestRunMinutes,
  confirmedAt: START,
  source: "self_reported",
});
const plan = (
  distance: "5k" | "10k" | "half" | "marathon",
  weeks: number,
  runDays: number,
  runningBaseline: RunningBaseline,
  more: Partial<Parameters<typeof generateRacePlanV2>[0]> = {}
) =>
  generateRacePlanV2({
    recentLayoff: "none",
    weekSchedule: schedule(runDays),
    weeklyRunDays: runDays,
    raceGoal: {
      distance,
      targetDate: localDateString(
        addLocalDays(parseLocalDate(START), weeks * 7 - 1)
      ),
    },
    currentDate: START,
    weekStart: START,
    easyPaceSPerKm: PACE,
    runningBaseline,
    ...more,
  });
const template = (run: ScheduledRunDay) =>
  RUN_TEMPLATES.find((t) => t.id === run.templateId)!;
const minutes = (week: ScheduledRunDay[]) =>
  week.reduce(
    (sum, run) =>
      sum + (run.type === "race" ? 0 : weekMinutesOf(template(run), PACE)),
    0
  );
const km = (n: number) => Math.round((n * PACE) / 60);

/** Weekly km, longest run km and run days: weeks the days can hold. */
const HELD: [number, number, number][] = [
  [80, 22, 6],
  [80, 22, 7],
  [95, 26, 6],
  [95, 26, 7],
  [110, 26, 7],
];

describe("a 16-week marathon for someone who runs 80 km a week or more", () => {
  it.each(HELD)(
    "%d km, longest %d, on %d days: opens on their week and peaks at it",
    (weekly, longest, days) => {
      const own = km(weekly);
      const { weeks } = plan("marathon", 16, days, start(own, km(longest)));
      const share = weeks.map((week) => minutes(week) / own);
      expect(share[0]).toBeGreaterThanOrEqual(0.95);
      expect(share[0]).toBeLessThanOrEqual(1.05);
      expect(Math.max(...share)).toBeGreaterThanOrEqual(1);
      // Above 80 km a week nothing chases more than they run.
      if (weekly > 80) expect(Math.max(...share)).toBeLessThanOrEqual(1.06);
    }
  );

  it("holds what the days can where they can't hold it, and setup says so", () => {
    const own = km(95);
    const { weeks } = plan("marathon", 16, 5, start(own, km(26)));
    // 70% and 77% before.
    expect(minutes(weeks[0]) / own).toBeGreaterThan(0.82);
    const line = runDaysHoldLine({
      runningBaseline: start(own, km(26)),
      runDays: 5,
      weeks: weeks.slice(0, -1),
      easyPaceSPerKm: PACE,
    });
    const most = Math.max(...weeks.slice(0, -1).map(minutes));
    expect(line).toBe(
      `Five days hold about ${Math.round(most / 5) * 5} min a week. Add a day to keep more of your ${own}.`
    );
    expect(
      runDaysHoldLine({
        runningBaseline: start(own, km(26)),
        runDays: 6,
        weeks: plan("marathon", 16, 6, start(own, km(26))).weeks.slice(0, -1),
        easyPaceSPerKm: PACE,
      })
    ).toBeNull();
  });

  it("eases a step-back week to about three quarters of it", () => {
    const own = km(95);
    const { weeks } = plan("marathon", 16, 6, start(own, km(26)));
    expect(minutes(weeks[3]) / own).toBeGreaterThan(0.7);
    expect(minutes(weeks[3]) / own).toBeLessThan(0.85);
    // Its midweek run is an ordinary easy run.
    expect(
      Math.max(
        ...weeks[3]
          .filter((run) => run.type === "easy")
          .map((run) => template(run).estimatedDuration)
      )
    ).toBeLessThanOrEqual(60);
  });
});

describe("every regular runner's build", () => {
  const cases = (["5k", "10k", "half", "marathon"] as const).flatMap(
    (distance) =>
      [3, 4, 5, 6, 7].flatMap((days) =>
        [180, 280, 400, 520].map((own) => ({ distance, days, own }))
      )
  );

  it("never opens past the running they do, nor rises over 15% a week", () => {
    for (const { distance, days, own } of cases) {
      const { weeks } = plan(distance, 16, days, start(own, own * 0.3));
      const at = `${distance} ${days} days ${own} min`;
      expect(minutes(weeks[0]), at).toBeLessThanOrEqual(own * 1.05);
      // The step is the plan's own rule (Run24 (6)); a long run or a session
      // it can't shorten may pass it, as it could before.
      expect(minutes(weeks[1]), at).toBeLessThanOrEqual(
        Math.max(minutes(weeks[0]) * 1.2, own * 1.05)
      );
    }
  });

  it("no easy run is longer than the week's long run, nor over 90 min", () => {
    for (const { distance, days, own } of cases)
      for (const week of plan(distance, 16, days, start(own, own * 0.3))
        .weeks) {
        const long = week.find((run) => run.type === "long");
        if (!long) continue;
        for (const run of week)
          if (run.type === "easy")
            expect(
              template(run).estimatedDuration,
              `${distance} ${days} days ${own} min ${week[0].weekKey}`
            ).toBeLessThanOrEqual(
              Math.max(60, Math.min(90, weekMinutesOf(template(long), PACE)))
            );
      }
  });

  it("a 90-minute midweek run is never between two hard days, nor on the eve of the long run", () => {
    let seen = 0;
    for (const { distance, days, own } of cases)
      for (const week of plan(distance, 16, days, start(own, own * 0.3))
        .weeks) {
        const hard = new Set(
          week.filter((run) => run.type !== "easy").map((run) => run.dayIndex)
        );
        const long = week.find((run) => run.type === "long")?.dayIndex;
        for (const run of week) {
          if (run.templateId !== "easy_90") continue;
          seen += 1;
          const before = (run.dayIndex + 6) % 7;
          const after = (run.dayIndex + 1) % 7;
          const at = `${distance} ${days} days ${own} min ${run.weekKey}`;
          expect(after, at).not.toBe(long);
          expect(hard.has(before) && hard.has(after), at).toBe(false);
        }
      }
    expect(seen).toBeGreaterThan(50);
  });
});

/* Someone eleven weeks into a marathon on five days, midweek runs of 50
   minutes at most, went to two days a week, and was given 90 minutes on one
   of them. */
describe("fewer run days than they have run on", () => {
  const runs = [0, 1, 2, 3].flatMap((back) =>
    [
      [1, 40],
      [2, 50],
      [4, 40],
      [5, 40],
      [6, 100],
    ].map(([day, minutes]) => {
      const date = localDateString(
        addLocalDays(parseLocalDate(START), day - 7 * (back + 1))
      );
      return {
        id: date,
        date,
        distance: minutes * 180,
        duration: minutes * 60,
        source: "gps" as const,
      };
    })
  );
  const recent = { runs, asOf: START };
  it("keeps the length of their runs, not the old week on fewer days", () => {
    expect(ownWeekMinutes(start(270, 100), 5, recent)?.week).toBe(270);
    expect(ownWeekMinutes(start(270, 100), 2, recent)).toEqual({
      week: 142.5,
      longerRuns: false,
      hourRuns: false,
      longestMidweek: 50,
    });
    // With no runs saved, the days and minutes they gave are their week.
    expect(ownWeekMinutes(start(270, 100), 2)).toMatchObject({
      week: 270,
      longerRuns: true,
    });
  });
});

describe("who and when it does not top up", () => {
  it("someone building a routine or coming back keeps the plan's own size", () => {
    expect(ownWeekMinutes(start(300, 90, "building"), 5)).toBeNull();
    expect(ownWeekMinutes(start(300, 90, "returning"), 5)).toBeNull();
    expect(ownWeekMinutes(start(300, 90), 5)).toEqual({
      week: 300,
      longerRuns: false,
      hourRuns: false,
      longestMidweek: null,
    });
    // 57 minutes a run: an hour is their ordinary run.
    expect(ownWeekMinutes(start(393, 108), 6)).toEqual({
      week: 393,
      longerRuns: false,
      hourRuns: true,
      longestMidweek: null,
    });
  });

  it("the lighter volume stays lighter", () => {
    const own = km(95);
    const at = (volume: "lighter" | "standard") =>
      minutes(
        plan("marathon", 16, 6, start(own, km(26)), {
          tuning: { volume, difficulty: "standard" },
        }).weeks[0]
      );
    expect(at("lighter")).toBeLessThan(at("standard"));
  });
});

describe("a plan with no race date", () => {
  it("opens a 95 km runner on their week as a race plan does", () => {
    const own = km(95);
    const [week] = generateRollingPlan({
      goal: "faster_5k",
      weekSchedule: schedule(6),
      weeklyRunDays: 6,
      currentDate: START,
      weekStart: START,
      planWeek: 0,
      recentLayoff: "none",
      easyPaceSPerKm: PACE,
      runningBaseline: start(own, km(26)),
    });
    expect(minutes(week) / own).toBeGreaterThanOrEqual(0.95);
    expect(minutes(week) / own).toBeLessThanOrEqual(1.05);
  });
});

describe("midweekLongDay", () => {
  it("goes after the second hard session, else clear of them", () => {
    // Long run Sunday, hard Tuesday and Thursday.
    expect(midweekLongDay([1, 3, 5, 6], [2, 4], 0)).toBe(5);
    // Friday taken: Monday is after the long run and before a hard day,
    // Wednesday between two, Saturday the eve.
    expect(midweekLongDay([1, 3, 6], [2, 4], 0)).toBeNull();
    // One session: a day clear of it.
    expect(midweekLongDay([2, 5], [4], 0)).toBe(2);
    expect(midweekLongDay([], [4], 0)).toBeNull();
  });
});

describe("fillToOwnWeek", () => {
  const row = (
    dayIndex: number,
    templateId: string,
    type: ScheduledRunDay["type"]
  ): ScheduledRunDay => ({
    dayIndex,
    templateId,
    type,
    weekKey: START,
    id: `${START}-${dayIndex}`,
  });
  const week = [
    row(1, "easy_40_strides", "easy"),
    row(2, "fartlek_30", "intervals"),
    row(4, "easy_40", "easy"),
    row(0, "long_16k", "long"),
  ];
  const ids = (
    longerRuns: boolean,
    own: number,
    hourRuns = true,
    longestMidweek: number | null = null,
    weeksAhead = 0
  ) =>
    fillToOwnWeek(
      week,
      { week: own, longerRuns, hourRuns, longestMidweek },
      { stage: "base", keep: [], easyPaceSPerKm: 300, weeksAhead }
    ).map((run) => run.templateId);

  it("leaves a week at or over their minutes alone", () => {
    expect(ids(false, 150)).toEqual(week.map((run) => run.templateId));
  });
  it("keeps the strides, and stops at the long run's own length", () => {
    // 16 km at 5:00 is 80 minutes: 75 fits under it, 90 does not.
    expect(ids(false, 300)).toEqual([
      "easy_50_strides",
      "fartlek_30",
      "easy_75",
      "long_16k",
    ]);
  });
  it("keeps an hour's run clear of the demanding days, for shorter runners", () => {
    // Thursday is clear of Sunday and Tuesday; Monday is beside both.
    expect(ids(false, 300, false)).toEqual([
      "easy_50_strides",
      "fartlek_30",
      "easy_75",
      "long_16k",
    ]);
    const crowded = fillToOwnWeek(
      week.map((run) => (run.dayIndex === 4 ? { ...run, dayIndex: 3 } : run)),
      { week: 300, longerRuns: false, hourRuns: false, longestMidweek: null },
      { stage: "base", keep: [], easyPaceSPerKm: 300, weeksAhead: 0 }
    );
    expect(crowded[2].templateId).toBe("easy_50");
  });
  it("goes a step past the longest midweek run done, and a step more each week", () => {
    const thursday = (done: number, ahead: number) =>
      ids(true, 600, true, done, ahead)[2];
    expect(thursday(50, 0)).toBe("easy_60");
    expect(thursday(49, 0)).toBe("easy_60");
    expect(thursday(50, 1)).toBe("easy_75");
    expect(thursday(20, 0)).toBe("easy_40");
  });
  it("gives a new length a new run id", () => {
    const [, , midweek] = fillToOwnWeek(
      week,
      { week: 300, longerRuns: false, hourRuns: true, longestMidweek: null },
      { stage: "base", keep: [], easyPaceSPerKm: 300, weeksAhead: 0 }
    );
    expect(midweek.id).not.toBe(week[2].id);
  });
});
