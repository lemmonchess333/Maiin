/**
 * What a runner is given when they come back from a break (`returnWeek.ts`),
 * and that it is the same week however the app was used while they were
 * away.
 *
 * Seasons are the app's own: set up, rolled over and run as planned
 * (`src/test/runReturns.ts`).
 */
import { describe, expect, it } from "vitest";
import {
  comeBack,
  addDays,
  away,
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
  rebuildOn,
  seasonDay,
  seasonMornings,
  startSeason,
  tenKRunner,
  typeOf,
  type ReturnRunner,
  type SeasonAt,
} from "@/test/runReturns";
import type { ScheduledRunDay } from "../programTypes";
import { trialWaits, type ComingBack, type DatedRun } from "../layoffDetection";
import {
  firstHardBack,
  noLongerThanReplaced,
  onReturn,
  returnWeekOf,
} from "../returnWeek";
import { rollRunWeeks } from "../weekRollover";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";

const marathon = seasonMornings(marathonRunner(), 15);
const half = seasonMornings(halfRunner(), 14);

const before: ComingBack["before"] = {
  longestKm: 20,
  longestMinutes: 120,
  otherMinutes: 160,
  ranHard: true,
  backToBack: false,
};
/** Back on Monday 1 March 2027 but where `back` says. */
const returning = (
  daysOff: number,
  back = "2027-03-01",
  over: Partial<ComingBack["before"]> = {}
): ComingBack => ({
  lastRun: addDays(back, -daysOff),
  back,
  daysOff,
  before: { ...before, ...over },
});

/** What a return makes of weeks on the distance ladder at 6:00 /km, whose
 *  long run is `long`. */
const shaper = (
  comingBack: ComingBack,
  long = "long_10k",
  runs: DatedRun[] = [],
  readOn = "2027-03-01"
) => {
  const templates = RUN_TEMPLATES.filter(
    (t) => t.type === "long" && /^long_\d+k$/.test(t.id)
  );
  const minutesOf = (id: string) => {
    const { type, config, estimatedDuration } = RUN_TEMPLATES.find(
      (t) => t.id === id
    )!;
    return type === "long" ? config.targetDistanceKm! * 6 : estimatedDuration;
  };
  const rungs = templates
    .map((t) => ({ id: t.id, km: t.config.targetDistanceKm! }))
    .sort((a, b) => a.km - b.km);
  return onReturn({
    comingBack,
    runs,
    readOn,
    sizing: {
      minutesOf,
      rungs: rungs.map(({ km }) => ({ km, minutes: km * 6 })),
      longWithin: (size) =>
        (rungs.filter(({ km }) => km <= size.km).at(-1) ?? rungs[0]).id,
    },
    sessions: { ladders: {}, families: { tempo: [], intervals: [] } },
    baseline: null,
    openingRung: 2,
    weekRuns: (weekKey) => [
      {
        id: long,
        weekKey,
        dayIndex: 0,
        templateId: long,
        type: "long",
      },
    ],
  });
};

