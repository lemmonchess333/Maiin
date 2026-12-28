/**
 * A3: a new runner's runs grow from what they did. The build after the
 * run-walk weeks added five minutes for every week of the calendar, run or
 * not: six weeks away from the end of the ladder, and the week back held
 * 6 km, 51 minutes at 8:30 /km, for someone whose longest run ever was 20.
 */
import { describe, expect, it } from "vitest";
import { returnRunWhy } from "@/lib/returnRunWhy";
import {
  LONG_RUN_TIERS,
  generateRacePlanV2,
  generateRollingPlan,
} from "../runScheduler";
import {
  NEW_RUNNER_LONG_RUN_IDS,
  isRunWalkTemplateId,
} from "@/lib/workoutTemplates";
import { generateSchedule } from "@/lib/scheduleUtils";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { DatedRun } from "../layoffDetection";
import {
  newRunnerBuildMinutes,
  newRunnerLongRuns,
  newRunnerUntil,
  runWalkProgressFor,
} from "../newRunner";
import {
  addDays,
  comeBack,
  follow,
  halfRunner,
  idsOf,
  mondayOf,
  minutesOf,
  newRunner,
  openOn,
  plannedFrom,
  raceIn,
  seasonDay,
  seasonMornings,
  startSeason,
  typeOf,
  type ReturnRunner,
  type SeasonAt,
} from "@/test/runReturns";

/** The longest run ever done, in minutes: a run-walk session's longest run
 *  in one go is at most the ladder's last 20. */
const longestDone = (at: SeasonAt) =>
  Math.max(
    20,
    ...at.runs
      .filter((run) => !isRunWalkTemplateId(run.templateId!))
      .map((run) => run.duration! / 60)
  );
const minutesPlanned = (at: SeasonAt, day: string) =>
  idsOf(plannedFrom(at, day))
    .filter((id) => typeOf(id) !== "race")
    .map((id) => minutesOf(id, at.easyPace));

