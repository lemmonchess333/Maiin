import { describe, expect, it } from "vitest";
import {
  fitRunToTimeLimit,
  isRunTimeLimits,
  plannedRunMinutes,
} from "../runTimeLimits";
import { generateRacePlanV2, type RacePlanV2Input } from "../runScheduler";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { generateSchedule } from "@/lib/scheduleUtils";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import type { ScheduledRunDay } from "../programTypes";

const input: RacePlanV2Input = {
  weekSchedule: generateSchedule(4, 4),
  raceGoal: { distance: "marathon", targetDate: "2027-03-07" },
  currentDate: "2026-09-07",
  weekStart: "2026-09-07",
  weeklyRunDays: 4,
  recentLayoff: "none",
  tuning: { volume: "bigger", difficulty: "harder" },
};
const template = (id: string) =>
  RUN_TEMPLATES.find((candidate) => candidate.id === id)!;

describe("a time trial is never a shorter interval session (Run24 (4))", () => {
  it.each([
    ["5x1k", 38],
    ["6x1k", 45],
    ["6x1k", 39],
  ])("%s under a %i-minute limit stays a repeats session", (id, minutes) => {
    const fitted = fitRunToTimeLimit(
      { dayIndex: 2, templateId: id, type: "intervals" },
      { sessionMinutes: minutes, longRunMinutes: null }
    );
    expect(template(fitted.templateId).config.timeTrial).toBeUndefined();
    expect(fitted.type).toBe("intervals");
  });
});

describe("recurring run availability", () => {
  it("keeps legacy plans identical when no limit is chosen", () => {
    expect(
      generateRacePlanV2({
        ...input,
        runTimeLimits: { sessionMinutes: null, longRunMinutes: null },
      })
    ).toEqual(generateRacePlanV2(input));
  });

  it("fits every training week at confirmed pace without moving or shortening race day", () => {
    const original = generateRacePlanV2(input);
    const limited = generateRacePlanV2({
      ...input,
      easyPaceSPerKm: 600,
      runTimeLimits: { sessionMinutes: 30, longRunMinutes: 45 },
    });
    expect(limited.weeks.map((week) => week.map((run) => run.date))).toEqual(
      original.weeks.map((week) => week.map((run) => run.date))
    );
    expect(limited.weeks.flat().filter((run) => run.type === "race")).toEqual(
      original.weeks.flat().filter((run) => run.type === "race")
    );
    for (const run of limited.weeks
      .flat()
      .filter((run) => run.type !== "race")) {
      const limit =
        run.timeLimit?.originalTemplateId.startsWith("long_") ||
        run.type === "long"
          ? 45
          : 30;
      expect(
        plannedRunMinutes(template(run.templateId), 600)
      ).toBeLessThanOrEqual(limit);
    }
    expect(
      limited.weeks
        .flat()
        .some(
          (run) =>
            run.timeLimit?.originalTemplateId.startsWith("long_") &&
            run.type === "easy"
        )
    ).toBe(true);
  });

  /* Eng1 call 10 (owner, 28 November 2026): every minutes check sizes a
     run at the runner's stored pace, confirmed or else the kept recent
     pace. Measured on main (the engine tree's appendix B): a runner at
     7:30 /km with no benchmark and a 90-minute long-run limit was given
     16 km long runs, 120 minutes, the limit read at the template's 5:37. */
  it("holds a long run to the limit at the runner's own pace, with no benchmark (Eng1 call 10)", () => {
    const start = "2026-03-09";
    const easyAt730 = Array.from({ length: 16 }, (_, i) => ({
      date: localDateString(addLocalDays(parseLocalDate(start), -2 - i * 2)),
      distance: 6000,
      duration: 2700,
    }));
    const plan = generateRacePlanV2({
      weekSchedule: generateSchedule(0, 4),
      raceGoal: {
        distance: "half",
        targetDate: localDateString(
          addLocalDays(parseLocalDate(start), 14 * 7 - 1)
        ),
      },
      currentDate: start,
      weekStart: start,
      weeklyRunDays: 4,
      recentLayoff: "none",
      recentRuns: easyAt730,
      runTimeLimits: { sessionMinutes: null, longRunMinutes: 90 },
    });
    expect(plan.blockInputs?.runsPaceSPerKm).toBe(450);
    const longKm = plan.weeks
      .flat()
      .filter((run) => run.type === "long")
      .map((run) => template(run.templateId).config.targetDistanceKm ?? 0);
    expect(longKm.length).toBeGreaterThan(0);
    // 90 minutes at 7:30 /km is 12 km: no long run past it.
    expect(Math.max(...longKm)).toBeLessThanOrEqual(12);
  });

  it("regenerates each future week to exactly the saved capped block, including taper", () => {
    const args = {
      ...input,
      easyPaceSPerKm: 420,
      runTimeLimits: { sessionMinutes: 30, longRunMinutes: 60 },
    };
    const block = generateRacePlanV2(args);
    for (let index = 0; index < block.totalWeeks; index++) {
      const weekStart = localDateString(
        addLocalDays(parseLocalDate(input.weekStart), index * 7)
      );
      const refreshed = generateRacePlanV2({
        ...args,
        currentDate: weekStart,
        weekStart,
        planTotalWeeks: block.totalWeeks,
      });
      expect(refreshed.weeks[0]).toEqual(block.weeks[index]);
    }
  });

  it("keeps strides and quality families when a shorter tier fits", () => {
    for (const [id, type] of [
      ["easy_50_strides", "easy"],
      ["tempo_40", "tempo"],
    ]) {
      const run: ScheduledRunDay = {
        dayIndex: 2,
        templateId: id,
        type,
        status: "planned",
      };
      const fitted = fitRunToTimeLimit(run, {
        sessionMinutes: 30,
        longRunMinutes: null,
      });
      expect(fitted.type).toBe(type);
      expect(Boolean(template(fitted.templateId).config?.strides)).toBe(
        Boolean(template(id).config?.strides)
      );
      expect(
        plannedRunMinutes(template(fitted.templateId))
      ).toBeLessThanOrEqual(30);
      expect(run.templateId).toBe(id);
    }
  });

  it("does not overwrite saved work, skipped days or explicit swaps", () => {
    for (const extras of [
      { completed: true },
      { status: "skipped" as const },
      { userOverride: "easy_50" },
    ]) {
      const run: ScheduledRunDay = {
        dayIndex: 2,
        templateId: "long_20k",
        type: "long",
        ...extras,
      };
      expect(
        fitRunToTimeLimit(run, { sessionMinutes: 30, longRunMinutes: 30 })
      ).toBe(run);
    }
  });

  it("rejects malformed and unsupported limits rather than coercing them", () => {
    for (const value of [
      null,
      [],
      {},
      { sessionMinutes: "30", longRunMinutes: 60 },
      { sessionMinutes: 20, longRunMinutes: 60 },
      { sessionMinutes: NaN, longRunMinutes: 60 },
      { sessionMinutes: 45, longRunMinutes: 151 },
    ])
      expect(isRunTimeLimits(value)).toBe(false);
    expect(isRunTimeLimits({ sessionMinutes: null, longRunMinutes: 60 })).toBe(
      true
    );
  });
});
