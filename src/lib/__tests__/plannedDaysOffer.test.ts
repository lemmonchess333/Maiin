/** D3: "You’ve been running two or three times a week. Plan for three?" */
import { describe, expect, it } from "vitest";
import type { DatedRun } from "@/features/program/layoffDetection";
import type {
  ProgramState,
  RunPlan,
  ScheduledRunDay,
} from "@/features/program/programTypes";
import type { UserProfile } from "../auth";
import { addLocalDays, localDateString, parseLocalDate } from "../dateHelpers";
import {
  plannedDaysCopy,
  plannedDaysOffer,
  runDaysPath,
} from "../plannedDaysOffer";

/** A Monday. */
const TODAY = "2026-09-14";
const day = (n: number) =>
  localDateString(addLocalDays(parseLocalDate(TODAY), n));

/** The last four weeks, oldest first, by the runs done in each of `planned`. */
function ask({
  done = [3, 2, 5, 2],
  planned = 5,
  target = planned,
  raceInDays = 70,
  runPlan = {},
  skipped = 0,
  marked = 0,
  weeksKept = 4,
}: {
  done?: number[];
  planned?: number;
  target?: number;
  raceInDays?: number;
  runPlan?: Partial<RunPlan>;
  /** Runs of each week skipped by hand. */
  skipped?: number;
  /** Runs of last week marked done by hand, with no run behind them. */
  marked?: number;
  weeksKept?: number;
} = {}) {
  const recentRuns: DatedRun[] = [];
  const runWeekHistory = done.map((count, i) => {
    const monday = -7 * (done.length - i);
    for (let r = 0; r < count; r++)
      recentRuns.push({
        date: day(monday + r),
        distance: 6000,
        duration: 2100,
      });
    const runDays = Array.from({ length: planned }, (_, r) => ({
      id: `${i}-${r}`,
      date: day(monday + r),
      status: r >= planned - skipped ? "skipped" : "planned",
    })) as unknown as ScheduledRunDay[];
    const manualCompletions =
      i === done.length - 1
        ? Object.fromEntries(
            Array.from({ length: marked }, (_, m) => [
              `${i}-${count + m}`,
              { completedAt: 1 },
            ])
          )
        : {};
    return { weekKey: day(monday), runDays, manualCompletions };
  });
  const raceGoal = { distance: "half", targetDate: day(raceInDays) };
  return plannedDaysOffer({
    profile: {
      runMode: "race_prep",
      raceGoal,
      weeklyRunDaysTarget: target,
    } as unknown as UserProfile,
    programState: {
      runPlan: { mode: "race_prep", raceGoal, ...runPlan },
      runWeekHistory: runWeekHistory.slice(-weeksKept),
    } as unknown as ProgramState,
    recentRuns,
    today: TODAY,
  });
}

describe("plannedDaysOffer", () => {
  it("offers what they run after three short weeks of the last four", () => {
    const offer = ask()!;
    expect(offer).toMatchObject({ low: 2, high: 3, planned: 5, offered: 3 });
    expect(plannedDaysCopy(offer)).toEqual({
      title: "You’ve been running two or three times a week",
      body: "Plan for three? Your plan has five runs a week.",
      accept: "Plan for three",
      path: "/settings/run-plan?runDays=3",
    });
    expect(runDaysPath(3)).toBe("/settings/run-plan?runDays=3");
  });

  it("needs three short weeks: two are two weeks", () => {
    expect(ask({ done: [3, 5, 4, 2] })).toBeNull();
    // 60% is short, and one run more is not.
    expect(ask({ done: [3, 3, 3, 5] })).not.toBeNull();
    expect(ask({ done: [4, 4, 4, 4] })).toBeNull();
  });

  it("asks about the race where it can't be planned on fewer days", () => {
    const offer = ask({ planned: 3, done: [2, 3, 2, 2] })!;
    expect(offer).toMatchObject({ low: 2, high: 2, planned: 3, offered: null });
    expect(plannedDaysCopy(offer)).toEqual({
      title: "You’ve been running twice a week",
      body: "Your race needs three runs a week to build up to. Moving it gives your running more time, or you can change it.",
      accept: "Look at my race",
      path: "/settings/run-plan",
    });
    expect(ask({ planned: 3, done: [2, 3, 3, 2] })).toBeNull();
  });

  it("is asked once a block: its key is the race's date", () => {
    expect(ask()!.dismissKey).toBe(`tropos-planned-days:${day(70)}`);
    expect(ask({ done: [2, 2, 2, 2] })!.dismissKey).toBe(ask()!.dismissKey);
  });

  it("says nothing to someone who was away, or whose runs were eased or off", () => {
    expect(ask({ done: [2, 0, 3, 2] })).toBeNull();
    expect(
      ask({
        runPlan: {
          pause: { kind: "ill", since: day(-1), askedWeek: day(-7) },
        },
      })
    ).toBeNull();
    // Better again, inside the four weeks.
    expect(
      ask({
        runPlan: {
          comingBack: {
            lastRun: day(-20),
            back: day(-10),
            daysOff: 10,
            before: {
              longestKm: 14,
              longestMinutes: 80,
              otherMinutes: 90,
              ranHard: true,
              backToBack: false,
            },
            pausedFrom: day(-19),
          },
        },
      })
    ).toBeNull();
  });

  it("says nothing in the taper, in recovery, or before four weeks are kept", () => {
    expect(ask({ raceInDays: 13 })).toBeNull();
    expect(ask({ raceInDays: -2 })).toBeNull();
    expect(ask({ weeksKept: 3 })).toBeNull();
  });

  it("counts skipped runs as ones the plan asked for, and marked ones as run", () => {
    expect(ask({ done: [2, 2, 2, 2], skipped: 3 })).not.toBeNull();
    expect(ask({ done: [2, 5, 3, 2], marked: 2 })).toBeNull();
  });

  it("never offers fewer than a plan needs, or what it already has", () => {
    expect(ask({ done: [1, 1, 1, 1], planned: 4 })).toMatchObject({
      // A half's plan is not offered as two runs a week.
      offered: 3,
    });
    expect(ask({ done: [1, 1, 1, 1], planned: 2 })).toBeNull();
    // Already moved to three since.
    expect(ask({ target: 3 })).toBeNull();
  });

  it("words the counts as they were", () => {
    const title = (done: number[]) => plannedDaysCopy(ask({ done })!).title;
    expect(title([2, 2, 2, 5])).toBe("You’ve been running twice a week");
    expect(title([1, 2, 1, 5])).toBe(
      "You’ve been running once or twice a week"
    );
    expect(title([1, 3, 2, 5])).toBe(
      "You’ve been running one to three times a week"
    );
    expect(title([3, 3, 3, 5])).toBe("You’ve been running three times a week");
  });
});
