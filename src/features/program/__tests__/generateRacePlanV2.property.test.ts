/**
 * Property-based guard for generateRacePlanV2 — the race-plan generator, the
 * most complex correctness surface in the run arc.
 *
 * The plan's timing FLAGS must be internally consistent and agree with the
 * timing classifier the rest of the UI branches on (`classifyRaceTiming`, pinned
 * separately in D14). A drift between the generator's `compressed`/`belowFloor`
 * and the classifier would show the user one story (e.g. "finish-safely") while
 * the plan was built for another. This fuzzes random distances + race dates and
 * asserts:
 *   - totalWeeks respects the hard 2-week floor
 *   - belowFloor ⟹ compressed (documented implication)
 *   - the (compressed, belowFloor) pair EXACTLY matches classifyRaceTiming for
 *     `raceTrainingWeeks` — the weeks the runner can train in, which is what
 *     the Realign preview classifies with. Not `totalWeeks`: that is the
 *     calendar block, one longer than the training when the race is on the
 *     week's first day
 *   - weeks is a well-formed array of per-week run lists
 *
 * Deterministic (seeded PRNG).
 */
import { describe, it, expect } from "vitest";
import {
  generateRacePlanV2,
  classifyRaceTiming,
  raceTrainingWeeks,
} from "../runScheduler";
import { generateSchedule } from "@/lib/scheduleUtils";
import {
  addLocalDays,
  localDateString,
  localWeekKey,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { mulberry32 } from "@/test/prng";
import fc from "fast-check";
import { assertProperty } from "@/test/property";
import { returnLongRung } from "../returnWeek";
import { RACE_CONFIGS } from "../runPlanTiming";

const DISTANCES = ["5k", "10k", "half", "marathon"] as const;
const CURRENT = "2026-06-01";

/** A target date `daysAhead` days after CURRENT. */
function targetDate(daysAhead: number): string {
  const d = parseLocalDate(CURRENT);
  d.setDate(d.getDate() + daysAhead);
  return localDateString(d);
}

describe("generateRacePlanV2 timing-flag consistency (property-based)", () => {
  it("flags are internally consistent and match classifyRaceTiming for raceTrainingWeeks", () => {
    const rnd = mulberry32(861);
    for (let i = 0; i < 3000; i++) {
      const distance = DISTANCES[Math.floor(rnd() * DISTANCES.length)];
      const liftDays = Math.floor(rnd() * 5);
      const weeklyRunDays = 1 + Math.floor(rnd() * 5);
      const daysAhead = 3 + Math.floor(rnd() * 230); // ~0.5..33 weeks out
      const weekSchedule = generateSchedule(liftDays, weeklyRunDays);

      const plan = generateRacePlanV2({
        recentLayoff: "none",
        weekSchedule,
        raceGoal: { distance, targetDate: targetDate(daysAhead) },
        weeklyRunDays,
        currentDate: CURRENT,
        weekStart: localWeekKey(parseLocalDate(CURRENT)),
      });

      // totalWeeks >= 1. The old hard 2-week floor was relaxed for a race in
      // the CURRENT week (R2): a same-week race gets a 1-week plan ending on
      // race day, since there's no room for two forward weeks before it.
      expect(plan.totalWeeks).toBeGreaterThanOrEqual(1);
      // Documented implication.
      if (plan.belowFloor) expect(plan.compressed).toBe(true);

      // The generator's flags must match the classifier for the SAME weeks —
      // the training weeks, never more than the calendar block.
      const trainingWeeks = raceTrainingWeeks({
        currentDate: CURRENT,
        targetDate: targetDate(daysAhead),
      });
      expect(trainingWeeks).toBeLessThanOrEqual(plan.totalWeeks);
      expect(trainingWeeks).toBeGreaterThanOrEqual(plan.totalWeeks - 1);
      const timing = classifyRaceTiming({
        distance,
        weeksRemaining: trainingWeeks,
      });
      const expected =
        timing === "healthy"
          ? { compressed: false, belowFloor: false }
          : timing === "compressible"
            ? { compressed: true, belowFloor: false }
            : { compressed: true, belowFloor: true };
      expect({
        compressed: plan.compressed,
        belowFloor: plan.belowFloor,
      }).toEqual(expected);

      // weeks is a well-formed array of per-week run lists.
      expect(Array.isArray(plan.weeks)).toBe(true);
      for (const wk of plan.weeks) expect(Array.isArray(wk)).toBe(true);
    }
  });
});

describe("coming back from three weeks or more away (A1)", () => {
  /** The long-run ladder's rungs, km: 6 to 32, 2 km apart. */
  const rungOf = (km: number) => Math.max(0, (km - 6) / 2);
  const longKmOf = (week: readonly { type: string; templateId: string }[]) =>
    Math.max(
      0,
      ...week
        .filter((run) => run.type === "long")
        .map(
          (run) =>
            RUN_TEMPLATES.find((t) => t.id === run.templateId)?.config
              .targetDistanceKm ?? 0
        )
    );

  it("no week's long run passes the return's own climb, in any phase, taper included", () =>
    assertProperty(
      fc.property(
        fc.constantFrom(...DISTANCES),
        fc.integer({ min: 3, max: 6 }),
        fc.integer({ min: 21, max: 120 }),
        fc.integer({ min: 1, max: 14 }),
        fc.integer({ min: 0, max: 10 }),
        fc.integer({ min: 5, max: 34 }),
        (distance, runDays, daysOff, weeksLeft, weeksGone, lastLongKm) => {
          const day = (n: number) =>
            localDateString(addLocalDays(parseLocalDate(CURRENT), n));
          const plan = generateRacePlanV2({
            recentLayoff: "detrained",
            weekSchedule: generateSchedule(0, runDays),
            raceGoal: { distance, targetDate: targetDate(weeksLeft * 7 + 6) },
            weeklyRunDays: runDays,
            currentDate: CURRENT,
            weekStart: localWeekKey(parseLocalDate(CURRENT)),
            planTotalWeeks: weeksLeft + 1 + weeksGone,
            // A month of training, its long run the last before the break.
            recentRuns: [0, 2, 4, 7, 9, 11, 14, 16, 18].map((n) => ({
              date: day(-daysOff - n),
              distance: n % 7 === 0 ? lastLongKm * 1000 : 6000,
              duration: (n % 7 === 0 ? lastLongKm : 6) * 360,
            })),
          });
          plan.weeks.forEach((week, weeksBack) => {
            const km = longKmOf(week);
            if (km > 0)
              expect(
                rungOf(km),
                `week ${String(weeksBack)}`
              ).toBeLessThanOrEqual(
                returnLongRung(
                  weeksBack,
                  rungOf(RACE_CONFIGS[distance].baseLongKm)
                )
              );
          });
        }
      )
    ));
});
