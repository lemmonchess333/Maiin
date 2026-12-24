/**
 * The weeks back from a break, as one ramp (A1, A2): for every kind of
 * runner and every break of 7 to 40 days, the six weeks from the day they
 * are back. One day more off never gives more running, a longer long run or
 * more hard sessions in any of them; the weeks climb by steps a coach would
 * give; and no return holds the longest run of the runner's life.
 *
 * The rule is read off the generators, which lay a plan's weeks out in one
 * pass. A few whole returns are then lived through the app's own rollover
 * (`src/test/runReturns.ts`).
 */
import { describe, expect, it } from "vitest";
import {
  addDays,
  away,
  comeBack,
  follow,
  halfRunner,
  idsOf,
  longKmOf,
  marathonRunner,
  mondayOf,
  noDateRunner,
  openOn,
  plannedFrom,
  raceIn,
  seasonDay,
  seasonMornings,
  startSeason,
  tenKRunner,
  typeOf,
  type ReturnRunner,
  type SeasonAt,
} from "@/test/runReturns";
import { planningEasyPaceSPerKm } from "@/lib/runPaces";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import {
  comingBackOn,
  returnStarts,
  returnWeeks,
  type ComingBack,
  type DatedRun,
} from "../layoffDetection";
import type { ScheduledRunDay } from "../programTypes";
import { returnShare, returnWeekOf } from "../returnWeek";
import { generateRacePlanV2, generateRollingPlan } from "../runScheduler";

const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;

const runner = (
  answers: ReturnRunner["answers"],
  distanceM: number,
  timeS: number,
  weeklyMinutes: number,
  longestMinutes: number,
  easyPace: number
): ReturnRunner => ({
  answers,
  race: { distanceM, timeS },
  weeklyMinutes,
  longestMinutes,
  easyPace,
});
/** 2:29 for the marathon, six runs and eight hours a week. */
const quick = runner(raceIn(16, "marathon", 6), 42_195, 8940, 480, 140, 265);
/** Two short runs a week at 8:30 /km, the longest 35 minutes. */
const slow = runner(raceIn(16, "10k", 2), 5000, 2400, 60, 35, 510);

/** Each with the weeks and days (0 is Monday) they come back on: early and
 *  late in the plan, midweek and at a weekend. */
interface Case {
  who: ReturnRunner;
  weeks: number;
  back: [week: number, day: number][];
  /** Inside a new runner's first weeks until this day. */
  newRunnerUntil?: string;
}
const CASES: Record<string, Case> = {
  "a 2:29 marathoner on six runs": {
    who: quick,
    weeks: 16,
    back: [
      [8, 0],
      [9, 6],
      [10, 3],
    ],
  },
  "a marathoner on five runs": {
    who: marathonRunner(),
    weeks: 18,
    back: [
      [9, 0],
      [12, 6],
      [14, 3],
    ],
  },
  "a half marathoner on six runs": {
    who: runner(raceIn(16, "half", 6), 21_097.5, 4920, 400, 110, 285),
    weeks: 16,
    back: [
      [9, 0],
      [11, 5],
    ],
  },
  "a half marathoner on three runs": {
    who: halfRunner(16, 3),
    weeks: 16,
    back: [
      [9, 0],
      [11, 6],
    ],
  },
  "a 10K runner on four runs": {
    who: tenKRunner(),
    weeks: 12,
    back: [
      [7, 0],
      [8, 3],
    ],
  },
  "a 5K runner on three runs": {
    who: runner(raceIn(16, "5k", 3), 5000, 1110, 150, 60, 300),
    weeks: 16,
    back: [
      [8, 0],
      [10, 4],
    ],
  },
  "no race date on six runs": {
    who: noDateRunner("faster_5k", 6),
    weeks: 20,
    back: [
      [9, 0],
      [12, 3],
    ],
  },
  "no race date on four runs": {
    who: noDateRunner(),
    weeks: 20,
    back: [
      [9, 0],
      [12, 3],
    ],
  },
  "a 50K runner on four runs": {
    who: runner(raceIn(20, "50k", 4), 42_195, 14_400, 300, 150, 370),
    weeks: 20,
    back: [
      [11, 0],
      [14, 0],
    ],
  },
  "a 100K runner on six runs": {
    who: runner(raceIn(24, "100k", 6), 42_195, 12_600, 480, 200, 350),
    weeks: 24,
    back: [
      [15, 0],
      [18, 2],
    ],
  },
  "a slow runner of 63 on three runs": {
    who: runner(raceIn(16, "half", 3), 5000, 2220, 110, 55, 500),
    weeks: 16,
    back: [
      [8, 0],
      [10, 4],
    ],
  },
  "a slow runner on two short runs": {
    who: slow,
    weeks: 16,
    back: [
      [9, 3],
      [10, 0],
    ],
  },
  "a new runner in their first weeks": {
    who: runner(raceIn(24, "10k", 3), 5000, 2400, 60, 20, 480),
    weeks: 24,
    back: [
      [7, 0],
      [10, 0],
    ],
    newRunnerUntil: seasonDay(11),
  },
};

