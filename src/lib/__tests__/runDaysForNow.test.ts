import { describe, expect, it } from "vitest";
import type { ProgramState } from "@/features/program/programTypes";
import type { UserProfile } from "../auth";
import {
  rollingRunPlan,
  rollingSetupWeeks,
} from "@/features/program/rollingWeek";
import { planRunDaysLine } from "../planRunDaysLine";
import {
  layoutThePlanRuns,
  newRunnerDaysLine,
  newRunnerWeek,
  runDaysForNowLine,
  runDaysHoldLine,
  runsAWeekLine,
} from "../runDaysForNow";
import { generateSchedule } from "../scheduleUtils";

const TODAY = "2026-03-11";
const start = {
  version: 1,
  experience: "building",
  weeklyMinutes: 60,
  longestRunMinutes: 25,
  confirmedAt: "2026-03-08",
  source: "self_reported",
} as const;
const LINE =
  "Your week fits 3 runs for now. A fourth joins as your runs get longer.";

/** B2: the line under the days control. The numbers are the plan's own: a
 *  made-up week said three beside a week of two. */
describe("a week that fits fewer runs than the days chosen", () => {
  const line = (runsAWeek: number[], runDays: number, more = {}) =>
    runDaysForNowLine({ runsAWeek, runDays, today: TODAY, ...more });

  it("says the runs it holds, and another only where a later week has it", () => {
    expect(line([3, 3, 4], 5)).toBe(LINE);
    expect(line([2, 2, 2, 2], 5)).toBe("Your week fits 2 runs for now.");
    expect(line([1, 2], 2)).toBe(
      "Your week fits 1 run for now. A second joins as your runs get longer."
    );
    expect(line([3, 4], 3)).toBeNull();
    expect(line([], 5)).toBeNull();
    // A new runner's plan has a line of its own.
    expect(line([3], 5, { newRunnerUntil: "2026-04-20" })).toBeNull();
  });

  it("says the same under a plan's name", () => {
    expect(runsAWeekLine([2, 2, 3, 5], 5)).toBe("2 runs a week, building to 5");
    expect(runsAWeekLine([2, 2], 5)).toBe("2 runs a week");
    expect(runsAWeekLine([5, 5], 5)).toBe("5 runs per week");
    expect(runsAWeekLine([], 3)).toBe("3 runs per week");
  });

  it("draws the days the week runs on", () => {
    const days = (["run", "both", "lift", "rest", "run"] as const).map(
      (type, day) => ({ day, type })
    );
    const ran = [{ dayIndex: 4, templateId: "easy_30", type: "easy" as const }];
    expect(layoutThePlanRuns(days, ran).map((d) => d.type)).toEqual([
      "rest",
      "lift",
      "lift",
      "rest",
      "run",
    ]);
    expect(layoutThePlanRuns(days, [])).toEqual(days);
  });
});

/** The line on Train and in setup beside the weeks the plan really holds. */
describe("the number said is the number planned", () => {
  const said = (text: string) => Number(/fits (\d)/.exec(text)?.[1]);
  const GOALS = ["keep_fit", "build_10k"] as const;
  const STARTS: ["regular" | "building", number, number][] = [
    ["regular", 60, 30],
    ["regular", 90, 45],
    ["regular", 105, 40],
    ["building", 60, 25],
    ["building", 120, 45],
  ];

  it("in each week of a followed plan, on Train", () => {
    let lines = 0;
    for (const goal of GOALS)
      for (const [experience, weeklyMinutes, longestRunMinutes] of STARTS)
        for (const runDays of [3, 4, 5]) {
          const profile = {
            uid: "u",
            runMode: "freeform",
            runFrequency: "regular",
            rollingGoal: goal,
            weeklyRunDaysTarget: runDays,
            weeklyWorkoutsTarget: 0,
            weekSchedule: generateSchedule(0, runDays),
            runningBaseline: {
              ...start,
              experience,
              weeklyMinutes,
              longestRunMinutes,
              confirmedAt: "2026-03-09",
            },
          } as unknown as UserProfile;
          const weeks = rollingSetupWeeks(profile, goal, "2026-03-09");
          weeks.slice(0, 8).forEach((week, k) => {
            const today = week[0].weekKey!;
            const line = planRunDaysLine({
              profile,
              programState: {
                runDays: week,
                runPlan: rollingRunPlan(goal, k, today),
              } as unknown as ProgramState,
              recentLayoff: "none",
              recentRuns: null,
              today,
            });
            const name = `${goal} ${experience} ${weeklyMinutes} min, ${runDays} days, week ${k + 1}`;
            if (week.length >= runDays) expect(line, name).toBeNull();
            else {
              lines += 1;
              expect(said(line ?? ""), name).toBe(week.length);
            }
          });
        }
    expect(lines).toBeGreaterThan(20);
  });
});

