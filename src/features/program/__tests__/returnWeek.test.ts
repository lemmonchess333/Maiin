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
import {
  easedWeek,
  feelFrom,
  firstHardBack,
  noLongerThanReplaced,
  returnEasyMinutes,
  returnLongCap,
  returnLongRung,
  withinMonthsLongest,
} from "../returnWeek";
import { rollRunWeeks } from "../weekRollover";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";

const marathon = seasonMornings(marathonRunner(), 15);
const half = seasonMornings(halfRunner(), 14);

describe("the climb back after three weeks or more", () => {
  it("opens the long run a rung under the plan's own opening, a rung more each week", () => {
    expect([0, 1, 2, 3].map((week) => returnLongRung(week, 4))).toEqual([
      3, 4, 5, 6,
    ]);
    expect(returnLongRung(0, 0)).toBe(0);
    expect([0, 1, 2].map(returnEasyMinutes)).toEqual([20, 30, 40]);
  });

  it("holds the long run a rung over the month's longest, whatever the opening rung is", () => {
    // Someone who ran 3 km twice since: 12 km would be four times it.
    expect(returnLongCap({ longestKm: 3.3, longestMinutes: 20 }, 12)).toEqual({
      km: 5.3,
      minutes: 35,
    });
    // Nothing run in the month: the opening rung.
    expect(returnLongCap(null, 12).km).toBe(12);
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
    // 60% of that week's 18 km is what 20 days off gives there, and six weeks
    // off never gives more.
    const [first] = weeksOf(comeBack(marathon, seasonDay(10), 42), 1);
    expect(first).toEqual([
      "easy_20",
      "easy_20",
      "easy_20",
      "easy_20",
      "long_10k",
    ]);
  });

  it("three weeks away, back three weeks before race week: 12 then 14 km, not 22 then 18", () => {
    const weeks = weeksOf(comeBack(marathon, seasonDay(12), 21), 2);
    expect(weeks.map(longKmOf)).toEqual([12, 14]);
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

  it("rebuilds a week once, keeping the days already changed", () => {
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
    expect(at.state.runPlan?.comingBack?.step).toBe("reduced");
    // `openOn` fails on a second rebuild the same day.
    const rebuilt = openOn(at, wednesday);
    expect(rebuilt.state.runPlan?.comingBack).toMatchObject({
      back: wednesday,
      step: "detrained",
    });
    expect(longKmOf(idsOf(plannedFrom(rebuilt, wednesday)))).toBe(12);
    expect(
      rebuilt.state.runDays!.find((run) => run.id === skipped.id)?.status
    ).toBe("skipped");
    const nextDay = openOn(rebuilt, addDays(wednesday, 1));
    expect(nextDay.state).toBe(rebuilt.state);
  });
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
      "easy_30_strides",
      "easy_30",
      "long_6k",
    ]);
    const second = idsIn(runs, seasonDay(10));
    expect(second.filter(isHard)).toEqual(["8x200"]);
    expect(longKmOf(second)).toBeLessThanOrEqual(12);
  });

  it("a week off with its runs missed keeps the plan's kinds, no hard session above the last done", () => {
    const from = seasonDay(7);
    const { at, back } = comeBack(tenK, from, 8);
    expect(at.state.runPlan?.comingBack?.step).toBe("hold");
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
    const eased = easedWeek(
      laid,
      seasonDay(7),
      { lastRun: seasonDay(5), back: friday.date!, step: "eased" },
      { ladders: {}, families: { tempo: [], intervals: [] } },
      []
    );
    expect(eased.map((run) => [run.date, run.templateId])).toEqual([
      [friday.date, "easy_40"],
      [sunday.date, "long_10k"],
    ]);
  });

  it.each([
    ["10K", tenK, 8],
    ["half", half, 12],
    ["marathon", marathon, 13],
    ["no race date", keepFit, 10],
  ] as const)(
    "%s: no hard session in the first seven days back after 10 to 20 days with runs missed, and no first race-pace session after any",
    (_, mornings, lastWeek) => {
      let returns = 0;
      for (const days of [8, 10, 14, 17, 19])
        for (let week = 4; week <= lastWeek; week += 1)
          for (const day of [0, 3]) {
            const from = seasonDay(week, day);
            const label = `${from}, ${String(days)} days`;
            const cameBack = comeBack(mornings, from, days, "closed");
            const { back } = cameBack;
            const step = cameBack.at.state.runPlan?.comingBack?.step;
            const first = weeksBack(cameBack, 2).filter(
              (run) => run.date < addDays(back, 7)
            );
            returns += 1;
            expect(step, label).toBe(
              days < 9 ? "hold" : days < 13 ? "eased" : "reduced"
            );
            if (step !== "hold")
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
  const isHard = (id: string) => ["tempo", "intervals"].includes(typeOf(id));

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

  it("a long run under the ladder's lowest rung comes back as an easy run", () => {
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
    const held = withinMonthsLongest(week, { km: 3.7, minutes: 33 });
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
    expect(at.state.runPlan?.comingBack?.step).toBe("reduced");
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
    step: "detrained" | "eased" = "detrained",
    history: ScheduledRunDay[] = []
  ) => ({
    runPlan: {
      ...(step === "detrained" ? { feelFrom: "2027-03-01" } : {}),
    },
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
    expect(firstHardBack(plan([later], "detrained", [tempo]), later)).toBe(
      false
    );
  });

  it("is the next one when the first was skipped", () => {
    const skipped = { ...tempo, status: "skipped" as const };
    expect(firstHardBack(plan([skipped, later]), later)).toBe(true);
  });

  it("is none after a shorter break, before the return, or on a time trial", () => {
    expect(firstHardBack(plan([tempo], "eased"), tempo)).toBe(false);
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
  ])("%s: the plan keeps it until it comes, weeks on", (_, who, week, off) => {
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
    // Past the three weeks the return itself is kept for.
    expect(hard[0] > addDays(back, 20)).toBe(true);
    expect(byFeel).toEqual([hard[0]]);
    expect(at.state.runPlan?.feelFrom).toBeUndefined();
  });

  it("is let go once a hard session has been, or ten weeks have", () => {
    const back = {
      lastRun: "2027-02-01",
      back: "2027-03-01",
      step: "detrained",
    } as const;
    expect(feelFrom(back, null, "2027-03-01")).toBe("2027-03-01");
    expect(
      feelFrom({ ...back, step: "reduced" }, null, "2027-03-01")
    ).toBeNull();
    const kept = plan([tempo]);
    expect(feelFrom(null, kept, tempo.date!)).toBe("2027-03-01");
    expect(feelFrom(null, kept, "2027-03-10")).toBeNull();
    expect(feelFrom(null, plan([easy]), "2027-05-10")).toBe("2027-03-01");
    expect(feelFrom(null, plan([easy]), "2027-05-11")).toBeNull();
  });
});