/** The plan's weeks from its first, laid out in one pass, for a runner whose
 *  return is `comingBack`. */
function weeksOf(
  { who, weeks, newRunnerUntil }: Case,
  comingBack: ComingBack | null
): ScheduledRunDay[][] {
  const { profile } = startSeason(who);
  const shared = {
    weekSchedule: profile.weekSchedule!,
    weeklyRunDays: who.answers.weeklyRunDays!,
    currentDate: seasonDay(1),
    weekStart: seasonDay(1),
    recentLayoff: "none" as const,
    easyPaceSPerKm: planningEasyPaceSPerKm(profile.runFitness),
    runningBaseline: newRunnerUntil ? null : profile.runningBaseline,
    newRunnerUntil,
    comingBack,
  };
  return who.answers.rollingGoal
    ? generateRollingPlan({
        ...shared,
        goal: who.answers.rollingGoal,
        planWeek: 0,
        weeks,
      })
    : generateRacePlanV2({ ...shared, raceGoal: profile.raceGoal! }).weeks;
}

const minutesOf = (id: string, pace: number) => {
  const { type, config, estimatedDuration } = templateOf(id);
  return type === "long" && config.targetDistanceKm
    ? (config.targetDistanceKm * pace) / 60
    : estimatedDuration;
};
/** Tempo and intervals, and a back-to-back run. */
const isHard = (id: string) =>
  ["tempo", "intervals"].includes(typeOf(id)) ||
  !!templateOf(id).config.backToBack;
const isLong = (id: string) =>
  typeOf(id) === "long" && !templateOf(id).config.backToBack;

const weekOf = (ids: readonly string[], pace: number) => ({
  ids: ids.join(" "),
  minutes: Math.round(ids.reduce((sum, id) => sum + minutesOf(id, pace), 0)),
  /** The long run in minutes, or the easy run in its place. */
  long: Math.round(
    Math.max(0, ...ids.filter(isLong).map((id) => minutesOf(id, pace)))
  ),
  hard: ids.filter(isHard).length,
});
type Week = ReturnType<typeof weekOf>;

const WEEKS_READ = 6;
const FROM = 7;
const TO = 40;

/** Every return of a case: for each day back, the six weeks from it by the
 *  days off, for the same person whatever the break. */
function returnsOf(one: Case) {
  const plan = weeksOf(one, null);
  const all = plan.flat().filter((run) => !!run.date);
  const pace = one.who.easyPace;
  return one.back.map(([week, day]) => {
    const from = seasonDay(week, day);
    // Back on the first day from it that the plan has a run.
    const back = all
      .map((run) => run.date!)
      .sort()
      .find((d) => d >= from)!;
    const done: DatedRun[] = all
      .filter((run) => run.date! <= addDays(back, -FROM))
      .map((run) => ({
        date: run.date,
        templateId: run.templateId,
        activityType: run.type,
        duration: minutesOf(run.templateId, pace) * 60,
        distance: (minutesOf(run.templateId, pace) * 60_000) / pace,
      }));
    // The running before the break: a month of it, whatever the days off.
    const { before } = comingBackOn(done, addDays(done.at(-1)!.date!, 21), {
      runDays: plan.flat(),
    })!;
    const first = plan.findIndex((w) => w[0]?.weekKey === mondayOf(back));
    const weeksFor = (comingBack: ComingBack | null) =>
      weeksOf(one, comingBack)
        .slice(first, first + WEEKS_READ)
        .map((runs) => ({
          runs,
          whole: weekOf(idsOf(runs), pace),
          ahead: weekOf(idsOf(runs.filter((run) => run.date! >= back)), pace),
        }));
    return {
      back,
      before,
      never: weeksFor(null),
      off: Array.from({ length: TO - FROM + 1 }, (_, i) => {
        const daysOff = FROM + i;
        const comingBack: ComingBack = {
          lastRun: addDays(back, -daysOff),
          back,
          daysOff,
          before,
        };
        return { daysOff, comingBack, weeks: weeksFor(comingBack) };
      }),
    };
  });
}

