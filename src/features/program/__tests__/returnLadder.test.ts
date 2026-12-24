/**
 * More days off never give a longer week back (A2): for the same person back
 * on the same day, the first two weeks hold no more running after 7 to 40
 * days off than after any fewer.
 *
 * Seasons are the app's own (`src/test/runReturns.ts`).
 */
import { describe, expect, it } from "vitest";
import {
  addDays,
  follow,
  halfRunner,
  idsOf,
  longKmOf,
  marathonRunner,
  noDateRunner,
  openOn,
  plannedFrom,
  raceIn,
  mondayOf,
  seasonDay,
  seasonMornings,
  tenKRunner,
  typeOf,
  type ReturnRunner,
  type SeasonAt,
} from "@/test/runReturns";
import { parseLocalDate } from "@/lib/dateHelpers";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import type { ScheduledRunDay } from "../programTypes";

const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;

/** 2:29 for the marathon, six runs and eight hours a week. */
const quick: ReturnRunner = {
  answers: raceIn(16, "marathon", 6),
  race: { distanceM: 42_195, timeS: 8940 },
  weeklyMinutes: 480,
  longestMinutes: 140,
  easyPace: 265,
};
/** Two short runs a week at 8:30 /km, the longest 35 minutes. */
const slow: ReturnRunner = {
  answers: raceIn(16, "10k", 2),
  race: { distanceM: 5000, timeS: 2400 },
  weeklyMinutes: 60,
  longestMinutes: 35,
  easyPace: 510,
};

const halfer = halfRunner(16, 3);
/** Each with the weeks and days (0 is Monday) they come back on: the base,
 *  the build and the peak, early, midweek and at a weekend. */
const RUNNERS: [string, ReturnRunner, number, [number, number][]][] = [
  [
    "a 2:29 marathoner on six runs",
    quick,
    16,
    [
      [10, 0],
      [12, 6],
      [14, 3],
    ],
  ],
  [
    "a marathoner on five runs",
    marathonRunner(),
    18,
    [
      [9, 0],
      [12, 6],
      [16, 3],
    ],
  ],
  [
    "a half marathoner on three runs",
    halfer,
    16,
    [
      [9, 0],
      [12, 6],
      [14, 3],
    ],
  ],
  [
    "a 10K runner on four runs",
    tenKRunner(),
    12,
    [
      [8, 0],
      [10, 3],
    ],
  ],
  [
    "a slow runner on two short runs",
    slow,
    16,
    [
      [9, 3],
      [12, 0],
    ],
  ],
  [
    "a plan with no race date",
    noDateRunner(),
    14,
    [
      [9, 0],
      [12, 3],
    ],
  ],
];

const plannedOn = (mornings: ReturnType<typeof seasonMornings>, day: string) =>
  plannedFrom(openOn(mornings.get(day)!, day), day)[0]?.date === day;

const weekOf = (ids: readonly string[], pace: number) => ({
  ids: ids.join(" "),
  long: longKmOf(ids),
  minutes: Math.round(
    ids.reduce((sum, id) => {
      const { type, config, estimatedDuration } = templateOf(id);
      return (
        sum +
        (type === "long" && config.targetDistanceKm
          ? (config.targetDistanceKm * pace) / 60
          : estimatedDuration)
      );
    }, 0)
  ),
  hard: ids.filter((id) => ["tempo", "intervals"].includes(typeOf(id))).length,
});

/** The plan as it stood on `from`, and `runs` as the person's own, the last of
 *  them on the day before it: the same person, whenever the break began. */
const stoppedOn = (
  at: SeasonAt,
  runs: SeasonAt["runs"],
  from: string
): SeasonAt => {
  const later = daysBetween(runs.at(-1)!.date!, addDays(from, -1));
  const notDone = (run: ScheduledRunDay): ScheduledRunDay => ({
    ...run,
    completed: false,
    status: "planned",
  });
  return {
    ...at,
    runs: runs.map((run) => ({ ...run, date: addDays(run.date!, later) })),
    state: {
      ...at.state,
      runDays: at.state.runDays?.map(notDone),
      runWeekHistory: at.state.runWeekHistory?.map((week) => ({
        ...week,
        runDays: week.runDays.map(notDone),
      })),
    },
  };
};
const daysBetween = (from: string, to: string) =>
  Math.round(
    (parseLocalDate(to).getTime() - parseLocalDate(from).getTime()) / 86_400_000
  );

type WeekBack = ReturnType<typeof weekOf>;