describe("a new runner back from a break", () => {
  const fiveK = seasonMornings(newRunner(raceIn(14, "5k", 3)), 13);

  it("starts from 20 minutes after six weeks away, not from 6 km", () => {
    for (const how of ["opened", "mondays", "closed", "rebuilt"] as const) {
      const { at, back } = comeBack(fiveK, seasonDay(8), 42, how);
      expect(idsOf(plannedFrom(at, back)), how).toEqual([
        "easy_20",
        "easy_20",
        "5k_race",
      ]);
    }
    const tenK = seasonMornings(newRunner(raceIn(18, "10k", 3)), 8);
    for (const how of ["opened", "mondays", "closed", "rebuilt"] as const) {
      const { at, back } = comeBack(tenK, seasonDay(8), 42, how);
      expect(idsOf(plannedFrom(at, back)), how).toEqual([
        "easy_20",
        "easy_20",
        "easy_20",
      ]);
      // And from there five minutes a week: 20 again, then 30.
      const next = addDays(back, 7);
      const later = openOn(follow(at, back, next), next);
      expect(Math.max(...minutesPlanned(later, next)), how).toBe(20);
    }
  });

  const seasons: [string, ReturnRunner, number][] = [];
  for (const pace of [390, 510, 600])
    for (const [name, answers, weeks] of [
      ["5K in 14 weeks", raceIn(14, "5k", 3), 14],
      ["10K in 18 weeks", raceIn(18, "10k", 3), 18],
      ["marathon in 24 weeks", raceIn(24, "marathon", 3), 24],
      ["no date", { runMode: "freeform", rollingGoal: "build_10k" }, 24],
    ] as const)
      seasons.push([
        `${name} at ${String(pace)}`,
        newRunner(answers, pace),
        weeks,
      ]);

  it("never opens a week above their longest run and five minutes", () => {
    let checked = 0;
    for (const [name, who, weeks] of seasons) {
      const mornings = seasonMornings(who, 9);
      for (const from of [7, 8, 9])
        for (const days of [14, 21, 28, 42]) {
          const back = addDays(seasonDay(from), days);
          if (back > seasonDay(weeks - 1)) continue;
          const { at } = comeBack(mornings, seasonDay(from), days, "closed");
          const label = `${name}, ${String(days)} days off from week ${String(from)}`;
          // A run's minutes come back through its km, a hair off.
          expect(
            Math.max(0, ...minutesPlanned(at, back)),
            label
          ).toBeLessThanOrEqual(longestDone(at) + 5.01);
          checked += 1;
        }
    }
    expect(checked).toBeGreaterThanOrEqual(120);
  }, 120_000);

  /* Someone who ran two of their three days a week and took week 9 off had
     never run more than 30 minutes, and week 12 asked for 50. */
  it("goes no more than a rung past their longest run when runs are missed", () => {
    let checked = 0;
    const slow = (answers: ReturnRunner["answers"], weeks: number) =>
      [
        `${String(weeks)} weeks at 630`,
        newRunner(answers, 630),
        weeks,
      ] as const;
    for (const [name, who, weeks] of [
      ...seasons,
      slow(raceIn(14, "5k", 3), 14),
      slow(raceIn(18, "10k", 3), 18),
    ]) {
      // A rung is about ten minutes, or the plans' own 2 km (13 minutes at
      // 6:30 /km), which a marathon's long run goes up from the start. A
      // rung run to within 5% is done.
      if (name.startsWith("marathon")) continue;
      for (const missed of [0, 1, 2])
        for (const off of [9, 11]) {
          let at = startSeason(who);
          for (let week = 1; week <= Math.min(weeks - 1, 16); week++) {
            const monday = seasonDay(week);
            at = openOn(at, monday);
            const dates = plannedFrom(at, monday).map((run) => run.date!);
            if (week > 6)
              expect(
                Math.max(0, ...minutesPlanned(at, monday)),
                `${name}, missing run ${String(missed)}, week ${String(off)} off: week ${String(week)}`
              ).toBeLessThanOrEqual(longestDone(at) / 0.95 + 13.01);
            for (const [i, date] of dates.entries())
              if (week !== off && i !== missed)
                at = follow(at, date, addDays(date, 1));
            checked += 1;
          }
        }
    }
    expect(checked).toBeGreaterThan(500);
  }, 120_000);

  it("says the run the week starts from, once", () => {
    const tenK = seasonMornings(newRunner(raceIn(18, "10k", 3)), 9);
    // Three weeks away from week 9: the 30 minutes of week 8 is in the month.
    const { at, back } = comeBack(tenK, seasonDay(9), 21);
    const why = plannedFrom(at, back).map((run) =>
      returnRunWhy(run, at.state.runDays, at.state.runPlan?.comingBack, "km")
    );
    expect(why.at(-1)).toBe(
      "This week starts from your last long run: 30 minutes."
    );
    expect(
      why.filter((line) => line?.startsWith("This week starts"))
    ).toHaveLength(1);
  });

  it("goes by the calendar for someone whose app has no saved runs", () => {
    // Eng1 call 13's STATUS: with nothing saved the calendar's climb stays.
    const until = seasonDay(7);
    const now = seasonDay(12);
    const progress = (runs: DatedRun[] | null) =>
      runWalkProgressFor({
        stored: { until, stageStartedWeek: until, weighedTo: until },
        calendarUntil: until,
        weekKey: now,
        runsReadOn: now,
        runs,
      })?.buildFrom;
    expect(progress([])).toBeUndefined();
    expect(progress(null)).toBeUndefined();
    // One 20-minute run in the month: 25 minutes, not the calendar's 50.
    const from = progress([
      { date: seasonDay(8), duration: 1200, distance: 2400 } as DatedRun,
    ]);
    expect(newRunnerBuildMinutes(now, until, from)).toBe(25);
  });

  it("changes nothing for someone who ran before", () => {
    const mornings = seasonMornings(halfRunner(), 9);
    const { at } = comeBack(mornings, seasonDay(8), 21);
    expect(at.state.runPlan?.blockInputs?.runWalk ?? null).toBeNull();
    expect(
      plannedFrom(at, mondayOf(seasonDay(11))).some(
        (run) => run.trainingBasis?.reason === "build"
      )
    ).toBe(false);
  });
});