/** The most a week may hold over the longest week back before it: the larger
 *  of two fifths and 50 minutes. A return's shares step up faster than a
 *  build's 15%, on the way to running the person has done, and runs come in
 *  tens of minutes. Tropos heuristics. */
const STEP_SHARE = 1.4;
const STEP_MINUTES = 50;
/** The most a long run grows by: half an hour, or a rung of 2 km where that
 *  is longer; and a minute, as weeks are read in whole ones. */
const longStep = (pace: number) => Math.max((2 * pace) / 60, 30) + 1;

describe.each(Object.entries(CASES))("%s", (_, one) => {
  const pace = one.who.easyPace;
  const returns = returnsOf(one);

  it("one more day off never gives more, in any of six weeks", () => {
    for (const { back, off } of returns)
      off.slice(1).forEach(({ daysOff, weeks }, i) =>
        weeks.forEach(({ ahead }, week) => {
          const fewer = off[i].weeks[week].ahead;
          for (const key of ["minutes", "long", "hard"] as const)
            expect
              .soft(
                ahead[key],
                `back ${back}, ${daysOff} days off, week ${week + 1}, ${key}: ${ahead.ids} after ${fewer.ids}`
              )
              .toBeLessThanOrEqual(fewer[key]);
        })
      );
  });

  it("climbs back by steps, and never past the plan", () => {
    for (const { back, never, off } of returns)
      for (const { daysOff, weeks } of off) {
        let most: Week | undefined;
        weeks.forEach(({ runs, whole }, week) => {
          // Race week is the race's, and the two days a weekend return
          // leaves of its week are no week to climb from.
          if (
            runs.some((run) => run.type === "race") ||
            runs[0].weekKey! < returnStarts(back)
          )
            return;
          const label = `back ${back}, ${daysOff} days off, week ${week + 1}: ${whole.ids}`;
          expect.soft(whole.minutes, label).toBeLessThanOrEqual(
            // A trial held back leaves the plan's own, longer session.
            never[week].whole.minutes + 25
          );
          expect
            .soft(whole.long, label)
            .toBeLessThanOrEqual(never[week].whole.long);
          if (most) {
            expect
              .soft(whole.minutes, `${label} after ${most.ids}`)
              .toBeLessThanOrEqual(
                Math.ceil(
                  Math.max(
                    most.minutes * STEP_SHARE,
                    most.minutes + STEP_MINUTES
                  )
                )
              );
            if (most.long > 0)
              expect
                .soft(whole.long, `${label} after ${most.ids}`)
                .toBeLessThanOrEqual(most.long + longStep(pace));
          }
          most = {
            ...whole,
            minutes: Math.max(whole.minutes, most?.minutes ?? 0),
            long: Math.max(whole.long, most?.long ?? 0),
          };
        });
      }
  });

  it("holds no longest run ever, no first back-to-back weekend and no time trial in the return", () => {
    for (const { back, before, off } of returns)
      for (const { daysOff, comingBack, weeks } of off)
        weeks.forEach(({ runs, whole, ahead }) => {
          const label = `back ${back}, ${daysOff} days off, ${runs[0].weekKey}: ${whole.ids}`;
          const at = returnWeekOf(comingBack, runs[0].weekKey!);
          const isRaceWeek = runs.some((run) => run.type === "race");
          if (runs[0].weekKey! < addDays(back, 15))
            expect.soft(whole.ids, label).not.toContain("time_trial");
          if (!at || isRaceWeek) return;
          expect.soft(whole.ids, label).not.toContain("time_trial");
          // A rung within 5% of the longest run is that run.
          expect
            .soft(whole.long * 0.95, label)
            .toBeLessThanOrEqual(before.longestMinutes);
          if (!before.backToBack)
            expect.soft(whole.ids, label).not.toContain("back_to_back");
          expect.soft(ahead.hard, label).toBeLessThanOrEqual(at.hard);
        });
  });

  it("starts on an easy run, keeps strides, and gives the plan its own sessions back the week after", () => {
    for (const { back, never, off } of returns)
      for (const { daysOff, comingBack, weeks } of off)
        weeks.forEach(({ runs, whole }, week) => {
          const label = `back ${back}, ${daysOff} days off, week ${week + 1}: ${whole.ids}`;
          const plan = never[week];
          if (runs.some((run) => run.type === "race")) {
            expect.soft(whole.ids, label).toBe(plan.whole.ids);
            return;
          }
          const first = runs
            .filter((run) => run.date! >= back)
            .sort((a, b) => a.date!.localeCompare(b.date!))[0];
          if (week === 0) expect.soft(first?.type, label).toBe("easy");
          const at = returnWeekOf(comingBack, runs[0].weekKey!);
          if (!at) {
            if (!plan.whole.ids.includes("back_to_back"))
              expect.soft(whole.hard, label).toBe(plan.whole.hard);
            return;
          }
          // An easy week of runs long enough keeps some quick running.
          const canStride = runs.filter(
            (run) =>
              run.type === "easy" &&
              run !== first &&
              // Not the easy run a short long run is.
              plan.runs.find((own) => own.date === run.date)?.type !== "long" &&
              run.date! > back &&
              minutesOf(run.templateId, pace) >= 30 &&
              !run.templateId.startsWith("run_walk")
          );
          const hadQuick = /strides|tempo|x|progression|hills|fartlek/.test(
            plan.whole.ids
          );
          if (whole.hard === 0 && canStride.length > 0 && hadQuick)
            expect.soft(whole.ids, label).toContain("strides");
        });
  });
});

