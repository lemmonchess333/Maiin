/**
 * The weeks after a return from a break of three or four weeks climb back a
 * step at a time (`returnWeek.ts`): the long run by a rung of 2 km, or two
 * within a month of the last run before the break. The plan's own hold once
 * compared a week with the one before as it works it out now, at today's
 * layoff, so the week the re-entry ended came back at the plan's full level:
 * a regular runner's no-date plan went from a 6 km long run to 10 km in one
 * week, a week up by half (engine audit, 30 November 2026, R2).
 */
import { describe, it, expect } from "vitest";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import {
  simulateLiftSeason,
  DEFAULT_START,
  type LiftPersona,
} from "@/test/sim/liftSeason";
import { isEasingWeek } from "../../recoveryRace";
import { HALF_AFTER_MARATHON } from "@/test/sim/runPersonas";
import type { LifterSetup } from "@/test/sim/lifter";

const at = (weeks: number) =>
  localDateString(addLocalDays(parseLocalDate(DEFAULT_START), weeks * 7));

/** A regular runner, no lifting, away for `breakWeeks` from week 10. */
function season(goal: string, days: number, breakWeeks: number) {
  const answers =
    goal === "race-half"
      ? { runMode: "race_prep", raceDistance: "half", raceTargetDate: at(30) }
      : { runMode: "freeform", rollingGoal: goal };
  const persona = {
    name: `return-${goal}-${String(days)}-${String(breakWeeks)}`,
    start: at(0),
    answers: {
      trainingActivity: "running",
      primaryGoal: "running",
      daysPerWeek: 0,
      runFrequency: "regular",
      weeklyRunDays: days,
      experience: "beginner",
      ...answers,
    } as never,
    nutrition: "maintain",
    lifter: { trainingAge: "novice", start1RM: {}, seedRir: 3 } as LifterSetup,
    sessionShare: 0,
    calibrates: false,
    tracked: [] as string[],
    breaks: Array.from({ length: breakWeeks }, (_, i) => 10 + i),
    awayFromApp: false,
    running: {
      runner: { vdot: 44, weeklyMinutes: 200, runningWeeks: 150 },
      runShare: 1,
    },
  } as unknown as LiftPersona;
  return simulateLiftSeason(persona, { weeks: 10 + breakWeeks + 10, seed: 7 });
}

describe("the weeks after a return from a break", () => {
  it.each([
    ["build_10k", 3, 3],
    ["keep_fit", 4, 3],
    ["build_10k", 3, 4],
    ["race-half", 4, 4],
  ] as const)(
    "%s, %i days, %i weeks away: a rung a week at most",
    (goal, days, away) => {
      const weeks = season(goal, days, away).runWeeks.filter(
        (w) => w.week >= 10 + away
      );
      expect(weeks.length).toBeGreaterThan(6);
      for (let i = 1; i < weeks.length; i++) {
        const a = weeks[i - 1];
        const b = weeks[i];
        if (a.longKm > 0 && b.longKm > 0)
          expect(
            b.longKm - a.longKm,
            `week ${String(b.week)}`
          ).toBeLessThanOrEqual(2);
      }
    }
  );
});

/* C2 and A2: a race, weeks off, then another race. C2 starts the plan from
   the running before the race and the ramp gives a share of it for the days
   off. The plan once read nothing past a break of three weeks and started
   from the numbers given at setup, so three weeks off opened on a longer
   week than two. */
describe("a marathon, weeks off, then a half", () => {
  const RACE_WEEK = 18;
  const running = HALF_AFTER_MARATHON.running!;
  const HALF_AFTER_MARATHON_RACE = {
    distance: "marathon",
    targetDate: HALF_AFTER_MARATHON.answers.raceTargetDate as string,
  };
  /** The first six weeks of the half's plan, saved the week they are back. */
  const weeksAfter = (off: number) => {
    const week = RACE_WEEK + off + 1;
    return simulateLiftSeason(
      {
        ...HALF_AFTER_MARATHON,
        name: `half-${String(off)}-weeks-after-marathon`,
        breaks: Array.from({ length: off }, (_, i) => RACE_WEEK + 1 + i),
        running: {
          ...running,
          runShare: 1,
          newRace: { week, distance: "half", inWeeks: 12 },
        },
      },
      { weeks: week + 5, seed: 1 }
    ).runWeeks.filter((w) => w.week >= week);
  };
  const [one, two, three] = [1, 2, 3].map(weeksAfter);

  /** Whether the race's two easy weeks, or the one that steps back up, are
   *  still on in `week`: they go by the days since the race, not by how many
   *  weeks were taken off. */
  const isEasing = (week: { weekStart: string }) =>
    isEasingWeek(
      HALF_AFTER_MARATHON_RACE,
      { distance: "half" },
      week.weekStart
    );

  it("three weeks off never opens on more than two, nor two on more than one", () => {
    expect([one, two, three].map((w) => w.filter(isEasing).length)).toEqual([
      2, 1, 0,
    ]);
    for (const [fewer, more] of [
      [one, two],
      [two, three],
    ])
      more.forEach((w, i) => {
        if (isEasing(fewer[i])) return expect(fewer[i].quality).toBe(0);
        // An easy run comes in tens of minutes.
        expect(w.planMinutes, `week ${String(i + 1)}`).toBeLessThanOrEqual(
          fewer[i].planMinutes + 10
        );
        expect(w.longKm, `week ${String(i + 1)}`).toBeLessThanOrEqual(
          fewer[i].longKm
        );
      });
  });

  it("holds the half's base after missing all the step-up weeks, then builds from it", () => {
    // The marathon was the last run before the break. Its distance cannot
    // qualify them for a longer run on a freshly booked half's plan.
    expect(three[0].longKm).toBe(10);
    for (const week of three.slice(0, 4))
      expect(week.longKm).toBeLessThanOrEqual(10);
    for (let i = 1; i < three.length; i++)
      expect(three[i].longKm - three[i - 1].longKm).toBeLessThanOrEqual(2);
    expect(three.at(-1)!.longKm).toBeGreaterThan(10);
  });

  it("takes no share of a share: two weeks off opens on most of one week's plan", () => {
    // The same week after the race: two weeks off come back to the one that
    // steps back up, and three to the plan's own first week.
    for (const [first, same] of [
      [two[0], one[1]],
      [three[0], two[1]],
    ]) {
      expect(first.weekStart).toBe(same.weekStart);
      expect(first.planMinutes).toBeGreaterThan(0.8 * same.planMinutes);
      expect(first.longKm).toBe(same.longKm);
    }
    // And on no hard session, which one week off, the race's own rest, keeps.
    expect(two[0].quality).toBe(0);
    expect(three[0].quality).toBe(0);
  });
});
