import { describe, expect, it } from "vitest";
import {
  beginnerQualityWeek,
  cameThroughStarter,
  newRunnerUntil,
  profileNewRunnerUntil,
} from "../newRunner";
import {
  generateRacePlanV2,
  generateRollingPlan,
  type RacePlanV2Input,
} from "../runScheduler";
import type { ScheduledRunDay } from "../programTypes";
import { rollingRunnerOf } from "../rollingWeek";
import type { UserProfile } from "@/lib/auth";
import { generateSchedule } from "@/lib/scheduleUtils";
import {
  addLocalDays,
  localDateString,
  parseLocalDate,
} from "@/lib/dateHelpers";

/* Run24 (8), deep dive D6: a new runner was given 4 x 1 km hard two weeks
   after run-walk, a run 68% longer than any they had done. A block begun as
   a new runner now holds no tempo or intervals until they have run 40
   minutes in one go. */
const start = "2026-09-07";
const until = newRunnerUntil("new", start);
const day = (weeks: number, days = 0) =>
  localDateString(addLocalDays(parseLocalDate(start), weeks * 7 + days));
const plan = (
  distance: RacePlanV2Input["raceGoal"]["distance"],
  weeks: number,
  more: Partial<RacePlanV2Input> = {}
) =>
  generateRacePlanV2({
    recentLayoff: "none",
    weekSchedule: generateSchedule(0, 4),
    weeklyRunDays: 4,
    raceGoal: { distance, targetDate: day(weeks, -1) },
    currentDate: start,
    weekStart: start,
    newRunnerUntil: until,
    ...more,
  });
const hard = (run: ScheduledRunDay) =>
  run.type === "tempo" || run.type === "intervals";

describe("a beginner's first tempo or intervals", () => {
  it("waits for a run of 40 minutes, however far into the block", () => {
    for (const [distance, weeks] of [
      ["5k", 12],
      ["10k", 16],
      ["half", 18],
      ["marathon", 24],
    ] as const) {
      const weeksOf = plan(distance, weeks).weeks;
      expect(
        weeksOf.flat().filter(hard),
        `${distance} in ${weeks} weeks`
      ).toEqual([]);
      // Strides stay: the evidence allows them from the start.
      expect(
        weeksOf
          .slice(6, -1)
          .flat()
          .some((run) => /strides/.test(run.templateId)),
        `${distance} in ${weeks} weeks`
      ).toBe(true);
    }
  });

  it("comes the week after that run, at the ladder's first rung", () => {
    // The 40-minute run on the Saturday of week 9 of a 16-week 10K: the
    // plan read on the Monday after it.
    const ran = day(8, 5);
    const read = day(9);
    const after = plan("10k", 16, {
      currentDate: read,
      weekStart: read,
      planTotalWeeks: 16,
      recentRuns: [{ date: ran, duration: 42 * 60, distance: 7000 }],
      recentRunsAsOf: read,
    });
    const first = after.weeks.flat().find(hard);
    expect(first).toBeDefined();
    expect(["tempo_20", "4x1k"]).toContain(first!.templateId);
  });

  it("counts a run of under 40 minutes, or one set aside, as none", () => {
    expect(
      beginnerQualityWeek([
        { date: "2026-10-03", duration: 39 * 60, distance: 6000 },
      ])
    ).toBeNull();
    expect(
      beginnerQualityWeek([
        {
          date: "2026-10-03",
          duration: 50 * 60,
          distance: 8000,
          isInvalid: true,
        },
      ])
    ).toBeNull();
    expect(
      beginnerQualityWeek([
        { date: "2026-10-10", duration: 45 * 60, distance: 7000 },
        { date: "2026-10-03", duration: 41 * 60, distance: 6500 },
      ])
    ).toBe("2026-10-05");
  });

  it("leaves a runner who did not begin as new alone", () => {
    const regular = plan("10k", 16, { newRunnerUntil: null });
    expect(regular.weeks.flat().some(hard)).toBe(true);
  });
});

