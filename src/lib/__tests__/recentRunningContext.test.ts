import { describe, it, expect } from "vitest";
import { recentRunningContext } from "../recentRunningContext";
import {
  baselineFromRecentRunning,
  usualRunningSource,
} from "@/features/program/runningStartDraft";
import type { RacedPlan } from "@/features/program/afterRace";
import type { RunPlan } from "@/features/program/programTypes";
import type { RunSummaryItem } from "@/hooks/useRunningStats";

const now = new Date(2026, 8, 13, 12);
const run = (
  id: string,
  day: number,
  extra: Partial<RunSummaryItem & { templateId: string }> = {}
): RunSummaryItem & { templateId?: string } => ({
  id,
  distance: 5000,
  duration: 1800,
  completedAt: new Date(2026, 8, day, 10),
  avgPace: 360,
  elevationGain: 0,
  calories: 0,
  activityType: "run",
  relativeEffort: null,
  ...extra,
});

describe("recorded running context", () => {
  it("uses four complete rolling windows, including the oldest local day", () => {
    const result = recentRunningContext(
      [run("today", 13), run("lastweek", 6), run("oldest", -14)],
      now
    );
    expect(result).toMatchObject({
      count: 3,
      activeWeeks: 3,
      weeks: 4,
      averageWeeklyMinutes: 22.5,
      averageWeeklyKm: 3.75,
      longestMinutes: 30,
      longestKm: 5,
      latestDate: "2026-09-13",
    });
  });
  /* C2: two days of running are one week, not a quarter of one. */
  it("keeps eligible manual/treadmill workload, ignores future, invalid and duplicate records", () => {
    const result = recentRunningContext(
      [
        run("manual", 13, { activityType: "manual" }),
        run("treadmill", 12, { activityType: "treadmill", duration: 2400 }),
        run("manual", 13),
        run("future", 14),
        run("flagged", 11, { savedAnyway: true }),
        run("bad-gps", 10, { isInvalid: true }),
        run("infinite", 9, { duration: Infinity }),
        run("bad-date", 8, { completedAt: new Date(NaN) }),
      ],
      now
    );
    expect(result.count).toBe(2);
    expect(result.averageWeeklyMinutes).toBe(70);
    expect(result.averageWeeklyKm).toBe(10);
    expect(result.longestMinutes).toBe(40);
  });
  it("reads the longest run from the last 30 days, the window the plan reads it from (Eng1 call 15)", () => {
    // 29 days ago, today included, is the window's first day: outside the
    // four weeks' count and average, and the longest run.
    const result = recentRunningContext(
      [
        run("today", 13),
        run("between", 0),
        run("long", -16, { duration: 5400 }),
      ],
      now
    );
    expect(result.count).toBe(2);
    expect(result.averageWeeklyMinutes).toBe(15);
    expect(result.longestMinutes).toBe(90);
    expect(
      recentRunningContext(
        [
          run("today", 13),
          run("between", 0),
          run("too-old", -17, { duration: 5400 }),
        ],
        now
      ).longestMinutes
    ).toBe(30);
  });
  it("has no latest date when nothing eligible is recorded", () => {
    expect(recentRunningContext([], now)).toMatchObject({
      count: 0,
      activeWeeks: 0,
      weeks: 0,
      averageWeeklyMinutes: 0,
      averageWeeklyKm: 0,
      longestMinutes: 0,
      longestKm: 0,
      latestDate: null,
    });
  });

  /* C2, the four histories: the week a new plan starts from is a training
     week, whatever the last four weeks held. */
  describe("the usual training week", () => {
    /** Three 40-minute runs and a long run in the week `back` weeks ago. */
    const trainingWeek = (
      back: number,
      long: { duration: number; distance: number }
    ) => [
      ...[7, 9, 11].map((d) =>
        run(`w${back}-${d}`, d - 7 * back, { duration: 2400, distance: 7000 })
      ),
      run(`w${back}-long`, 13 - 7 * back, long),
    ];
    const long = { duration: 6000, distance: 16000 };
    const half: RunPlan = {
      mode: "race_prep",
      currentWeek: 12,
      raceGoal: { distance: "half", targetDate: "2026-08-30" },
    } as RunPlan;

    it("is the last four weeks for someone in training", () => {
      const result = recentRunningContext(
        [0, 1, 2, 3, 4, 5].flatMap((back) => trainingWeek(back, long)),
        now
      );
      expect(result).toMatchObject({
        count: 16,
        weeks: 4,
        averageWeeklyMinutes: 220,
        longestMinutes: 100,
        longestKm: 16,
        skippedRace: false,
        startShare: { long: 1, other: 1 },
      });
      const start = baselineFromRecentRunning(result, "2026-09-13", "regular");
      expect(start).toMatchObject({
        weeklyMinutes: 220,
        longestRunMinutes: 100,
        longestRunKm: 16,
      });
    });

    it("is the weeks before the taper two weeks after a race", () => {
      const runs = [
        // Two weeks of recovery and the race, then two of taper.
        run("easy1", 11, { duration: 1200, distance: 3000 }),
        run("easy2", 4, { duration: 1200, distance: 3000 }),
        run("race", -1, {
          duration: 6300,
          distance: 21097,
          templateId: "half_race",
        }),
        run("taper1", -6, { duration: 1500, distance: 4000 }),
        run("taper2", -13, { duration: 1800, distance: 5000 }),
        ...[5, 6, 7, 8].flatMap((back) => trainingWeek(back, long)),
      ];
      const result = recentRunningContext(runs, now, half);
      expect(result).toMatchObject({
        count: 16,
        weeks: 4,
        averageWeeklyMinutes: 220,
        skippedRace: true,
        // Still recovering: half of it.
        startShare: { long: 0.5, other: 0.5 },
      });
      expect(
        baselineFromRecentRunning(result, "2026-09-13", "regular")
      ).toMatchObject({ weeklyMinutes: 110, longestRunMinutes: 50 });
      // Never less than the week they have just run.
      expect(
        baselineFromRecentRunning(
          { ...result, lastWeekMinutes: 140 },
          "2026-09-13",
          "regular"
        )
      ).toMatchObject({ weeklyMinutes: 140, longestRunMinutes: 50 });
      // The week the recovery is over: three quarters.
      expect(
        recentRunningContext(runs, new Date(2026, 8, 21, 12), half).startShare
      ).toEqual({ long: 0.75, other: 0.75 });
      // The race's own saved run says when it was, with no plan to read.
      expect(recentRunningContext(runs, now).averageWeeklyMinutes).toBe(220);
      expect(usualRunningSource(result)).toBe(
        "From four weeks of training, leaving out the weeks around your race. Set lower for the weeks after a race."
      );
    });

    /* Someone who pulled out of the race and went on training was offered
       half their week, as if they had raced it. */
    it("is all of it after a race they missed, and a share after one they ran", () => {
      const marathon = {
        mode: "race_prep",
        currentWeek: 16,
        raceGoal: { distance: "marathon", targetDate: "2026-08-30" },
      } as RunPlan;
      const raceDay = new Date(2026, 7, 30, 9);
      const trained = [0, 1, 2, 3, 4, 5, 6, 7, 8]
        .flatMap((back) => trainingWeek(back, long))
        .filter((r) => r.completedAt.toDateString() !== raceDay.toDateString());
      for (const plan of [half, marathon])
        for (const at of [
          now,
          new Date(2026, 8, 7, 12),
          new Date(2026, 8, 21, 12),
        ]) {
          const missed = recentRunningContext(trained, at, plan);
          expect(missed.startShare).toEqual({ long: 1, other: 1 });
          // The last date has a week with nothing recorded in it.
          expect(missed.averageWeeklyMinutes).toBeGreaterThan(150);
        }
      // Any run saved that day stands for it, tagged or not and however
      // short, as it does for the lifts: a watch died at 36 km of a marathon,
      // and the next plan opened as if nothing had been raced.
      for (const metres of [42400, 36000, 20800, 5000]) {
        const ran = [
          ...trained,
          run("raced", 0, {
            duration: metres * 0.36,
            distance: metres,
            completedAt: raceDay,
          }),
        ];
        for (const plan of [half, marathon]) {
          const name = `${plan.raceGoal!.distance}, ${metres} m`;
          const usual = recentRunningContext(ran, now, plan);
          expect(usual.startShare.long, name).toBe(0.5);
          // Nor is it training of the week just run, the least a plan
          // starts from: three 40-minute runs the day after.
          const dayAfter = new Date(2026, 7, 31, 12);
          expect(
            recentRunningContext(ran, dayAfter, plan).lastWeekMinutes,
            name
          ).toBe(120);
        }
      }
    });

    /* A marathon run with a watch the app doesn't read opened the next plan
       on a 20 km long run the week after. With no run of that day saved, the
       plan says whether it was run, as it does for the lifts. */
    it("is a share after a race with no run saved, unless they said or it is known they didn't run it", () => {
      const raceDay = "2026-08-30";
      const plan = {
        mode: "race_prep",
        currentWeek: 16,
        raceGoal: { distance: "marathon", targetDate: raceDay },
      } as RunPlan;
      const trained = [
        run("easy", 6, { duration: 1200, distance: 3000 }),
        ...[3, 4, 5, 6, 7, 8].flatMap((back) => trainingWeek(back, long)),
      ];
      const share = (programme: RacedPlan) =>
        recentRunningContext(
          trained,
          now,
          programme.runPlan as RunPlan,
          programme
        ).startShare.long;
      const row = (over: object) =>
        ({
          runPlan: plan,
          runDays: [{ id: "race", type: "race", date: raceDay, ...over }],
        }) as RacedPlan;
      // Marked done by hand, or nothing said yet.
      expect(share(row({ status: "completed_exact" }))).toBe(0.5);
      expect(share(row({}))).toBe(0.5);
      expect(
        share({ runPlan: { ...plan, phase: "recovery" } as RunPlan })
      ).toBe(0.5);
      // The next race is on the plan, and the one just run kept beside it.
      expect(
        share({
          runPlan: {
            ...plan,
            raceGoal: { distance: "half", targetDate: "2026-12-20" },
          } as RunPlan,
          raceRun: { distance: "marathon", targetDate: raceDay, saved: true },
        })
      ).toBe(0.5);
      // Skipped, and none found by the server.
      expect(share(row({ status: "skipped" }))).toBe(1);
      expect(share(row({ status: "race_no_show" }))).toBe(1);
    });

    it("is two weeks for someone with two weeks recorded", () => {
      const result = recentRunningContext(
        [0, 1].flatMap((back) => trainingWeek(back, long)),
        now
      );
      expect(result).toMatchObject({
        count: 8,
        weeks: 2,
        averageWeeklyMinutes: 220,
      });
      expect(usualRunningSource(result)).toBe(
        "From the runs recorded here, over two weeks."
      );
    });

    it("never reaches back past a break of three weeks", () => {
      const result = recentRunningContext(
        [
          run("back1", 12, { duration: 1200, distance: 3000 }),
          run("back2", 8, { duration: 1200, distance: 3000 }),
          ...[4, 5].flatMap((back) => trainingWeek(back, long)),
        ],
        now
      );
      expect(result).toMatchObject({
        count: 2,
        weeks: 1,
        averageWeeklyMinutes: 40,
        longestMinutes: 20,
      });
    });
  });
});
