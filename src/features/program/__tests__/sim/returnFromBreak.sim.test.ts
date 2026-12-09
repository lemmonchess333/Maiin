/**
 * The weeks after a return from a break of three or four weeks climb back
 * a step a week (Run24 (6): 15% over the week before; Eng1 call 13: the
 * long run a rung over the one before). The plan's own hold compared a
 * week with the one before as it works it out now, at today's layoff, so
 * the week the 21-day re-entry ended came back at the plan's full level:
 * a regular runner's no-date plan went from a 6 km long run to 10 km in one
 * week, a week up by half (engine audit, 30 November 2026, R2). The
 * rollover now holds the week to the one stored before it.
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