describe("a new runner's long-run ladder", () => {
  const tiers = LONG_RUN_TIERS;

  it("steps about ten minutes at their own pace, to the race's distance", () => {
    expect(newRunnerLongRuns(tiers, 600, "10k").map((r) => r.id)).toEqual([
      "easy_20",
      "easy_30",
      "easy_40",
      "easy_50",
      "long_6k",
      "long_7k",
      "long_8k",
      "long_9k",
      "long_10k",
    ]);
    // At 5:00 /km 2 km is ten minutes: the plans' own rungs.
    expect(newRunnerLongRuns(tiers, 300, "10k").map((r) => r.id)).toEqual([
      "easy_20",
      "long_6k",
      "long_8k",
      "long_10k",
    ]);
    for (const pace of [300, 360, 420, 480, 540, 600, 660])
      for (const distance of ["10k", null]) {
        const rungs = newRunnerLongRuns(tiers, pace, distance);
        // No such plan's long run passes 10 km (`ROLLING_SPECS`).
        const close = rungs.filter((rung) => rung.km <= 10);
        close.slice(1).forEach((rung, i) => {
          const step = rung.minutes - close[i].minutes;
          expect(step, `${rung.id} at ${String(pace)}`).toBeGreaterThan(0);
          expect(step, `${rung.id} at ${String(pace)}`).toBeLessThanOrEqual(15);
        });
      }
  });

  const start = "2026-09-07";
  const until = newRunnerUntil("new", start);
  const base = {
    recentLayoff: "none" as const,
    weekSchedule: generateSchedule(0, 3),
    weeklyRunDays: 3,
    currentDate: start,
    weekStart: start,
  };
  const race = (
    distance: "5k" | "10k" | "half" | "marathon",
    weeks: number,
    more: object
  ) =>
    generateRacePlanV2({
      ...base,
      raceGoal: {
        distance,
        targetDate: localDateString(
          addLocalDays(parseLocalDate(start), weeks * 7 - 1)
        ),
      },
      ...more,
    }).weeks;

  it("holds a new runner's 5K and 10K to the race's distance", () => {
    // 40 minutes is the run that opens faster running, so a quicker
    // runner's 5K may pass 5 km to reach it. Long plans open with a base
    // that has reached the ladder's end before the block starts.
    for (const [distance, km] of [
      ["5k", 5],
      ["10k", 10],
    ] as const)
      for (const pace of [330, 480, 600])
        for (let weeks = 8; weeks <= 44; weeks += 3)
          for (const run of race(distance, weeks, {
            newRunnerUntil: until,
            easyPaceSPerKm: pace,
          }).flat())
            if (run.type === "long")
              expect(
                minutesOf(run.templateId, pace),
                `${distance}, ${String(weeks)} weeks: ${run.templateId}`
              ).toBeLessThanOrEqual(Math.max(40, (km * pace) / 60) + 0.01);
  });

  it("is no one else's", () => {
    const ids = [
      ...(["5k", "10k", "half", "marathon"] as const).flatMap((distance) =>
        [8, 12, 16, 24].flatMap((weeks) =>
          [330, 600].flatMap((easyPaceSPerKm) =>
            race(distance, weeks, { newRunnerUntil: null, easyPaceSPerKm })
          )
        )
      ),
      ...race("marathon", 24, { newRunnerUntil: until, easyPaceSPerKm: 600 }),
      ...generateRollingPlan({
        ...base,
        goal: "build_10k",
        planWeek: 0,
        easyPaceSPerKm: 600,
        newRunnerUntil: null,
        weeks: 24,
      }),
    ]
      .flat()
      .map((run) => run.templateId);
    expect(ids.filter((id) => NEW_RUNNER_LONG_RUN_IDS.has(id))).toEqual([]);
  });
});
