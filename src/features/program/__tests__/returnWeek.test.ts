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
  type ReturnRunner,
  type SeasonAt,
} from "@/test/runReturns";
import type { ScheduledRunDay } from "../programTypes";
import {
  noLongerThanReplaced,
  returnEasyMinutes,
  returnLongCap,
  returnLongRung,
} from "../returnWeek";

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

  it("six weeks away from a marathon, back two weeks before race week: 12 km, not 16", () => {
    const [first] = weeksOf(comeBack(marathon, seasonDay(10), 42), 1);
    expect(first).toEqual([
      "easy_20",
      "easy_20",
      "easy_20",
      "easy_20",
      "long_12k",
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
            const { at, back } = comeBack(mornings, from, days);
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
  });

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
    expect(at.state.runPlan?.comingBack).toBeUndefined();
    // `openOn` fails on a second rebuild the same day.
    const rebuilt = openOn(at, wednesday);
    expect(rebuilt.state.runPlan?.comingBack?.back).toBe(wednesday);
    expect(longKmOf(idsOf(plannedFrom(rebuilt, wednesday)))).toBe(12);
    expect(
      rebuilt.state.runDays!.find((run) => run.id === skipped.id)?.status
    ).toBe("skipped");
    const nextDay = openOn(rebuilt, addDays(wednesday, 1));
    expect(nextDay.state).toBe(rebuilt.state);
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
