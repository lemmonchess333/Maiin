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
import { describe, expect, it, vi } from "vitest";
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

// Seasons lived a day at a time through the app's own rollover: a second or
// so each, and more on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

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
  before: { race: { distanceM, timeS }, weeklyMinutes, longestMinutes },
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
/** B6: a long run with race pace in it is one of its week's two hard days,
 *  and the week gives up a session for it. */
const isRacePaceLong = (ids: string) => /\blong_\d+k_h?mp\b/.test(ids);
const isLong = (id: string) =>
  typeOf(id) === "long" && !templateOf(id).config.backToBack;

/** B7: an easy run that offers the trial in Keep fit, which is a hard day
 *  for whoever takes it. */
const offersTrial = (run: ScheduledRunDay) =>
  run.trainingBasis?.reason === "trialOffer";

const weekOf = (ids: readonly string[], pace: number, offers = 0) => ({
  ids: ids.join(" "),
  minutes: Math.round(ids.reduce((sum, id) => sum + minutesOf(id, pace), 0)),
  /** The long run in minutes, or the easy run in its place. */
  long: Math.round(
    Math.max(0, ...ids.filter(isLong).map((id) => minutesOf(id, pace)))
  ),
  hard: ids.filter((id) => isHard(id) || isRacePaceLong(id)).length + offers,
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
        .map((runs) => {
          const read = (some: ScheduledRunDay[]) =>
            weekOf(idsOf(some), pace, some.filter(offersTrial).length);
          return {
            runs,
            whole: read(runs),
            ahead: read(runs.filter((run) => run.date! >= back)),
          };
        });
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
 *  of two fifths and 55 minutes. A return's shares step up faster than a
 *  build's 15%, on the way to running the person has done, and runs come in
 *  tens of minutes and the long run in rungs of 2 km. It was 50 until Keep
 *  fit had room to grow (B7): 200 minutes a week, 19 days off, is 127 and
 *  then 182 where the plan's own is 224. Tropos heuristics. */
const STEP_SHARE = 1.4;
const STEP_MINUTES = 55;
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
            if (plan.whole.ids.includes("back_to_back")) return;
            // B6: a long run still climbing back holds no race pace. Two
            // sessions a week get back the one it took the place of; a week
            // with room for one keeps that one.
            const isTwoSessions =
              runs.length > 3 || !isRacePaceLong(plan.whole.ids);
            expect.soft(whole.hard, label).toBeLessThanOrEqual(plan.whole.hard);
            expect
              .soft(whole.hard, label)
              .toBeGreaterThanOrEqual(
                plan.whole.hard - (isTwoSessions ? 0 : 1)
              );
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

  it("a test jog ends no break, before the week is rebuilt and after it, and 20 minutes do", () => {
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
    for (const minutes of [5, 12]) {
      const at = after(minutes);
      expect(daysOff(at), `${minutes} minutes`).toBe(26);
      // Their weeks back hold runs of 20 minutes, and read the same.
      const next = openOn(
        follow(at, twoDaysOn, addDays(back, 14)),
        addDays(back, 14)
      );
      expect(daysOff(next), `${minutes} minutes`).toBe(26);
    }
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

/** A season's weeks as the app gives them, `count` of them from the Monday
 *  of week `week`. */
const planned = (
  season: ReadonlyMap<string, SeasonAt>,
  week: number,
  count: number,
  pace: number
): Week[] =>
  Array.from({ length: count }, (_, i) => {
    const day = seasonDay(week + i);
    return weekOf(idsOf(plannedFrom(openOn(season.get(day)!, day), day)), pace);
  });

describe("a return ends, however long the break and however often they run", () => {
  const BACK = 9;
  const LIVED = 12;
  describe.each([4, 5, 6])("%i runs a week, no race date", (days) => {
    const who = noDateRunner("faster_5k", days);
    const season = seasonMornings(who, BACK + LIVED);
    const never = planned(season, BACK, LIVED, who.easyPace);

    it.each([28, 35, 45])("%i days off", (daysOff) => {
      const back = seasonDay(BACK);
      let { at } = comeBack(season, addDays(back, 1 - daysOff), daysOff - 1);
      at = openOn(at, back);
      const { daysOff: read } = returnOf(at);
      const weeks: Week[] = [];
      for (let i = 0; i < LIVED; i++) {
        const day = seasonDay(BACK + i);
        at = openOn(at, day);
        weeks.push(weekOf(idsOf(plannedFrom(at, day)), who.easyPace));
        const kept = at.state.runPlan?.comingBack;
        // The day back never moves, so each week of the return is given once.
        if (kept) expect(kept.back, `week ${i + 1}`).toBe(back);
        expect(returnWeekOf(kept, day)?.week, `week ${i + 1}`).toBe(
          i < returnWeeks(read) ? i + 1 : undefined
        );
        at = follow(at, day, seasonDay(BACK + i + 1));
      }
      // The week after it holds the plan's own sessions, and within a month
      // its own week is back, to stay.
      weeks.slice(returnWeeks(read)).forEach((week, i) => {
        const own = never[returnWeeks(read) + i];
        expect(week.hard, week.ids).toBe(own.hard);
        if (i < 4) return;
        // Its easy runs may still be a step or two of ten minutes under.
        expect(week.long, week.ids).toBe(own.long);
        expect(week.minutes, week.ids).toBeGreaterThanOrEqual(
          0.9 * own.minutes
        );
      });
    });
  });

  it("a 100K runner four weeks off climbs on to the long runs and the weekends before the taper", () => {
    const who = runner(raceIn(26, "100k", 5), 42_195, 13_200, 420, 180, 355);
    const season = seasonMornings(who, 22);
    const { at, back } = comeBack(season, addDays(seasonDay(11), -27), 27);
    const weeks = livedFrom(at, back, 12);
    expect(weeks[11].long).toBeGreaterThanOrEqual(240);
    expect(weeks[11].ids).toContain("back_to_back");
  });
});

describe("one run a week through busy weeks", () => {
  it.each([
    [3, tenKRunner(14, 3), 7],
    [4, marathonRunner(18, 4), 8],
    [5, halfRunner(16, 5), 7],
  ] as const)(
    "%i runs a week, only the long run kept: a week off each time, not three weeks",
    (_, who, from) => {
      const season = seasonMornings(who, from + 6);
      for (const busy of [3, 4]) {
        let at = season.get(seasonDay(from))!;
        const kept: number[] = [];
        for (let week = from; week < from + busy; week++) {
          at = openOn(at, seasonDay(week));
          const long = weekOf(
            idsOf(plannedFrom(at, seasonDay(week))),
            who.easyPace
          ).long;
          const longDay = plannedFrom(at, seasonDay(week)).at(-1)!.date!;
          at = away(at, seasonDay(week), longDay, "opened");
          // The day itself still holds the long run the week was given.
          const today = idsOf(plannedFrom(openOn(at, longDay), longDay));
          expect(weekOf(today, who.easyPace).long, today.join(" ")).toBe(long);
          kept.push(long);
          at = follow(at, longDay, seasonDay(week + 1));
        }
        const day = seasonDay(from + busy);
        at = openOn(at, day);
        expect(at.state.runPlan?.comingBack?.daysOff).toBeLessThan(10);
        const next = weekOf(idsOf(plannedFrom(at, day)), who.easyPace);
        const own = planned(season, from + busy, 1, who.easyPace)[0];
        // No shorter than a long run of the last two weeks, unless the plan
        // itself steps back.
        expect(next.long, next.ids).toBeGreaterThanOrEqual(
          Math.min(own.long, ...kept.slice(-2))
        );
        expect(next.hard, next.ids).toBe(Math.min(1, own.hard));
      }
    }
  );

  it("ten days or more off again are added to what was left of a longer break", () => {
    const day = (n: number) => addDays("2027-03-01", n);
    const ran = (n: number): DatedRun => ({
      date: day(n),
      duration: 1800,
      distance: 5000,
    });
    const daysOff = (...days: number[]) =>
      comingBackOn(days.map(ran), day(0), null)?.daysOff;
    // 24 days off, back four days, then 10 more; then 9.
    expect(daysOff(-40, -38, -14, -10)).toBe(10 + 20);
    expect(daysOff(-47, -45, -21, -17)).toBe(17 + 20);
  });

  it("a week off adds nothing to a longer break, before it or after it", () => {
    const day = (n: number) => addDays("2027-03-01", n);
    // A run planned every day, so a week off misses some.
    const record = {
      runDays: Array.from({ length: 60 }, (_, i) => ({ date: day(-i) })),
    };
    const daysOff = (...days: number[]) =>
      comingBackOn(
        days.map((n) => ({ date: day(n), duration: 1800, distance: 5000 })),
        day(0),
        record
      )?.daysOff;
    // 7 days off, back two, then 10 more.
    expect(daysOff(-21, -19, -12, -10)).toBe(10);
    // 24 days off, back a day, then 8 more: what was left of the 24.
    expect(daysOff(-40, -33, -9, -8)).toBe(23);
  });
});

describe("ill in the first week of a plan", () => {
  describe.each([
    ["the quick marathoner", quick],
    ["the half marathoner on six", CASES["a half marathoner on six runs"].who],
  ] as const)("%s", (_, who) => {
    const season = seasonMornings(who, 1);
    it.each([
      [1, 9],
      [1, 21],
      [2, 14],
      [3, 28],
      [4, 14],
      [6, 9],
      [6, 21],
    ])(
      "off from day %i for %i days: the running they gave, not two runs",
      (start, days) => {
        const opening = weekOf(
          idsOf(plannedFrom(season.get(seasonDay(1))!, seasonDay(1))),
          who.easyPace
        );
        const { at, back } = comeBack(season, seasonDay(1, start), days);
        const lived = livedFrom(at, back, 7).slice(
          back === mondayOf(back) ? 0 : 1
        );
        expect(lived[0].minutes, lived[0].ids).toBeGreaterThanOrEqual(
          0.45 * opening.minutes
        );
        lived.slice(1).forEach((week, i) => {
          const last = lived[i];
          const most = Math.max(...lived.slice(0, i + 1).map((w) => w.minutes));
          expect(week.minutes, `${week.ids} after ${last.ids}`)
            // To the ten minutes a run comes in.
            .toBeLessThanOrEqual(
              Math.max(most * STEP_SHARE, most + STEP_MINUTES + 10)
            );
          expect(week.hard, week.ids).toBeLessThanOrEqual(last.hard + 1);
        });
      }
    );
  });
});

describe("what a week off costs the weeks after it", () => {
  /** `count` weeks from week `week`, back on its Monday after `days` off. */
  const after = (
    season: ReadonlyMap<string, SeasonAt>,
    week: number,
    days: number,
    count: number
  ) => {
    const back = seasonDay(week);
    const { at } = comeBack(season, addDays(back, 1 - days), days - 1);
    return livedFrom(at, back, count);
  };

  it.each([
    [
      "a 10K runner on three runs",
      runner(raceIn(14, "10k", 3), 10_000, 3480, 120, 55, 420),
      14,
    ],
    [
      "a 5K runner on two runs",
      runner(raceIn(12, "5k", 2), 5000, 2160, 75, 40, 465),
      12,
    ],
  ] as const)("%s keeps the sharpener before the race", (_, who, weeks) => {
    const season = seasonMornings(who, weeks);
    for (let week = weeks - 5; week <= weeks - 2; week++)
      for (const days of [8, 15]) {
        const lived = after(season, week, days, weeks - week);
        expect(lived.at(-1)!.ids, `back week ${week}, ${days} days`).toContain(
          "sharpener"
        );
      }
  });

  describe("a 5K runner on six short runs", () => {
    const who = runner(raceIn(12, "5k", 6), 5000, 1800, 200, 50, 430);
    const season = seasonMornings(who, 11);
    it.each([3, 4, 5, 6, 7, 8, 9])(
      "loses no session once it is over, back in week %i",
      (week) => {
        const own = planned(season, week, 11 - week, who.easyPace);
        for (const days of [7, 9, 14])
          after(season, week, days, 11 - week)
            .slice(returnWeeks(days))
            .forEach((one, i) => {
              expect(one.hard, `${days} days: ${one.ids}`).toBe(
                own[returnWeeks(days) + i].hard
              );
            });
      }
    );
  });

  it("a first back-to-back weekend put off starts at the plan's first size", () => {
    const who = runner(raceIn(26, "100k", 5), 42_195, 13_200, 420, 180, 355);
    const season = seasonMornings(who, 22);
    const weekend = ({ ids }: Week) =>
      Number(/back_to_back_(\d+)/.exec(ids)?.[1] ?? 0);
    const own = planned(season, 19, 4, who.easyPace).map(weekend);
    const first = own.find((minutes) => minutes > 0)!;
    for (const [week, days] of [
      [19, 7],
      [20, 7],
      [19, 14],
    ]) {
      const sizes = after(season, week, days, 23 - week)
        .map(weekend)
        .filter((minutes) => minutes > 0);
      if (sizes.length > 0) expect(sizes[0]).toBe(first);
      sizes
        .slice(1)
        .forEach((size, i) =>
          expect(size).toBeLessThanOrEqual(own.filter(Boolean)[i + 1])
        );
    }
  });
});