describe("the ramp's shares", () => {
  const weeksOff = (days: number) =>
    Array.from({ length: returnWeeks(days) }, (_, week) =>
      Math.round(returnShare(days, week) * 100)
    );

  it.each([
    [7, [100]],
    [10, [83, 93]],
    [12, [74, 89]],
    [14, [68, 85, 95]],
    [17, [60, 80, 90]],
    [21, [54, 71, 83, 94]],
    [28, [48, 60, 72, 83, 94]],
    [35, [45, 55, 64, 74, 84, 94]],
    [42, [43, 51, 60, 70, 79, 90]],
  ])("%i days off: %j", (days, shares) => {
    expect(weeksOff(days)).toEqual(shares);
  });

  it("falls by a few points a day, in every week of it", () => {
    for (let days = 8; days <= 60; days++)
      for (let week = 0; week < 8; week++) {
        const fall = returnShare(days - 1, week) - returnShare(days, week);
        expect(fall, `${days} days, week ${week + 1}`).toBeGreaterThanOrEqual(
          0
        );
        expect(fall, `${days} days, week ${week + 1}`).toBeLessThan(0.11);
      }
  });
});

const returnOf = (at: SeasonAt) => at.state.runPlan!.comingBack!;

/** The weeks from the day back as the app gives them, each run as planned. */
function livedFrom(at: SeasonAt, back: string, count: number): Week[] {
  const weeks: Week[] = [];
  for (let day = back; weeks.length < count;) {
    at = openOn(at, day);
    weeks.push(weekOf(idsOf(plannedFrom(at, day)), at.easyPace));
    const next = addDays(mondayOf(day), 7);
    at = follow(at, day, next);
    day = next;
  }
  return weeks;
}