describe("days off and the week back", () => {
  it.each(RUNNERS)(
    "%s: never a longer week for more days off, 7 to 40",
    (_, who, weeks, returns) => {
      const mornings = seasonMornings(who, weeks);
      for (const [backWeek, day] of returns) {
        // Back on the first day from `day` that the plan has a run.
        let back = seasonDay(backWeek, day);
        while (!plannedOn(mornings, back)) back = addDays(back, 1);
        const next = addDays(mondayOf(back), 7);
        const { runs } = mornings.get(addDays(back, -6))!;
        let fewer: [number, WeekBack, WeekBack] | null = null;
        for (let days = 7; days <= 40; days++) {
          const from = addDays(back, 1 - days);
          const began = mornings.get(from);
          if (!began) break;
          const at = openOn(stoppedOn(began, runs, from), back);
          const first = weekOf(idsOf(plannedFrom(at, back)), who.easyPace);
          const second = weekOf(
            idsOf(plannedFrom(openOn(follow(at, back, next), next), next)),
            who.easyPace
          );
          if (fewer)
            for (const key of ["minutes", "long", "hard"] as const) {
              const label = `back ${back}, ${String(fewer[0])} then ${String(days)} days off, ${key}`;
              expect.soft(first[key], label).toBeLessThanOrEqual(fewer[1][key]);
              expect
                .soft(second[key], `${label}, second week`)
                .toBeLessThanOrEqual(fewer[2][key]);
            }
          fewer = [days, first, second];
        }
        expect(fewer?.[0]).toBeGreaterThan(30);
      }
    },
    120_000
  );
});

describe("how much a week back holds (A2)", () => {
  /** Back after `days` on the plan's first run of season week `week`: the
   *  three weeks from it, beside the same weeks of a season never stopped. */
  const weeksBack = (
    who: ReturnRunner,
    weeks: number,
    week: number,
    days: number
  ) => {
    const mornings = seasonMornings(who, weeks);
    const back = plannedFrom(
      openOn(mornings.get(seasonDay(week))!, seasonDay(week)),
      seasonDay(week)
    )[0].date!;
    const from = addDays(back, 1 - days);
    let at = openOn(mornings.get(from)!, back);
    const rows = [];
    for (let day = back, i = 0; i < 3; i++) {
      const monday = mondayOf(day);
      rows.push({
        got: weekOf(idsOf(plannedFrom(at, day)), who.easyPace),
        plan: weekOf(
          idsOf(plannedFrom(openOn(mornings.get(monday)!, monday), monday)),
          who.easyPace
        ),
      });
      const next = addDays(monday, 7);
      at = openOn(follow(at, day, next), next);
      day = next;
    }
    const longestBefore = longKmOf(
      mornings
        .get(from)!
        .runs.filter((run) => run.date! >= addDays(from, -30))
        .map((run) => run.templateId!)
    );
    return { rows, longestBefore };
  };

  it("a quick marathoner: three quarters after ten days, 60% then 80% after two weeks, then the plan", () => {
    const ten = weeksBack(quick, 14, 10, 10).rows.map((row) => row.got);
    expect(ten.map((week) => [week.long, week.hard])).toEqual([
      [24, 0],
      [32, 1],
      [32, 2],
    ]);
    for (const days of [14, 17, 20]) {
      const { rows, longestBefore } = weeksBack(quick, 14, 10, days);
      const [first, second, third] = rows;
      expect(first.got.long).toBeLessThanOrEqual(longestBefore * 0.6);
      expect([first.got.long, second.got.long]).toEqual([18, 24]);
      expect([first.got.hard, second.got.hard]).toEqual([0, 1]);
      expect(first.got.minutes / first.plan.minutes).toBeCloseTo(0.6, 1);
      expect(second.got.minutes / second.plan.minutes).toBeCloseTo(0.8, 1);
      expect(third.got.long).toBe(third.plan.long);
    }
  });

  it("someone on two short runs keeps both, each 20 minutes or more", () => {
    for (const days of [10, 14, 20]) {
      const { rows } = weeksBack(slow, 13, 9, days);
      for (const { got, plan } of rows) {
        const ids = got.ids.split(" ");
        expect(ids).toHaveLength(plan.ids.split(" ").length);
        for (const id of ids)
          expect(weekOf([id], slow.easyPace).minutes).toBeGreaterThanOrEqual(
            20
          );
      }
    }
  });

  it("a race inside the next two weeks keeps its week as it is", () => {
    const mornings = seasonMornings(quick, 16);
    const raceWeek = seasonDay(16);
    const planned = idsOf(
      plannedFrom(openOn(mornings.get(raceWeek)!, raceWeek), raceWeek)
    );
    for (const days of [10, 14, 20]) {
      const from = addDays(raceWeek, 1 - days);
      const at = openOn(mornings.get(from)!, raceWeek);
      expect(longKmOf(idsOf(plannedFrom(at, raceWeek)))).toBe(
        longKmOf(planned)
      );
      expect(idsOf(plannedFrom(at, raceWeek))).toHaveLength(planned.length);
    }
  });
});