describe("which week of a return a week is", () => {
  const monday = (week: number) => addDays("2027-03-01", 7 * (week - 1));

  it.each([
    [7, [1]],
    [9, [1]],
    [10, [0, 1]],
    [20, [0, 1, 1]],
    [21, [0, 0, 1, 1]],
    [35, [0, 0, 1, 1, 1, 1]],
    [42, [0, 0, 0, 1, 1, 1]],
    [90, [0, 0, 0, 1, 1, 1]],
  ])("%i days off: hard sessions %j, then the plan's own", (days, hard) => {
    const weeks = Array.from({ length: 9 }, (_, i) =>
      returnWeekOf(returning(days), monday(i + 1))
    );
    expect(weeks.flatMap((week) => (week ? [week.hard] : []))).toEqual(hard);
    expect(weeks.slice(hard.length).every((week) => week === null)).toBe(true);
  });

  it("counts the two days a weekend return leaves with its first full week", () => {
    const saturday = returning(12, "2027-03-06");
    expect(returnWeekOf(saturday, monday(1))?.week).toBe(1);
    expect(returnWeekOf(saturday, monday(2))?.week).toBe(1);
    expect(returnWeekOf(saturday, monday(3))?.week).toBe(2);
    expect(returnWeekOf(saturday, monday(0))).toBeNull();
    expect(returnWeekOf(null, monday(1))).toBeNull();
  });

  it("holds a time trial for three full weeks back, and through a longer return", () => {
    const held = (coming: ComingBack) =>
      [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((week) =>
        trialWaits(coming, [], monday(week))
      );
    expect(held(returning(8))).toEqual([1, 2, 3]);
    // Back on a Wednesday: that week isn't a full one.
    expect(held(returning(8, "2027-03-03"))).toEqual([1, 2, 3, 4]);
    expect(held(returning(35))).toEqual([1, 2, 3, 4, 5, 6]);
    // A gap that missed no planned run is no return, and waits as long.
    const gap = [{ back: "2027-03-01", daysOff: 8 }];
    expect(trialWaits(null, gap, monday(3))).toBe(true);
    expect(trialWaits(null, gap, monday(4))).toBe(false);
  });
});

describe("a rebuilt long run on the way back", () => {
  const day = (templateId: string, type = "long"): ScheduledRunDay => ({
    id: templateId,
    date: "2027-03-07",
    weekKey: "2027-03-01",
    dayIndex: 0,
    templateId,
    type,
  });

  it("is never longer than the one it replaces, and drops its race pace", () => {
    const [run] = noLongerThanReplaced(
      [day("long_18k")],
      [day("long_16k_mp"), day("easy_30", "easy")]
    );
    expect(run.templateId).toBe("long_16k");
    expect(run.id).not.toBe("long_18k");
  });

  it("keeps a shorter one, and a run the person kept", () => {
    const shorter = [day("long_12k")];
    expect(noLongerThanReplaced(shorter, [day("long_16k")])).toBe(shorter);
    const kept = day("long_18k");
    expect(noLongerThanReplaced([kept], [kept])[0]).toBe(kept);
  });
});

describe("back near the race (A1)", () => {
  const weeksOf = (
    { at, back }: ReturnType<typeof comeBack>,
    count: number
  ) => {
    const weeks: string[][] = [];
    for (let i = 0; i < count; i++) {
      const monday = addDays(mondayOf(back), 7 * i);
      const from = i === 0 ? back : monday;
      at = openOn(at, from);
      weeks.push(idsOf(plannedFrom(at, from)));
      at = follow(at, from, addDays(monday, 7));
    }
    return weeks;
  };

  it("six weeks away from a marathon, back two weeks before race week: 10 km, not 16", () => {
    const [first] = weeksOf(comeBack(marathon, seasonDay(10), 42), 1);
    expect(first).toEqual([
      "easy_20",
      "easy_20",
      "easy_20",
      "easy_20",
      "long_10k",
    ]);
  });

  it("three weeks away, back three weeks before race week: 14 then 16 km, not 22 then 18", () => {
    const weeks = weeksOf(comeBack(marathon, seasonDay(12), 21), 2);
    expect(weeks.map(longKmOf)).toEqual([14, 16]);
  });

  it.each([
    ["marathon, Thursday of week 10, 24 days", marathon, 10, 3, 24],
    ["marathon, Monday of week 7, 20 days", marathon, 7, 0, 20],
    ["marathon, Thursday of week 13, 24 days", marathon, 13, 3, 24],
    ["half, Monday of week 11, 20 days", half, 11, 0, 20],
    ["half, Thursday of week 6, 20 days", half, 6, 3, 20],
  ] as const)(
    "%s: the same week with the app opened, closed or rebuilt",
    (_, mornings, week, day, days) => {
      const [opened, closed, rebuilt] = (
        ["opened", "closed", "rebuilt"] as const
      ).map((how) => {
        const { at, back } = comeBack(
          mornings,
          seasonDay(week, day),
          days,
          how
        );
        return idsOf(plannedFrom(at, back));
      });
      expect(closed).toEqual(opened);
      expect(rebuilt).toEqual(opened);
      expect(opened.length).toBeGreaterThan(0);
    }
  );

  it("a rebuild never gives a longer long run than the week it replaces", () => {
    let compared = 0;
    for (const [mornings, raceWeek] of [
      [marathon, 18],
      [half, 16],
    ] as const)
      for (const days of [21, 24, 28, 35, 42])
        for (let backWeek = raceWeek - 5; backWeek < raceWeek; backWeek++)
          for (const day of [0, 3]) {
            const from = addDays(seasonDay(backWeek, day), -days);
            if (!mornings.has(from)) continue;
            const { at, back } = comeBack(mornings, from, days, "mondays");
            const before = longKmOf(idsOf(plannedFrom(at, back)));
            const after = longKmOf(
              idsOf(plannedFrom(rebuildOn(at, back), back))
            );
            expect(after, `${from}, ${String(days)} days`).toBeLessThanOrEqual(
              before
            );
            compared += 1;
          }
    expect(compared).toBeGreaterThanOrEqual(36);
  }, 60_000);

  it("follows the days off until the first run back, and not after it, keeping the days already changed", () => {
    // Last run on Wednesday of week 10, the app opened every day after it:
    // the Monday three weeks on is day 19, and the Wednesday day 21.
    const from = seasonDay(10, 3);
    const wednesday = addDays(from, 20);
    let at: SeasonAt = marathon.get(from)!;
    for (let day = from; day < wednesday; day = addDays(day, 1))
      at = openOn(at, day);
    const skipped = plannedFrom(at, wednesday).find(
      (run) => run.type !== "long"
    )!;
    at = {
      ...at,
      state: {
        ...at.state,
        runDays: at.state.runDays!.map((run) =>
          run.id === skipped.id ? { ...run, status: "skipped" as const } : run
        ),
      },
    };
    expect(at.state.runPlan?.comingBack?.daysOff).toBe(19);
    // `openOn` fails on a second rebuild the same day.
    const rebuilt = openOn(at, wednesday);
    expect(rebuilt.state.runPlan?.comingBack).toMatchObject({
      back: wednesday,
      daysOff: 21,
    });
    expect(
      longKmOf(idsOf(plannedFrom(rebuilt, wednesday)))
    ).toBeLessThanOrEqual(longKmOf(idsOf(plannedFrom(at, wednesday))));
    expect(
      rebuilt.state.runDays!.find((run) => run.id === skipped.id)?.status
    ).toBe("skipped");
    // Another day off gives no more; the first run back settles it.
    const thursday = addDays(wednesday, 1);
    const longer = openOn(rebuilt, thursday);
    expect(longer.state.runPlan?.comingBack?.daysOff).toBe(22);
    expect(longKmOf(idsOf(plannedFrom(longer, thursday)))).toBeLessThanOrEqual(
      longKmOf(idsOf(plannedFrom(rebuilt, wednesday)))
    );
    // The next run is Friday's.
    const sunday = addDays(thursday, 3);
    const ran = follow(longer, thursday, sunday);
    expect(ran.runs.length).toBeGreaterThan(longer.runs.length);
    expect(openOn(ran, sunday).state).toBe(ran.state);
  });
});

/* A race on a Monday has the week before it end the day before the race. The
   hard session a return moves later landed there: a sharpener of fast 400s on
   the Sunday, for someone back on the Thursday. */
describe("back in the week before a Monday race", () => {
  const WEEKS = 10;
  const RACE = seasonDay(WEEKS + 1);
  const isHard = (id: string) => ["tempo", "intervals"].includes(typeOf(id));
  const runners = (["5k", "10k", "half"] as const).flatMap((distance) =>
    [3, 4].map((runs) => ({ distance, runs }))
  );
  it.each(runners)(
    "$distance on $runs runs and 2 lifts: no faster session on the day before",
    ({ distance, runs }) => {
      const mornings = seasonMornings(
        {
          ...halfRunner(),
          answers: {
            ...raceIn(WEEKS, distance, runs),
            raceTargetDate: RACE,
            primaryGoal: "general",
            trainingActivity: "both",
            daysPerWeek: 2,
          },
        },
        WEEKS
      );
      let sessions = 0;
      for (let from = 0; from < 10; from++)
        for (let days = 6; days <= 11; days++) {
          const lastRun = seasonDay(8, 3 + from);
          const back = addDays(lastRun, days);
          if (mondayOf(back) !== seasonDay(WEEKS)) continue;
          const week = comeBack(mornings, lastRun, days).at.state.runDays!;
          for (const { date, userOverride, templateId } of week) {
            if (!isHard(userOverride ?? templateId)) continue;
            sessions++;
            expect(date! < addDays(RACE, -1), `${lastRun}, ${days} days`).toBe(
              true
            );
          }
        }
      // Some of these weeks do keep their session, on a day clear of it.
      expect(sessions).toBeGreaterThan(0);
    },
    60_000
  );
});

describe("the first weeks back after missed runs (A2)", () => {
  const tenK = seasonMornings(tenKRunner(), 9);
  const keepFit = seasonMornings(noDateRunner(), 12);
  const isHard = (id: string) => ["tempo", "intervals"].includes(typeOf(id));
  const RACE_PACE = /^(5k|10k)_pace|_mp|_hmp/;

  /** The weeks a returner runs, followed, from the day back. */
  const weeksBack = (
    { at, back }: ReturnType<typeof comeBack>,
    count: number
  ) => {
    const runs: { date: string; id: string }[] = [];
    for (let day = back; day < addDays(mondayOf(back), 7 * count);) {
      at = openOn(at, day);
      for (const run of plannedFrom(at, day))
        runs.push({ date: run.date!, id: run.userOverride ?? run.templateId });
      const next = addDays(mondayOf(day), 7);
      at = follow(at, day, next);
      day = next;
    }
    return runs;
  };
  const idsIn = (runs: { date: string; id: string }[], week: string) =>
    runs.filter((run) => mondayOf(run.date) === week).map((run) => run.id);

  it("a 10K runner off for two weeks: a week of easy running, then one hard session", () => {
    const { at, back } = comeBack(tenK, seasonDay(7), 14);
    const runs = weeksBack({ at, back }, 2);
    expect(idsIn(runs, seasonDay(9))).toEqual([
      "easy_30",
      "easy_30",
      "easy_30_strides",
      "long_6k",
    ]);
    const second = idsIn(runs, seasonDay(10));
    expect(second.filter(isHard)).toEqual(["8x200"]);
    expect(longKmOf(second)).toBeLessThanOrEqual(12);
  });

  it("back two weeks before race week, 10 to 13 days off keep the short sharpener of the week between", () => {
    let returns = 0;
    for (const lastRunDay of [1, 2, 4]) {
      // The day after a run of week 12, to the Monday of week 14.
      const from = addDays(seasonDay(12, lastRunDay), 1);
      const days = 13 - lastRunDay;
      const cameBack = comeBack(half, from, days, "closed");
      const { daysOff } = cameBack.at.state.runPlan!.comingBack!;
      expect(cameBack.back).toBe(seasonDay(14));
      if (daysOff < 10 || daysOff > 13) continue;
      returns += 1;
      const [first, second] = [seasonDay(14), seasonDay(15)].map((week) =>
        idsIn(weeksBack(cameBack, 2), week)
      );
      expect(first.filter(isHard)).toEqual([]);
      expect(second.filter(isHard)).toEqual(["sharpener_half"]);
    }
    expect(returns).toBeGreaterThan(1);
  });

  it("a week off with its runs missed keeps the plan's kinds, no hard session above the last done", () => {
    const from = seasonDay(7);
    const { at, back } = comeBack(tenK, from, 8);
    expect(at.state.runPlan?.comingBack?.daysOff).toBe(9);
    const hard = idsOf(plannedFrom(at, back)).filter(isHard);
    expect(hard).toEqual(["6x2min"]);
  });

  it("the first run back is easy where the week has an easy run to change places with", () => {
    // A long run on Friday, the easy run after it on Sunday.
    const week = plannedFrom(
      openOn(tenK.get(seasonDay(7))!, seasonDay(7)),
      seasonDay(7)
    );
    const [friday, sunday] = week.slice(-2);
    const laid = [
      { ...friday, templateId: "long_10k", type: "long" },
      { ...sunday, templateId: "easy_40_strides", type: "easy" },
    ];
    const eased = shaper(
      returning(12, friday.date!, { otherMinutes: 40 })
    ).week(laid, seasonDay(7));
    expect(eased.map((run) => [run.date, run.templateId])).toEqual([
      [friday.date, "easy_30"],
      [sunday.date, "long_10k"],
    ]);
  });

  it.each([
    ["10K", tenK, 8],
    ["half", half, 12],
    ["marathon", marathon, 13],
    ["no race date", keepFit, 10],
  ] as const)(
    "%s: no hard session in the first seven days back after 10 to 20 days with runs missed, and no first race-pace session in any return",
    (_, mornings, lastWeek) => {
      let returns = 0;
      for (const days of [8, 10, 14, 17, 19])
        for (let week = 4; week <= lastWeek; week += 1)
          for (const day of [0, 3]) {
            const from = seasonDay(week, day);
            const label = `${from}, ${String(days)} days`;
            const cameBack = comeBack(mornings, from, days, "closed");
            const { back } = cameBack;
            const comingBack = cameBack.at.state.runPlan!.comingBack!;
            const first = weeksBack(cameBack, 2).filter(
              (run) =>
                run.date < addDays(back, 7) &&
                returnWeekOf(comingBack, mondayOf(run.date))
            );
            returns += 1;
            if (comingBack.daysOff >= 10)
              expect(
                first.filter((run) => isHard(run.id)),
                label
              ).toEqual([]);
            const doneAtPace = mornings
              .get(from)!
              .runs.some((run) => RACE_PACE.test(run.templateId ?? ""));
            if (!doneAtPace)
              expect(
                first.filter((run) => RACE_PACE.test(run.id)),
                label
              ).toEqual([]);
          }
      expect(returns).toBeGreaterThanOrEqual(50);
    },
    60_000
  );

  it.each([
    ["10K", tenK, 7, 0, 14],
    ["10K", tenK, 7, 0, 8],
    ["half", half, 9, 1, 12],
    ["marathon", marathon, 11, 0, 14],
    ["no race date", keepFit, 7, 3, 16],
  ] as const)(
    "%s from week %#: the same week with the app opened, closed or rebuilt",
    (_, mornings, week, day, days) => {
      const [opened, closed, rebuilt] = (
        ["opened", "closed", "rebuilt"] as const
      ).map((how) => {
        const { at, back } = comeBack(
          mornings,
          seasonDay(week, day),
          days,
          how
        );
        return idsOf(plannedFrom(at, back));
      });
      expect(closed).toEqual(opened);
      expect(rebuilt).toEqual(opened);
    }
  );
});

describe("the first run back, and what a return may add", () => {
  const RETURNS = [
    ["half", half, 12],
    ["marathon", marathon, 13],
  ] as const;
  const minutesOf = (id: string) =>
    RUN_TEMPLATES.find((t) => t.id === id)!.estimatedDuration;
  // B6: a long run with race pace in it is one of its week's hard days.
  const isHard = (id: string) =>
    ["tempo", "intervals"].includes(typeOf(id)) || /^long_\d+k_h?mp$/.test(id);

  it.each(RETURNS)(
    "%s: the first run back is an easy one of 50 minutes at most, whatever day it is",
    (_, mornings, lastWeek) => {
      for (const days of [10, 14, 20, 24, 35])
        for (let week = 5; week <= lastWeek; week += 2)
          for (const day of [0, 2, 4, 5, 6]) {
            const from = seasonDay(week, day);
            const { at, back } = comeBack(mornings, from, days, "mondays");
            // The next run on their plan, this week's or next's.
            const monday = addDays(mondayOf(back), 7);
            const first =
              plannedFrom(at, back)[0] ??
              plannedFrom(openOn(at, monday), monday)[0];
            const id = first.userOverride ?? first.templateId;
            if (typeOf(id) === "race") continue;
            const label = `${from}, ${String(days)} days: ${id}`;
            expect(typeOf(id), label).toBe("easy");
            expect(minutesOf(id), label).toBeLessThanOrEqual(50);
          }
    },
    60_000
  );

  it.each(RETURNS)(
    "%s: the two weeks back never hold a hard session the plan followed throughout didn't",
    (_, mornings, lastWeek) => {
      const hardIn = (at: SeasonAt, day: string) =>
        idsOf(plannedFrom(openOn(at, day), day)).filter(isHard).length;
      for (const days of [7, 8, 10, 14, 20, 24])
        for (let week = 2; week <= lastWeek; week += 1) {
          const from = seasonDay(week);
          const { at, back } = comeBack(mornings, from, days, "closed");
          const monday = mondayOf(back);
          const next = addDays(monday, 7);
          if (!mornings.has(next)) continue;
          const label = `${from}, ${String(days)} days`;
          expect(hardIn(at, back), label).toBeLessThanOrEqual(
            hardIn(mornings.get(monday)!, monday)
          );
          expect(
            hardIn(follow(at, back, next), next),
            label
          ).toBeLessThanOrEqual(hardIn(mornings.get(next)!, next));
        }
    },
    60_000
  );

  it("a long run missed on the way back is held at the next week, not climbed over", () => {
    const ran = (date: string, km: number): DatedRun => ({
      date,
      distance: km * 1000,
      duration: km * 360,
    });
    const third = "2027-03-15";
    const longRunOf = (runs: DatedRun[]) =>
      shaper(returning(28), "long_24k", runs, third)
        .week(
          [
            {
              id: "long",
              date: "2027-03-21",
              weekKey: third,
              dayIndex: 0,
              templateId: "long_24k",
              type: "long",
            },
          ],
          third
        )
        .map((run) => run.templateId);
    const easy = [ran("2027-03-02", 5), ran("2027-03-10", 5)];
    const first = ran("2027-03-07", 10);
    expect(longRunOf([...easy, first, ran("2027-03-14", 12)])).toEqual([
      "long_14k",
    ]);
    expect(longRunOf([...easy, first])).toEqual(["long_12k"]);
    expect(longRunOf(easy)).toEqual(["long_10k"]);
  });

  it("a long run under the ladder's lowest rung is an easy run", () => {
    // Nine minutes a kilometre, and 30 minutes the longest: the lowest rung,
    // 6 km, is 54.
    const week: ScheduledRunDay[] = [
      ["easy_40", "easy"],
      ["long_6k", "long"],
    ].map(([templateId, type], i) => ({
      id: templateId,
      date: `2027-03-0${String(i * 3 + 1)}`,
      weekKey: "2027-03-01",
      dayIndex: 0,
      templateId,
      type,
    }));
    const held = shaper(
      returning(12, "2027-03-01", {
        longestKm: 3.7,
        longestMinutes: 33,
        otherMinutes: 40,
      })
    ).week(week, "2027-03-01");
    expect(held.map((run) => [run.templateId, run.type])).toEqual([
      ["easy_30", "easy"],
      ["easy_30", "easy"],
    ]);
  });
});

describe("runs the return is read from", () => {
  /** Every planned run marked done by hand, none saved. */
  const byHand = (at: SeasonAt, day: string): SeasonAt => ({
    ...at,
    state: {
      ...at.state,
      runDays: (at.state.runDays ?? []).map((run) =>
        run.date === day
          ? { ...run, completed: true, status: "completed_exact" as const }
          : run
      ),
    },
  });

  it("someone who marks every run done by hand is never coming back", () => {
    let hand = marathon.get(seasonDay(1))!;
    for (let week = 1; week <= 12; week++) {
      for (let day = 0; day < 7; day++) {
        const today = seasonDay(week, day);
        hand = openOn(hand, today);
        expect(hand.state.runPlan?.comingBack, today).toBeUndefined();
        hand = byHand(hand, today);
      }
      const monday = seasonDay(week);
      expect(longKmOf(idsOf(plannedFrom(hand, monday))), monday).toBe(
        longKmOf(
          idsOf(plannedFrom(openOn(marathon.get(monday)!, monday), monday))
        )
      );
    }
  });

  it("runs a watch saves days later fill the break in, and the plan's week comes back", () => {
    const from = seasonDay(7);
    const { at, back } = comeBack(half, from, 14);
    expect(at.state.runPlan?.comingBack).toBeDefined();
    // The runs of those two weeks, as the season followed ran them.
    const synced = { ...at, runs: half.get(back)!.runs };
    const filled = openOn(synced, back);
    expect(filled.state.runPlan?.comingBack).toBeUndefined();
    expect(idsOf(plannedFrom(filled, back))).toEqual(
      idsOf(plannedFrom(openOn(half.get(back)!, back), back))
    );
  });

  it("a second Monday back whose runs can't be read keeps the return", () => {
    const { at, back } = comeBack(marathon, seasonDay(9), 28);
    const monday = addDays(mondayOf(back), 7);
    const ran = follow(at, back, monday);
    const read = longKmOf(idsOf(plannedFrom(openOn(ran, monday), monday)));
    const unread = rollRunWeeks(
      ran.state,
      ran.profile,
      monday,
      "none",
      null
    ).state;
    expect(
      longKmOf(idsOf(plannedFrom({ ...ran, state: unread }, monday)))
    ).toBeLessThanOrEqual(read);
  });

  it("a long run moved to another day takes the return's size there", () => {
    // Moved on the Monday they were still away, back on the Wednesday.
    const from = addDays(seasonDay(9, 2), -23);
    const monday = seasonDay(9);
    let at = openOn(half.get(from)!, monday);
    const long = plannedFrom(at, monday).find((run) => run.type === "long")!;
    const saturday = seasonDay(9, 5);
    at = {
      ...at,
      state: {
        ...at.state,
        runDays: at.state.runDays!.map((run) =>
          run.id === long.id
            ? {
                ...run,
                templateId: "long_18k",
                movedFromDate: run.date,
                date: saturday,
                dayIndex: 6,
              }
            : run
        ),
      },
    };
    const wednesday = seasonDay(9, 2);
    const moved = openOn(at, wednesday).state.runDays!.filter(
      (run) => run.weekKey === monday && run.type === "long"
    );
    expect(moved).toHaveLength(1);
    expect(moved[0]).toMatchObject({ id: long.id, date: saturday });
    expect(longKmOf([moved[0].templateId])).toBeLessThanOrEqual(12);
  });
});

describe("a plan nobody stopped running", () => {
  it.each([
    ["a marathon", marathonRunner(), 18],
    ["a plan with no race date", noDateRunner(), 14],
  ] as const)("%s says nothing of a return", (_, who: ReturnRunner, weeks) => {
    for (const { state } of seasonMornings(who, weeks).values())
      expect(state.runPlan?.comingBack).toBeUndefined();
  });
});

describe("the first hard session back (F3)", () => {
  const day = (
    date: string,
    templateId: string,
    over: Partial<ScheduledRunDay> = {}
  ): ScheduledRunDay => ({
    id: date,
    date,
    weekKey: mondayOf(date),
    dayIndex: 0,
    templateId,
    type: typeOf(templateId),
    ...over,
  });
  const plan = (
    runDays: ScheduledRunDay[],
    daysOff = 28,
    history: ScheduledRunDay[] = []
  ) => ({
    runPlan: { comingBack: returning(daysOff) },
    runDays,
    runWeekHistory: [{ runDays: history }],
  });
  const easy = day("2027-03-02", "easy_30");
  const tempo = day("2027-03-09", "tempo_20");
  const later = day("2027-03-12", "5x1k");

  it("is the first tempo or interval session since the return, and only that", () => {
    const state = plan([easy, tempo, later]);
    expect(
      [easy, tempo, later].map((run) => firstHardBack(state, run))
    ).toEqual([false, true, false]);
  });

  it("is read from the week before too", () => {
    expect(firstHardBack(plan([later], 28, [tempo]), later)).toBe(false);
  });

  it("is the next one when the first was skipped", () => {
    const skipped = { ...tempo, status: "skipped" as const };
    expect(firstHardBack(plan([skipped, later]), later)).toBe(true);
  });

  it("is none after a shorter break, before the return, or on a time trial", () => {
    expect(firstHardBack(plan([tempo], 20), tempo)).toBe(false);
    expect(firstHardBack(null, tempo)).toBe(false);
    const before = day("2027-01-26", "tempo_20");
    expect(firstHardBack(plan([before]), before)).toBe(false);
    const trial = day("2027-03-09", "time_trial_5k");
    expect(firstHardBack(plan([trial]), trial)).toBe(false);
  });

  it.each([
    ["a half marathoner off for three weeks", halfRunner(18, 4), 5, 21],
    ["a marathoner off for six weeks", marathonRunner(24, 5), 6, 42],
    ["a plan with no race date, four weeks off", noDateRunner(), 6, 28],
  ])("%s: comes weeks on, and is run by feel once", (_, who, week, off) => {
    const from = seasonDay(week);
    const back = addDays(from, off);
    let at = away(
      follow(startSeason(who), seasonDay(1), from),
      from,
      back,
      "opened"
    );
    const byFeel: string[] = [];
    const hard: string[] = [];
    for (let on = back; on < addDays(back, 63); on = addDays(on, 1)) {
      at = openOn(at, on);
      const [run] = plannedFrom(at, on);
      if (run?.date === on) {
        const id = run.userOverride ?? run.templateId;
        if (["tempo", "intervals"].includes(typeOf(id))) hard.push(on);
        if (firstHardBack(at.state, run)) byFeel.push(on);
      }
      at = follow(at, on, addDays(on, 1));
    }
    expect(hard.length).toBeGreaterThan(1);
    // Two easy weeks first, at the least (`easyWeeks`).
    expect(hard[0] >= addDays(back, 14)).toBe(true);
    expect(byFeel).toEqual([hard[0]]);
  });
});