/** B5: the same place, for days that can't hold the week they run now. */
describe("days that can't hold the week a regular runner runs", () => {
  const own = {
    ...start,
    experience: "regular",
    weeklyMinutes: 465,
    longestRunMinutes: 125,
  } as const;
  const week = (...ids: string[]) =>
    ids.map((templateId, dayIndex) => ({
      dayIndex,
      templateId,
      type: "easy" as const,
      weekKey: "2026-03-09",
    }));
  const line = (
    runDays: number,
    more: Partial<Parameters<typeof runDaysHoldLine>[0]> = {}
  ) =>
    runDaysHoldLine({
      runningBaseline: own,
      runDays,
      weeks: [week("easy_60", "easy_60"), week("easy_90", "easy_75")],
      easyPaceSPerKm: 300,
      ...more,
    });

  it("says what their fullest week holds, and what they run", () => {
    expect(line(5)).toBe(
      "Five days hold about 165 min a week. Add a day to keep more of your 465."
    );
  });

  it("says nothing where a day more can't be added, or the week is held", () => {
    expect(line(7)).toBeNull();
    expect(
      line(5, { runningBaseline: { ...own, weeklyMinutes: 170 } })
    ).toBeNull();
    expect(line(5, { weeks: [] })).toBeNull();
    // Someone building is given less than they say on purpose.
    expect(line(5, { runningBaseline: start })).toBeNull();
    expect(line(5, { runningBaseline: null })).toBeNull();
  });
});

/** C3: a new runner's plan spaces its runs, whatever days they pick. */
describe("the days a new runner picks", () => {
  const line = (
    days: number[],
    more: Partial<Parameters<typeof newRunnerDaysLine>[0]> = {}
  ) =>
    newRunnerDaysLine({
      weekSchedule: Array.from({ length: 7 }, (_, day) => ({
        day,
        type: days.includes(day) ? ("run" as const) : ("rest" as const),
      })),
      newRunnerUntil: "2026-04-20",
      today: TODAY,
      ...more,
    });

  it("says how many runs they hold", () => {
    expect(line([1, 2, 3, 5, 6])).toBe(
      "Your first plan has 3 runs a week, with rest between."
    );
    expect(line([1, 2, 3])).toBe(
      "Your first plan has 2 runs a week, with rest between."
    );
    expect(line([1, 3, 5])).toBeNull();
  });

  it("names two days in a row, and asks for one more", () => {
    expect(line([0, 6])).toBe(
      "Saturday and Sunday are back to back, so that’s one run a week for now. Pick a weekday too."
    );
    expect(line([0, 1])).toBe(
      "Sunday and Monday are back to back, so that’s one run a week for now. Pick another day too."
    );
    expect(line([2, 3])).toMatch(/^Tuesday and Wednesday are back to back/);
  });

  it("draws the week on the days the plan runs", () => {
    const weekSchedule = (
      ["run", "run", "both", "both", "both", "rest", "lift"] as const
    ).map((type, day) => ({ day, type }));
    const shown = (newRunnerUntil: string | null) =>
      newRunnerWeek({ weekSchedule, newRunnerUntil, today: TODAY }).map(
        (d) => d.type
      );
    expect(shown("2026-04-20")).toEqual([
      "run",
      "rest",
      "both",
      "lift",
      "both",
      "rest",
      "lift",
    ]);
    expect(shown(null)).toEqual(weekSchedule.map((d) => d.type));
  });

  it("says nothing to anyone past their first weeks, or with no runs", () => {
    expect(line([0, 6], { newRunnerUntil: null })).toBeNull();
    expect(line([0, 6], { newRunnerUntil: TODAY })).toBeNull();
    expect(line([])).toBeNull();
  });
});
