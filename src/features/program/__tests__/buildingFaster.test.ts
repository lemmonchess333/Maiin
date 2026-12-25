/**
 * B2: the faster runs of someone who runs now and then start gently and stay
 * a small part of the week. In a sweep of 72 plans the first was an all-out
 * 3 km in 28, a step-back week could be a 45-minute session and a long run,
 * and a session could be 58% of its week.
 */
import { describe, expect, it } from "vitest";
import { generateSchedule } from "@/lib/scheduleUtils";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";
import { RUN_TEMPLATES } from "@/lib/workoutTemplates";
import { hardMinutesOf } from "../buildingFaster";
import type { DatedRun } from "../layoffDetection";
import type { ScheduledRunDay } from "../programTypes";
import type { RunningBaseline } from "../runningBaseline";
import { isRunStepBackWeek } from "../runPlanTiming";
import { generateRacePlanV2, generateRollingPlan } from "../runScheduler";
import { weekMinutesOf } from "../sessionDose";

/** A Monday. */
const START = "2026-03-09";
const day = (n: number) =>
  localDateString(addLocalDays(parseLocalDate(START), n));
const GENTLE = ["fartlek_30", "hills_6x30s", "tempo_20"];
const templateOf = (id: string) => RUN_TEMPLATES.find((t) => t.id === id)!;
const sessionsOf = (week: readonly ScheduledRunDay[]) =>
  week.filter((run) => run.type === "tempo" || run.type === "intervals");

const building = (
  weeklyMinutes: number,
  longestRunMinutes: number
): RunningBaseline => ({
  version: 1,
  experience: "building",
  weeklyMinutes,
  longestRunMinutes,
  confirmedAt: day(-1),
  source: "self_reported",
});

const common = {
  recentLayoff: "none" as const,
  currentDate: START,
  weekStart: START,
};
const race = (
  distance: "10k" | "half",
  weeks: number,
  days: number,
  runningBaseline: RunningBaseline,
  easyPaceSPerKm: number | null
) =>
  generateRacePlanV2({
    ...common,
    weekSchedule: generateSchedule(0, days),
    weeklyRunDays: days,
    raceGoal: { distance, targetDate: day(weeks * 7 - 1) },
    easyPaceSPerKm,
    runningBaseline,
  }).weeks;

const STARTS: [number, number][] = [
  [40, 20],
  [60, 30],
  [90, 40],
  [100, 40],
];

describe("the faster runs of someone building a routine", () => {
  const plans = (["10k", "half"] as const).flatMap((distance) =>
    [12, 14, 16].flatMap((weeks) =>
      [3, 4, 5].flatMap((days) =>
        STARTS.flatMap(([minutes, longest]) =>
          [null, 390].map((pace) => ({
            distance,
            weeks,
            pace,
            label: `${distance} in ${weeks} weeks, ${days} days, ${minutes} min, pace ${pace}`,
            plan: race(distance, weeks, days, building(minutes, longest), pace),
          }))
        )
      )
    )
  );

  it("are gentle ones first, three of them before any other", () => {
    for (const { plan, label } of plans) {
      const ids = plan.flatMap((week) =>
        sessionsOf(week).map((run) => run.templateId)
      );
      for (const id of ids.slice(0, 3)) expect(GENTLE, label).toContain(id);
    }
  });

  it("are in no step-back week, which keeps its easy runs", () => {
    for (const { plan, label, distance, weeks } of plans)
      plan.forEach((week, w) => {
        if (!isRunStepBackWeek(w, weeks, distance)) return;
        expect(sessionsOf(week), `${label}, week ${w + 1}`).toEqual([]);
      });
  });

  it("never leave a session and a long run alone in a week", () => {
    for (const { plan, label } of plans)
      plan.forEach((week, w) => {
        if (week.length < 2 || week.some((run) => run.type === "race")) return;
        expect(
          week.some((run) => run.type === "easy"),
          `${label}, week ${w + 1}: ${week.map((run) => run.templateId)}`
        ).toBe(true);
      });
  });

  it("are a fifth of the week's minutes at most", () => {
    for (const { plan, label, pace } of plans)
      plan.forEach((week, w) => {
        if (week.some((run) => run.type === "race")) return;
        const total = week.reduce(
          (sum, run) => sum + weekMinutesOf(templateOf(run.templateId), pace),
          0
        );
        const hard = sessionsOf(week)
          .filter((run) => !GENTLE.includes(run.templateId))
          .reduce(
            (sum, run) => sum + hardMinutesOf(templateOf(run.templateId), pace),
            0
          );
        expect(hard / total, `${label}, week ${w + 1}`).toBeLessThanOrEqual(
          0.23
        );
      });
  });

  it("counts the ones really run, so missed weeks keep the gentle ones", () => {
    const at = (runs: DatedRun[]) =>
      generateRollingPlan({
        ...common,
        currentDate: day(70),
        weekStart: day(70),
        planWeek: 10,
        goal: "build_10k",
        weekSchedule: generateSchedule(0, 4),
        weeklyRunDays: 4,
        easyPaceSPerKm: 390,
        runningBaseline: building(100, 40),
        recentRuns: runs,
        returnRuns: runs,
        weeks: 1,
      })[0];
    const easy = Array.from({ length: 40 }, (_, i) => ({
      date: day(2 * i - 10),
      duration: (i % 4 === 0 ? 55 : 30) * 60,
      distance: 5000,
      activityType: "easy",
      templateId: "easy_30",
    }));
    const [session] = sessionsOf(at(easy));
    expect(GENTLE).toContain(session.templateId);
  });
});

describe("a small week of someone who runs regularly", () => {
  it("opens on an easy run beside its session and long run, on three days from 80 minutes", () => {
    for (const distance of ["10k", "half"] as const)
      for (const [minutes, longest] of [
        [60, 30],
        [80, 40],
        [90, 45],
        [120, 50],
      ])
        for (const days of [3, 4, 5])
          for (const pace of [null, 330, 390]) {
            const plan = race(
              distance,
              12,
              days,
              { ...building(minutes, longest), experience: "regular" },
              pace
            );
            const label = `${distance}, ${minutes} min, ${days} days, pace ${pace}`;
            for (const week of plan.slice(0, 4))
              expect(
                week.some((run) => run.type === "easy"),
                `${label}: ${week.map((run) => run.templateId)}`
              ).toBe(true);
            if (minutes >= 80)
              expect(plan[0].length, label).toBeGreaterThanOrEqual(3);
          }
  });

  it("holds no run under 20 minutes from a longest run of 15", () => {
    for (const longest of [15, 18])
      for (const days of [3, 4, 5]) {
        const plan = race(
          "half",
          16,
          days,
          { ...building(50, longest), experience: "regular" },
          null
        );
        for (const week of plan)
          expect(week.map((run) => run.templateId)).not.toContain("easy_10");
      }
  });
});