describe("a return lived through the app", () => {
  const mornings = seasonMornings(quick, 14);
  /** Off from the season's week 10 back. */
  const lived = (days: number, count: number) => {
    const { at, back } = comeBack(
      mornings,
      addDays(seasonDay(10), 1 - days),
      days
    );
    return livedFrom(at, back, count);
  };

  it("a quick marathoner's long runs and hard sessions, week by week", () => {
    const shape = (weeks: Week[]) =>
      weeks.map((week) => [longKmOf(week.ids.split(" ")), week.hard]);
    expect(shape(lived(7, 2))).toEqual([
      [30, 1],
      [32, 2],
    ]);
    expect(shape(lived(10, 3))).toEqual([
      [24, 0],
      [28, 1],
      [32, 2],
    ]);
    // The fourth week is the taper's first.
    expect(shape(lived(14, 4))).toEqual([
      [20, 0],
      [24, 1],
      [26, 1],
      [24, 1],
    ]);
    expect(shape(lived(21, 5))).toEqual([
      [16, 0],
      [18, 0],
      [20, 1],
      [22, 1],
      [18, 1],
    ]);
  });

  it("carries on up to the plan's week once the break is older than the runs read", () => {
    // Six runs a week: 20 of them are three weeks and a bit.
    const weeks = lived(24, 5);
    weeks.slice(1).forEach((week, i) => {
      expect(week.minutes, week.ids).toBeLessThanOrEqual(
        weeks[i].minutes * STEP_SHARE
      );
      expect(week.long, week.ids).toBeLessThanOrEqual(
        weeks[i].long + longStep(quick.easyPace)
      );
    });
    expect(weeks.map((week) => week.hard)).toEqual([0, 0, 1, 1, 1]);
  });

  it("a short return week costs no session once the return is over", () => {
    const who = CASES["no race date on six runs"].who;
    const season = seasonMornings(who, 16);
    const { at, back } = comeBack(season, addDays(seasonDay(9), -13), 14);
    const weeks = livedFrom(at, back, 7);
    const planned = weeks.map(
      (_, i) =>
        weekOf(
          idsOf(
            plannedFrom(
              openOn(season.get(seasonDay(9 + i))!, seasonDay(9 + i)),
              seasonDay(9 + i)
            )
          ),
          who.easyPace
        ).hard
    );
    expect(weeks.slice(3).map((week) => week.hard)).toEqual(planned.slice(3));
  });

  const jog = (at: SeasonAt, day: string, minutes: number): SeasonAt => ({
    ...at,
    runs: [
      ...at.runs,
      {
        date: day,
        duration: minutes * 60,
        distance: (minutes * 60_000) / at.easyPace,
        activityType: "easy",
      } as DatedRun,
    ],
  });

  it("a short test jog ends no break, and 20 minutes do", () => {
    const back = seasonDay(10);
    const from = addDays(back, -23);
    const twoDaysOn = addDays(back, 2);
    const after = (minutes: number | null) => {
      let at = away(mornings.get(from)!, from, addDays(back, -1), "opened");
      if (minutes) at = jog(at, addDays(back, -1), minutes);
      return openOn(
        away(at, addDays(back, -1), twoDaysOn, "opened"),
        twoDaysOn
      );
    };
    const daysOff = (at: SeasonAt) => at.state.runPlan?.comingBack?.daysOff;
    expect(idsOf(plannedFrom(after(5), back))).toEqual(
      idsOf(plannedFrom(after(null), back))
    );
    expect(daysOff(after(5))).toBe(26);
    expect(daysOff(after(20))).toBe(23);
  });

  it("someone whose own runs are ten minutes is back with five", () => {
    const day = (n: number) => addDays("2027-03-01", n);
    const five = { date: day(0), duration: 300, distance: 600 };
    const daysOff = (minutes: number) => {
      const templateId = `easy_${minutes}`;
      const last = {
        date: day(-14),
        duration: minutes * 60,
        distance: minutes * 120,
      };
      return comingBackOn([last, five], day(1), {
        runDays: [-7, 0, 2].map((n) => ({ date: day(n), templateId })),
      })?.daysOff;
    };
    expect(daysOff(10)).toBe(14);
    expect(daysOff(40)).toBe(15);
  });

  it("a second break starts from what was left of the first", () => {
    const { at, back } = comeBack(mornings, seasonDay(6), 24);
    // Four days back, then ten more off.
    const again = addDays(back, 4);
    const returned = addDays(again, 9);
    const at2 = openOn(
      away(follow(at, back, again), again, returned, "opened"),
      returned
    );
    const coming = returnOf(at2);
    const last = at2.runs
      .map((run) => run.date!)
      .sort()
      .at(-1)!;
    const days = (from: string, to: string) =>
      Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
    expect(coming.daysOff).toBe(
      days(last, returned) + returnOf(at).daysOff - days(back, last)
    );
    expect(coming.before.longestKm).toBe(returnOf(at).before.longestKm);
  });

  it("someone on two short runs keeps both, each 20 minutes or more", () => {
    const season = seasonMornings(slow, 13);
    for (const days of [10, 14, 20]) {
      const { at, back } = comeBack(
        season,
        addDays(seasonDay(9), 1 - days),
        days
      );
      for (const week of livedFrom(at, back, 3)) {
        const ids = week.ids.split(" ");
        expect(ids).toHaveLength(2);
        for (const id of ids)
          expect(minutesOf(id, slow.easyPace)).toBeGreaterThanOrEqual(20);
      }
    }
  });
});