/* Running 6 (engine audit, 30 November 2026): a runner who has just
   finished the starter goal has run 30 minutes in one go, and the plan
   they took next held a fartlek in its first week and tempo or 1 km
   repeats within five. The starter's last session, 30 minutes run between
   two 5-minute walks, also read as 40 minutes in one go. */
describe("after the starter goal", () => {
  const finished = day(9, 6);
  const graduate = {
    runFrequency: "new",
    starterGoal: { finishedOn: finished },
  };
  const nextWeek = day(10);
  /** The starter's last three weeks: its 30-minute session, three a week. */
  const starterRuns = [7, 8, 9].flatMap((w) =>
    [1, 3, 5].map((d) => ({
      date: day(w, d),
      duration: 40 * 60,
      distance: 4500,
      templateId: "run_nonstop_30",
    }))
  );
  const quality = (run: ScheduledRunDay) =>
    hard(run) || /fartlek|hills|time_trial/.test(run.templateId);

  it("is a runner who came through it, finished or ended", () => {
    expect(cameThroughStarter(graduate)).toBe(true);
    expect(cameThroughStarter({ starterGoal: { endedOn: finished } })).toBe(
      true
    );
    expect(
      cameThroughStarter({ starterGoal: { startedOn: start } } as never)
    ).toBe(false);
    expect(cameThroughStarter({ runFrequency: "new" })).toBe(false);
  });

  it("reaches the plans built from the profile", () => {
    expect(
      rollingRunnerOf(graduate as unknown as UserProfile).cameThroughStarter
    ).toBe(true);
    expect(
      rollingRunnerOf({ runFrequency: "new" } as unknown as UserProfile)
        .cameThroughStarter
    ).toBe(false);
  });

  it("reads the starter's last session as its 30 minutes of running", () => {
    expect(beginnerQualityWeek(starterRuns)).toBeNull();
  });

  it("holds no tempo, intervals or trial in the next plan until a 40-minute run", () => {
    const common = {
      recentLayoff: "none" as const,
      weekSchedule: generateSchedule(0, 3),
      weeklyRunDays: 3,
      currentDate: nextWeek,
      weekStart: nextWeek,
      newRunnerUntil: profileNewRunnerUntil(graduate),
      recentRuns: starterRuns,
      recentRunsAsOf: nextWeek,
    };
    // The anchor: without the flag, both plans hold quality early.
    const rollingBefore = generateRollingPlan({
      ...common,
      goal: "build_10k",
      planWeek: 0,
      weeks: 6,
    });
    expect(rollingBefore.flat().some(quality)).toBe(true);
    const rolling = generateRollingPlan({
      ...common,
      goal: "build_10k",
      planWeek: 0,
      weeks: 6,
      cameThroughStarter: true,
    });
    expect(rolling.flat().filter(quality)).toEqual([]);
    const race = generateRacePlanV2({
      ...common,
      raceGoal: { distance: "5k", targetDate: day(18, 6) },
      cameThroughStarter: true,
    });
    expect(race.weeks.slice(0, 6).flat().filter(quality)).toEqual([]);
    // Strides or pick-ups meanwhile.
    expect(
      race.weeks
        .slice(0, 6)
        .flat()
        .some((run) => /strides|pickups/.test(run.templateId))
    ).toBe(true);
  });

  it("lets it in the week after a 40-minute run", () => {
    const ran = [
      ...starterRuns,
      { date: day(10, 6), duration: 48 * 60, distance: 6000 },
    ];
    const read = day(11);
    const rolling = generateRollingPlan({
      recentLayoff: "none",
      weekSchedule: generateSchedule(0, 3),
      weeklyRunDays: 3,
      currentDate: read,
      weekStart: read,
      goal: "build_10k",
      planWeek: 1,
      weeks: 6,
      newRunnerUntil: profileNewRunnerUntil(graduate),
      cameThroughStarter: true,
      recentRuns: ran,
      recentRunsAsOf: read,
    });
    expect(rolling.flat().some(quality)).toBe(true);
  });
});
