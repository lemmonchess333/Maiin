/**
 * B4, C2: a new plan made in the weeks after a race runs easy until the
 * recovery from that race is over. A half set eight days after a marathon
 * had a fartlek that week, 1 km repeats at day 17 and race pace at day 21:
 * the marathon itself had counted as the faster session that made its
 * runner ready for a short build.
 */
import { describe, expect, it } from "vitest";
import { generateSchedule } from "@/lib/scheduleUtils";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { DatedRun } from "../layoffDetection";
import type { RunningBaseline } from "../runningBaseline";
import { generateRacePlanV2, generateRollingPlan } from "../runScheduler";
import { ranFasterSessionLately } from "../sessionDose";
import { racedUntil } from "../usualRunning";

/** The Sunday of the first race. */
const RACE = "2026-03-15";
const day = (n: number) =>
  localDateString(addLocalDays(parseLocalDate(RACE), n));

/** Sixteen weeks up to a race: four runs a week, a tempo among them. */
const season = (distance: "marathon" | "half"): DatedRun[] => [
  ...Array.from({ length: 16 }, (_, w) =>
    [
      { on: 1, minutes: 45, activityType: "easy" },
      { on: 3, minutes: 45, activityType: "tempo" },
      { on: 5, minutes: 45, activityType: "easy" },
      { on: 7, minutes: 120, activityType: "long" },
    ].map(({ on, minutes, activityType }) => ({
      date: day(-7 * (w + 1) + on),
      duration: minutes * 60,
      distance: minutes * 170,
      activityType,
    }))
  )
    .flat()
    .filter((run) => run.date !== RACE),
  {
    date: RACE,
    duration: (distance === "marathon" ? 240 : 115) * 60,
    distance: distance === "marathon" ? 42195 : 21097,
    activityType: "race",
    templateId: `${distance}_race`,
  },
];
const baseline: RunningBaseline = {
  version: 1,
  experience: "regular",
  weeklyMinutes: 190,
  longestRunMinutes: 90,
  confirmedAt: day(1),
  source: "recorded",
};
const common = (from: "marathon" | "half", on: string) => ({
  weekSchedule: generateSchedule(0, 4),
  weeklyRunDays: 4,
  currentDate: on,
  recentLayoff: "none" as const,
  easyPaceSPerKm: 340,
  runningBaseline: baseline,
  recentRuns: season(from),
  returnRuns: season(from),
  recentRunsAsOf: on,
});

describe("a plan made soon after a race", () => {
  for (const [from, to] of [
    ["marathon", "half"],
    ["marathon", "10k"],
    ["half", "10k"],
  ] as const)
    for (const set of [1, 8])
      it(`holds easy runs until the recovery ends: ${from} then ${to}, set on day ${set}`, () => {
        const on = day(set);
        const until = racedUntil(season(from), on)!;
        expect(until).toBe(day(from === "marathon" ? 28 : 21));
        const out = generateRacePlanV2({
          ...common(from, on),
          weekStart: localWeekKey(parseLocalDate(on)),
          raceGoal: { distance: to, targetDate: day(set <= 1 ? 42 : 49) },
        });
        expect(out.blockInputs?.readyShort).toBeUndefined();
        let held = 0;
        for (const week of out.weeks)
          for (const run of week) {
            if (run.type === "race" || run.weekKey! > until) continue;
            held += 1;
            expect(run.type, `${run.date} ${run.templateId}`).toMatch(
              /^(easy|long)$/
            );
            expect(run.templateId).not.toMatch(/_(strides|pickups|mp|hmp)$/);
          }
        expect(held).toBeGreaterThan(0);
      });

  it("does the same on a plan with no race date", () => {
    const [first] = generateRollingPlan({
      ...common("marathon", day(8)),
      weekStart: day(8),
      planWeek: 0,
      goal: "keep_fit",
      weeks: 1,
    });
    expect(first.every((run) => /^(easy|long)$/.test(run.type))).toBe(true);
    expect(first.some((run) => /_strides$/.test(run.templateId))).toBe(false);
  });

  it("reads no race, nor a session before one, as the faster session of a ready runner", () => {
    const runs = season("marathon");
    expect(ranFasterSessionLately(runs, day(8))).toBe(false);
    expect(ranFasterSessionLately(runs, day(-1))).toBe(true);
    expect(
      ranFasterSessionLately(
        [
          ...runs,
          {
            date: day(30),
            duration: 2400,
            distance: 8000,
            activityType: "tempo",
          },
        ],
        day(31)
      )
    ).toBe(true);
  });
});
